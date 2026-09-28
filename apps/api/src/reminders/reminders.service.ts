import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { createReminderInput, decodeDailyRoutine, encodeDailyRoutine, nextDailyRoutineOccurrence } from "@assessor/contracts";
import { RRule, rrulestr } from "rrule";
import { randomUUID } from "crypto";
import { PrismaService } from "../prisma/prisma.service";
import { ReminderQueueService } from "../queues/reminder-queue.service";

@Injectable()
export class RemindersService {
  constructor(private readonly prisma: PrismaService, private readonly queue: ReminderQueueService) {}

  async create(userId: string, rawInput: unknown) {
    const input = createReminderInput.parse(rawInput);
    if (new Date(input.scheduledAt).getTime() < Date.now() - 5_000) {
      throw new BadRequestException("Esse horário já passou. Informe um horário futuro para o lembrete.");
    }
    if (input.recurrenceRule) {
      try {
        if (!decodeDailyRoutine(input.recurrenceRule)) {
          const rule = rrulestr(input.recurrenceRule, /^DTSTART[;:]/m.test(input.recurrenceRule) ? {} : { dtstart: new Date(input.scheduledAt) });
          // Preserve DTSTART so COUNT/INTERVAL do not reset on every delivery.
          input.recurrenceRule = rule.toString();
          if (!rule.after(new Date(input.scheduledAt), true)) throw new Error("expired");
        }
      } catch {
        throw new BadRequestException("A repetição informada é inválida ou já terminou. Confira o intervalo e o término.");
      }
    }
    await this.assertTargetBelongsToUser(userId, input.appointmentId, input.taskId);
    // Lembretes pessoais únicos sempre pedem confirmação. Essa regra fica no
    // backend para não depender da interpretação ou dos argumentos do modelo.
    const isPersonalOneOff = !input.recurrenceRule && !input.appointmentId && !input.taskId;
    const requiresAcknowledgement = input.requiresAcknowledgement || isPersonalOneOff;
    const reminder = await this.prisma.reminder.create({
      data: {
        ...input,
        userId,
        scheduledAt: new Date(input.scheduledAt),
        requiresAcknowledgement,
        acknowledgementIntervalMinutes: requiresAcknowledgement ? input.acknowledgementIntervalMinutes ?? 5 : null,
        idempotencyKey: randomUUID(),
      },
    });
    try {
      await this.queue.schedule(reminder.id, reminder.scheduledAt);
    } catch (error) {
      await this.prisma.reminder.delete({ where: { id: reminder.id } });
      throw error;
    }
    return reminder;
  }

  list(userId: string) {
    return this.prisma.reminder.findMany({ where: { userId }, orderBy: { scheduledAt: "asc" } });
  }

  async previewRoutineChange(userId: string, reminderId: string, intervalMinutes: number) {
    if (!Number.isInteger(intervalMinutes) || intervalMinutes < 1 || intervalMinutes > 1440) throw new BadRequestException("Informe um intervalo de 1 a 1440 minutos.");
    const source = await this.prisma.reminder.findFirst({ where: { id: reminderId, userId, recurrenceRule: { not: null } } });
    if (!source?.recurrenceRule) throw new NotFoundException("Rotina não encontrada.");
    const daily = decodeDailyRoutine(source.recurrenceRule);
    let recurrenceRule: string;
    let scheduledAt: Date | null;
    if (daily) {
      const schedule = { ...daily, intervalMinutes };
      recurrenceRule = encodeDailyRoutine(schedule);
      scheduledAt = nextDailyRoutineOccurrence(schedule, new Date());
    } else {
      const parsed = rrulestr(source.recurrenceRule);
      if (!(parsed instanceof RRule) || ![RRule.MINUTELY, RRule.HOURLY].includes(parsed.options.freq) || parsed.options.count) {
        throw new BadRequestException("Essa repetição precisa de uma revisão específica; não alterei sua rotina.");
      }
      const updated = new RRule({ ...parsed.origOptions, freq: RRule.MINUTELY, interval: intervalMinutes });
      recurrenceRule = updated.toString();
      scheduledAt = updated.after(new Date(), false);
    }
    if (!scheduledAt) throw new BadRequestException("Essa rotina já terminou. Qual novo período você quer usar?");
    if (recurrenceRule === source.recurrenceRule) throw new BadRequestException("Essa rotina já usa o intervalo solicitado.");
    return { source, recurrenceRule, scheduledAt };
  }

