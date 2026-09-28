import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { createAppointmentInput, updateAppointmentInput } from "@assessor/contracts";
import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class AppointmentsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, rawInput: unknown) {
    const input = createAppointmentInput.parse(rawInput);
    const startAt = new Date(input.startAt); const endAt = new Date(input.endAt);
    this.assertRange(startAt, endAt);
    await this.assertNoConflict(userId, startAt, endAt);
    return this.prisma.appointment.create({ data: { userId, ...input, startAt, endAt } });
  }

  list(userId: string, from?: Date, to?: Date) {
    return this.prisma.appointment.findMany({
      where: { userId, status: "SCHEDULED", startAt: from || to ? { gte: from, lte: to } : undefined },
      orderBy: { startAt: "asc" },
    });
  }

  async update(userId: string, rawInput: unknown) {
    const input = updateAppointmentInput.parse(rawInput);
    const current = await this.prisma.appointment.findFirst({ where: { id: input.appointmentId, userId, status: "SCHEDULED" } });
    if (!current) throw new NotFoundException("Compromisso não encontrado.");
    const startAt = input.startAt ? new Date(input.startAt) : current.startAt;
    const endAt = input.endAt ? new Date(input.endAt) : current.endAt;
    this.assertRange(startAt, endAt);
    await this.assertNoConflict(userId, startAt, endAt, current.id);
    const { appointmentId, ...data } = input;
    return this.prisma.appointment.update({ where: { id: appointmentId }, data: { ...data, startAt, endAt } });
  }

  async cancel(userId: string, appointmentId: string) {
    const record = await this.prisma.appointment.findFirst({ where: { id: appointmentId, userId, status: "SCHEDULED" } });
    if (!record) throw new NotFoundException("Compromisso não encontrado.");
    return this.prisma.appointment.update({ where: { id: appointmentId }, data: { status: "CANCELLED" } });
  }

  async complete(userId: string, appointmentId: string) {
    const record = await this.prisma.appointment.findFirst({
      where: { id: appointmentId, userId, status: "SCHEDULED" },
    });
    if (!record) throw new NotFoundException("Compromisso não encontrado.");
    if (record.startAt > new Date()) throw new ConflictException("Esse compromisso ainda não começou.");
    return this.prisma.appointment.update({
      where: { id: appointmentId },
      data: { status: "COMPLETED", completedAt: new Date() },
    });
  }

  private assertRange(startAt: Date, endAt: Date) {
    if (endAt <= startAt) throw new ConflictException("O fim precisa ser posterior ao início.");
  }

  private async assertNoConflict(userId: string, startAt: Date, endAt: Date, ignoredId?: string) {
    const conflict = await this.prisma.appointment.findFirst({
      where: { userId, status: "SCHEDULED", id: ignoredId ? { not: ignoredId } : undefined, startAt: { lt: endAt }, endAt: { gt: startAt } },
      select: { id: true, title: true, startAt: true, endAt: true },
    });
    if (conflict) throw new ConflictException({ message: "Há conflito de horário.", conflict });
  }
}
