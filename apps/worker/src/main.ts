import { PrismaClient } from "@assessor/database/generated";
import { Queue, Worker } from "bullmq";
import IORedis from "ioredis";
import { randomUUID } from "crypto";
import { rrulestr } from "rrule";
import { sendWhatsAppText } from "./whatsapp-sender";

const prisma = new PrismaClient();
const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379";
const connection = new IORedis(redisUrl, { maxRetriesPerRequest: null });
const remindersQueue = new Queue("reminders", { connection });

async function schedule(reminderId: string, scheduledAt: Date) {
  await remindersQueue.add("deliver", { reminderId }, { jobId: `reminder-${reminderId}`, delay: Math.max(0, scheduledAt.getTime() - Date.now()), removeOnComplete: 500, removeOnFail: 1_000 });
}

async function deliver(reminderId: string) {
  const claimed = await prisma.reminder.updateMany({ where: { id: reminderId, status: "PENDING" }, data: { status: "PROCESSING" } });
  if (!claimed.count) return;

  const reminder = await prisma.reminder.findUnique({ where: { id: reminderId }, include: { user: true, appointment: true, task: true } });
  if (!reminder || !reminder.user) return;

  try {
    const delivery = await sendWhatsAppText(prisma, reminder.user.phone, formatReminderNotification(reminder));
    await prisma.$transaction(async (tx) => {
      await tx.reminder.update({ where: { id: reminder.id }, data: { status: "SENT", sentAt: new Date() } });
      await tx.actionLog.create({ data: { userId: reminder.userId, action: "reminder_sent", input: { reminderId: reminder.id }, output: { provider: delivery.provider, externalId: delivery.externalId ?? null }, status: "SUCCESS" } });
      const nextAt = nextOccurrence(reminder.recurrenceRule, reminder.scheduledAt);
      if (nextAt) {
        const next = await tx.reminder.create({ data: { userId: reminder.userId, appointmentId: reminder.appointmentId, taskId: reminder.taskId, message: reminder.message, scheduledAt: nextAt, recurrenceRule: reminder.recurrenceRule, idempotencyKey: randomUUID() } });
        await schedule(next.id, next.scheduledAt);
      }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Falha desconhecida ao entregar lembrete.";
    await prisma.$transaction([
      prisma.reminder.update({ where: { id: reminder.id }, data: { status: "FAILED" } }),
      prisma.actionLog.create({ data: { userId: reminder.userId, action: "reminder_delivery_failed", input: { reminderId: reminder.id }, output: { error: message }, status: "FAILED" } }),
    ]);
    throw error;
  }
}

function nextOccurrence(rule: string | null, scheduledAt: Date) {
  if (!rule) return null;
  const parsed = rrulestr(rule, { dtstart: scheduledAt });
  return parsed.after(scheduledAt, false);
}

function formatReminderNotification(reminder: {
  message: string;
  scheduledAt: Date;
  user: { timezone: string };
  appointment: { title: string; description: string | null; startAt: Date; endAt: Date } | null;
  task: { title: string; description: string | null; dueAt: Date | null } | null;
}) {
  const timezone = reminder.user.timezone;
  const appointment = reminder.appointment;
  const task = reminder.task;
  const title = appointment?.title ?? task?.title ?? reminder.message;
  const eventAt = appointment?.startAt ?? task?.dueAt ?? reminder.scheduledAt;
  const minutesUntil = Math.max(0, Math.round((eventAt.getTime() - reminder.scheduledAt.getTime()) / 60_000));
  const endAt = appointment?.endAt;
  const description = appointment?.description ?? task?.description;

  if (appointment && minutesUntil === 0) {
    return [
      "🔔 *Seu compromisso começa agora*",
      "",
      `*Evento:* ${title}`,
      `*Horário:* das ${formatTime(eventAt, timezone)} às ${formatTime(endAt!, timezone)}`,
      description?.trim() ? `*Notas: ${description.trim()}*` : "",
    ].filter(Boolean).join("\n");
  }

  if (appointment) {
    return [
      "⏰ *Lembrete de agenda*",
      "",
      `Você tem *${title}* em ${minutesUntil} minuto${minutesUntil === 1 ? "" : "s"}.`,
      "",
      `*Horário:* às ${formatTime(eventAt, timezone)}`,
      description?.trim() ? `*Notas: ${description.trim()}*` : "",
    ].filter(Boolean).join("\n");
  }

  if (!task) return formatPersonalReminder(title, eventAt, timezone);

  return [
    "✅ *Hora da tarefa*",
    "",
    `*${capitalize(title)}*`,
    "",
    `Sua tarefa está programada para *${formatTime(eventAt, timezone)}*.`,
    description?.trim() ? `*Notas: ${description.trim()}*` : "",
  ].filter(Boolean).join("\n");
}

function formatPersonalReminder(message: string, scheduledAt: Date, timezone: string) {
  const normalized = message.toLocaleLowerCase("pt-BR");
  const time = formatTime(scheduledAt, timezone);

  if (/(água|agua|hidrata)/.test(normalized)) {
    return [
      "💧 *Hora de beber água!*",
      "",
      `Seu lembrete está programado para *${time}*.`,
      "",
      "*Uma pausa rápida para se hidratar.*",
    ].join("\n");
  }

  if (/(remédio|remedio|medicação|medicacao)/.test(normalized)) {
    return ["💊 *Hora do seu remédio!*", "", `Seu lembrete está programado para *${time}*.`, "", `*${capitalize(message)}*`].join("\n");
  }

  if (/(ligar|telefonar|chamar)/.test(normalized)) {
    return ["📞 *Lembrete de ligação*", "", `*${capitalize(message)}*`, "", `Programado para *${time}*.`].join("\n");
  }

  if (/(pagar|pagamento|boleto|fatura)/.test(normalized)) {
    return ["💳 *Lembrete financeiro*", "", `*${capitalize(message)}*`, "", `Horário: *${time}*.`].join("\n");
  }

  return [
    "🔔 *Hora do seu lembrete*",
    "",
    `*${capitalize(message)}*`,
    "",
    `Seu lembrete está programado para *${time}*.`,
  ].join("\n");
}

function capitalize(value: string) {
  const normalized = value.trim();
  return normalized ? normalized.charAt(0).toLocaleUpperCase("pt-BR") + normalized.slice(1) : "Lembrete";
}

function formatTime(value: Date, timezone: string) {
  return new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: timezone }).format(value);
}


async function recoverStuckJobs() {
  const before = new Date(Date.now() - 5 * 60 * 1_000);
  await prisma.reminder.updateMany({ where: { status: "PROCESSING", updatedAt: { lt: before } }, data: { status: "PENDING" } });
  const pending = await prisma.reminder.findMany({ where: { status: "PENDING", scheduledAt: { lte: new Date() } }, select: { id: true, scheduledAt: true } });
  await Promise.all(pending.map((reminder) => schedule(reminder.id, reminder.scheduledAt)));
}

void recoverStuckJobs();
new Worker("reminders", async (job) => deliver(job.data.reminderId as string), { connection, concurrency: 8 });