  async updateRoutine(userId: string, reminderId: string, intervalMinutes: number) {
    const { source, recurrenceRule, scheduledAt } = await this.previewRoutineChange(userId, reminderId, intervalMinutes);
    const replacement = await this.prisma.$transaction(async (tx) => {
      // Descendants retain this signature even if a delivery occurred while awaiting confirmation.
      const active = await tx.reminder.findMany({ where: { userId, message: source.message, recurrenceRule: source.recurrenceRule, appointmentId: source.appointmentId, taskId: source.taskId, status: { in: ["PENDING", "PROCESSING"] } }, take: 2 });
      if (active.length !== 1 || active[0].status !== "PENDING") throw new BadRequestException("A rotina mudou ou está enviando um aviso. Confira e confirme novamente em instantes.");
      const stopped = await tx.reminder.updateMany({ where: { id: active[0].id, userId, status: "PENDING", recurrenceRule: source.recurrenceRule }, data: { status: "CANCELLED" } });
      if (!stopped.count) throw new BadRequestException("Um aviso está sendo enviado. Confirme novamente em instantes.");
      const next = await tx.reminder.create({ data: { userId, message: source.message, appointmentId: source.appointmentId, taskId: source.taskId, recurrenceRule, scheduledAt, requiresAcknowledgement: source.requiresAcknowledgement, acknowledgementIntervalMinutes: source.acknowledgementIntervalMinutes, idempotencyKey: randomUUID() } });
      return { oldId: active[0].id, next };
    });
    // Redis operations stay outside the DB transaction. Recovery handles a temporary queue outage.
    await this.queue.cancel(replacement.oldId).catch(() => undefined);
    await this.queue.schedule(replacement.next.id, replacement.next.scheduledAt).catch(() => undefined);
    return replacement.next;
  }

  async cancel(userId: string, reminderId: string) {
    const reminder = await this.prisma.reminder.findFirst({ where: { id: reminderId, userId, status: { in: ["PENDING", "PROCESSING"] } } });
    if (!reminder) throw new NotFoundException("Lembrete não encontrado.");
    await this.queue.cancel(reminder.id);
    return this.prisma.reminder.update({ where: { id: reminder.id }, data: { status: "CANCELLED" } });
  }

  async retry(reminderId: string) {
    const reminder = await this.prisma.reminder.findFirst({ where: { id: reminderId, status: "FAILED" } });
    if (!reminder) throw new NotFoundException("Lembrete com falha não encontrado.");
    const scheduledAt = new Date();
    const reset = await this.prisma.reminder.update({ where: { id: reminder.id }, data: { status: "PENDING", scheduledAt, sentAt: null } });
    await this.queue.schedule(reset.id, scheduledAt);
    return reset;
  }

  async acknowledge(userId: string, reminderId: string) {
    const reminder = await this.prisma.reminder.findFirst({
      where: { id: reminderId, userId, status: "SENT", OR: [{ requiresAcknowledgement: true }, { recurrenceRule: { not: null } }] },
    });
    if (!reminder) throw new NotFoundException("Alerta não encontrado.");
    if (reminder.acknowledgedAt) {
      await this.queue.cancelAcknowledgement(reminder.id).catch(() => undefined);
      return { ...reminder, alreadyAcknowledged: true };
    }

    const acknowledgedAt = new Date();
    const updated = await this.prisma.reminder.updateMany({
      where: { id: reminder.id, userId, acknowledgedAt: null, status: "SENT" },
      data: { acknowledgedAt },
    });
    const result = await this.prisma.reminder.findUniqueOrThrow({ where: { id: reminder.id } });
    if (result.status !== "SENT") throw new NotFoundException("Este aviso já foi encerrado.");
    await this.queue.cancelAcknowledgement(reminder.id).catch(() => undefined);
    return { ...result, alreadyAcknowledged: updated.count === 0 };
  }

  async acknowledgeLatest(userId: string) {
    const reminder = await this.prisma.reminder.findFirst({
      where: {
        userId,
        requiresAcknowledgement: true,
        acknowledgedAt: null,
        status: { in: ["PROCESSING", "SENT"] },
      },
      orderBy: [{ sentAt: "desc" }, { scheduledAt: "desc" }],
    });
    if (!reminder) throw new NotFoundException("Não encontrei nenhum alerta aguardando sua confirmação.");
    return this.acknowledge(userId, reminder.id);
  }

  async respondNotDone(userId: string, reminderId: string, skip: boolean) {
    const reminder = await this.prisma.reminder.findFirst({ where: {
      id: reminderId, userId, status: "SENT", acknowledgedAt: null,
      OR: [{ requiresAcknowledgement: true }, { recurrenceRule: { not: null } }],
    } });
    if (!reminder) throw new NotFoundException("Este aviso já foi respondido ou encerrado.");
    if (skip) {
      const changed = await this.prisma.reminder.updateMany({ where: { id: reminder.id, userId, status: "SENT", acknowledgedAt: null }, data: { status: "CANCELLED" } });
      if (!changed.count) throw new NotFoundException("Este aviso já foi respondido ou encerrado.");
      await this.queue.cancelAcknowledgement(reminder.id).catch(() => undefined);
    }
    // No new reminder and no mutation to the next routine occurrence.
    return reminder;
  }

  private async assertTargetBelongsToUser(userId: string, appointmentId?: string, taskId?: string) {
    if (appointmentId) {
      const appointment = await this.prisma.appointment.findFirst({ where: { id: appointmentId, userId } });
      if (!appointment) throw new NotFoundException("Compromisso não encontrado.");
    }
    if (taskId) {
      const task = await this.prisma.task.findFirst({ where: { id: taskId, userId } });
      if (!task) throw new NotFoundException("Tarefa não encontrada.");
    }
  }
}
