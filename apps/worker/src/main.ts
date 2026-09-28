import { PrismaClient } from "@assessor/database/generated";
import { Queue, Worker } from "bullmq";
import IORedis from "ioredis";
import { randomUUID } from "crypto";
import { rrulestr } from "rrule";
import { sendChannelText } from "./whatsapp-sender";
import { customerAccessAllowed, decodeDailyRoutine, nextDailyRoutineOccurrence } from "@assessor/contracts";
import { startInformationRoutineWorker } from "./information-routine-worker";

export function nextReminderOccurrence(rule: string | null, scheduledAt: Date, now = new Date()) {
  if (!rule) return null;
  const after = new Date(Math.max(scheduledAt.getTime(), now.getTime()));
  const daily = decodeDailyRoutine(rule);
  if (daily) return nextDailyRoutineOccurrence(daily, after);
  const parsed = rrulestr(rule, /^DTSTART[;:]/m.test(rule) ? {} : { dtstart: scheduledAt });
  return parsed.after(after, false);
}

export function startReminderWorker(
  prisma: PrismaClient,
  connection: IORedis,
  queueName = "reminders",
  send: typeof sendChannelText = sendChannelText,
) {
const prefix = process.env.BULLMQ_PREFIX ?? "bull";
const remindersQueue = new Queue(queueName, { connection, prefix });

async function schedule(reminderId: string, scheduledAt: Date) {
  const existing = await remindersQueue.getJob(`reminder-${reminderId}`);
  if (existing && ["completed", "failed"].includes(await existing.getState())) await existing.remove();
  await remindersQueue.add("deliver", { reminderId }, { jobId: `reminder-${reminderId}`, delay: Math.max(0, scheduledAt.getTime() - Date.now()), removeOnComplete: 500, removeOnFail: 1_000 });
}

type AcknowledgementSlot = "a" | "b";

async function scheduleAcknowledgementFollowUp(reminderId: string, intervalMinutes: number, slot: AcknowledgementSlot) {
  await remindersQueue.add(
    "acknowledgement-follow-up",
    { reminderId, slot },
    {
      jobId: `reminder-ack-${reminderId}-${slot}`,
      delay: intervalMinutes * 60_000,
      removeOnComplete: true,
      removeOnFail: true,
    },
  );
}

async function ensureAcknowledgementFollowUp(reminderId: string, intervalMinutes: number) {
  const [slotA, slotB] = await Promise.all([
    remindersQueue.getJob(`reminder-ack-${reminderId}-a`),
    remindersQueue.getJob(`reminder-ack-${reminderId}-b`),
  ]);
  if (slotA || slotB) return;
  await scheduleAcknowledgementFollowUp(reminderId, intervalMinutes, "a");
}

async function deliver(reminderId: string) {
  const claimed = await prisma.reminder.updateMany({ where: { id: reminderId, status: "PENDING" }, data: { status: "PROCESSING" } });
  if (!claimed.count) return;

  const reminder = await prisma.reminder.findUnique({ where: { id: reminderId }, include: { user: { include: { customerAccount: true, whatsappIdentities: true } }, appointment: true, task: true } });
  if (!reminder || !reminder.user) return;
  if (!customerAccessAllowed(reminder.user) || !reminder.user.whatsappIdentities.length) {
    await prisma.reminder.update({ where: { id: reminderId }, data: { status: "PENDING" } });
    return; // Fica pendente e é recuperado após reativação/vínculo.
  }

  try {
    const delivery = await send(
      prisma,
      reminder.userId,
      reminder.user.phone,
      formatReminderNotification(reminder),
      reminder.requiresAcknowledgement || reminder.recurrenceRule ? {
        acknowledgementReminderId: reminder.id,
        acknowledgementButtonText: acknowledgementButtonText(reminder.message),
        reminderMessage: reminder.message,
        recurring: Boolean(reminder.recurrenceRule),
      } : undefined,
    );
    const next = await prisma.$transaction(async (tx) => {
      await tx.reminder.update({ where: { id: reminder.id }, data: { status: "SENT", sentAt: new Date() } });
      await tx.actionLog.create({ data: { userId: reminder.userId, action: "reminder_sent", input: { reminderId: reminder.id }, output: { provider: delivery.provider, externalId: delivery.externalId ?? null }, status: "SUCCESS" } });
      const nextAt = nextReminderOccurrence(reminder.recurrenceRule, reminder.scheduledAt);
      if (nextAt) {
        return tx.reminder.create({ data: { userId: reminder.userId, appointmentId: reminder.appointmentId, taskId: reminder.taskId, message: reminder.message, scheduledAt: nextAt, recurrenceRule: reminder.recurrenceRule, requiresAcknowledgement: reminder.requiresAcknowledgement, acknowledgementIntervalMinutes: reminder.acknowledgementIntervalMinutes, idempotencyKey: randomUUID() } });
      }
    });
    // Queue only after commit: a fast worker must never see a missing record.
    if (next) await schedule(next.id, next.scheduledAt).catch((error) => console.error("Falha ao enfileirar próxima ocorrência; recuperação automática pendente.", error.message));
    if (reminder.requiresAcknowledgement && !reminder.acknowledgedAt) {
      await ensureAcknowledgementFollowUp(reminder.id, reminder.acknowledgementIntervalMinutes ?? 5)
        .catch((error) => console.error("Falha ao enfileirar repetição; recuperação automática pendente.", error.message));
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Falha desconhecida ao entregar lembrete.";
    await prisma.$transaction([
      prisma.reminder.update({ where: { id: reminder.id }, data: { status: "FAILED" } }),
      prisma.actionLog.create({ data: { userId: reminder.userId, action: "reminder_delivery_failed", input: { reminderId: reminder.id }, output: { error: message }, status: "FAILED" } }),
    ]);
    throw error;
  }
}

async function deliverAcknowledgementFollowUp(reminderId: string, slot: AcknowledgementSlot) {
  const reminder = await prisma.reminder.findFirst({
    where: { id: reminderId, requiresAcknowledgement: true, acknowledgedAt: null, status: "SENT" },
    include: { user: { include: { customerAccount: true, whatsappIdentities: true } }, appointment: true, task: true },
  });
  if (!reminder) return;
  if (!customerAccessAllowed(reminder.user) || !reminder.user.whatsappIdentities.length) return;

  try {
    const delivery = await send(
      prisma,
      reminder.userId,
      reminder.user.phone,
      formatReminderNotification(reminder),
      {
        acknowledgementReminderId: reminder.id,
        acknowledgementButtonText: acknowledgementButtonText(reminder.message),
        reminderMessage: reminder.message,
        recurring: Boolean(reminder.recurrenceRule),
      },
    );
    await prisma.actionLog.create({
      data: {
        userId: reminder.userId,
        action: "reminder_acknowledgement_follow_up_sent",
        input: { reminderId: reminder.id },
        output: { provider: delivery.provider, externalId: delivery.externalId ?? null },
        status: "SUCCESS",
      },
    });
  } catch (error) {
    await prisma.actionLog.create({
      data: {
        userId: reminder.userId,
        action: "reminder_acknowledgement_follow_up_failed",
        input: { reminderId: reminder.id },
        output: { error: error instanceof Error ? error.message : "Falha desconhecida." },
        status: "FAILED",
      },
    });
  }

  const stillPending = await prisma.reminder.findFirst({
    where: { id: reminder.id, requiresAcknowledgement: true, acknowledgedAt: null, status: "SENT" },
    select: { id: true },
  });
  if (stillPending) {
    await scheduleAcknowledgementFollowUp(
      reminder.id,
      reminder.acknowledgementIntervalMinutes ?? 5,
      slot === "a" ? "b" : "a",
    );
  }
}

function formatReminderNotification(reminder: {
  message: string;
  scheduledAt: Date;
  requiresAcknowledgement: boolean;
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

  if (!task) return formatPersonalReminder(title, eventAt, timezone, reminder.requiresAcknowledgement);

  return [
    "✅ *Hora da tarefa*",
    "",
    `*${capitalize(title)}*`,
    "",
    `Sua tarefa está programada para *${formatTime(eventAt, timezone)}*.`,
    description?.trim() ? `*Notas: ${description.trim()}*` : "",
  ].filter(Boolean).join("\n");
}

function formatPersonalReminder(message: string, scheduledAt: Date, timezone: string, requiresAcknowledgement: boolean) {
  const normalized = message.toLocaleLowerCase("pt-BR");
  const time = formatTime(scheduledAt, timezone);

  if (requiresAcknowledgement) {
    const personalMessage = message
      .replace(/\bminha\b/gi, "sua")
      .replace(/\bmeu\b/gi, "seu")
      .trim();
    const naturalAction = personalMessage
      ? personalMessage.charAt(0).toLocaleLowerCase("pt-BR") + personalMessage.slice(1)
      : "concluir esta ação";
    const icon = /(água|agua|hidrata)/.test(normalized)
      ? "💧"
      : /(remédio|remedio|medicação|medicacao)/.test(normalized)
        ? "💊"
        : /\b(ir|buscar|levar|sair|passar|pegar)\b/.test(normalized)
          ? "🚗"
          : "🔔";
    const confirmationInstruction = acknowledgementButtonText(message).includes("fui")
      ? "*Confirme abaixo quando já tiver ido.*"
      : "*Confirme abaixo quando concluir.*";
    return [
      `${icon} *Hora de ${naturalAction}!*`,
      "",
      `O alerta começou às *${time}*.`,
      "",
      confirmationInstruction,
    ].join("\n");
  }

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

function acknowledgementButtonText(message: string) {
  if (/(água|agua|hidrata)/i.test(message)) return "✅ Já fiz";
  return /\b(ir|buscar|levar|sair|passar|pegar|retirar)\b/i.test(message) ? "✅ Já fui" : "✅ Já fiz";
}

function formatTime(value: Date, timezone: string) {
  return new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: timezone }).format(value);
}


async function recoverStuckJobs() {
  const before = new Date(Date.now() - 5 * 60 * 1_000);
  await prisma.reminder.updateMany({ where: { status: "PROCESSING", updatedAt: { lt: before } }, data: { status: "PENDING" } });
  const pending = await prisma.reminder.findMany({ where: { status: "PENDING", scheduledAt: { lte: new Date(Date.now() + 60_000) } }, select: { id: true, scheduledAt: true } });
  const waitingForAcknowledgement = await prisma.reminder.findMany({
    where: { status: "SENT", requiresAcknowledgement: true, acknowledgedAt: null },
    select: { id: true, acknowledgementIntervalMinutes: true },
  });
  await Promise.all([
    ...pending.map((reminder) => schedule(reminder.id, reminder.scheduledAt)),
    ...waitingForAcknowledgement.map((reminder) => ensureAcknowledgementFollowUp(reminder.id, reminder.acknowledgementIntervalMinutes ?? 5)),
  ]);
}

const worker = new Worker(
  queueName,
  async (job) => job.name === "acknowledgement-follow-up"
    ? deliverAcknowledgementFollowUp(job.data.reminderId as string, job.data.slot === "b" ? "b" : "a")
    : deliver(job.data.reminderId as string),
  { connection, prefix, concurrency: 8 },
);
worker.on("error", (error) => console.error("Worker de lembretes:", error.message));
worker.on("failed", (job, error) => console.error(`Lembrete ${job?.id} falhou:`, error.message));
const recover = () => recoverStuckJobs().catch((error) => console.error("Recuperação de lembretes:", error.message));
const recoveryTimer = setInterval(() => { void recover(); }, 30_000);
recoveryTimer.unref();
return { worker, queue: remindersQueue, ready: recover(), async close() {
  clearInterval(recoveryTimer);
  await worker.close();
  await remindersQueue.close();
} };
}

if (require.main === module) {
  const prisma = new PrismaClient();
  const connection = new IORedis(process.env.REDIS_URL ?? "redis://localhost:6379", { maxRetriesPerRequest: null });
  startReminderWorker(prisma, connection);
  startInformationRoutineWorker(prisma, connection);
}
