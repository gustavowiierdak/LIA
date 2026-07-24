import { Injectable, NotFoundException } from "@nestjs/common";
import { createReminderInput } from "@assessor/contracts";
import { randomUUID } from "crypto";
import { PrismaService } from "../prisma/prisma.service";
import { ReminderQueueService } from "../queues/reminder-queue.service";

@Injectable()
export class RemindersService {
  constructor(private readonly prisma: PrismaService, private readonly queue: ReminderQueueService) {}

  async create(userId: string, rawInput: unknown) {
    const input = createReminderInput.parse(rawInput);
    await this.assertTargetBelongsToUser(userId, input.appointmentId, input.taskId);
    const reminder = await this.prisma.reminder.create({
      data: { ...input, userId, scheduledAt: new Date(input.scheduledAt), idempotencyKey: randomUUID() },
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
