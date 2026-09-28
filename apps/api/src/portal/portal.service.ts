import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class PortalService {
  constructor(private readonly prisma: PrismaService) {}

  async dashboard(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        phone: true,
        timezone: true,
        customerAccount: { select: { email: true, status: true, trialEndsAt: true } },
        whatsappIdentities: { select: { provider: true, phone: true, verifiedAt: true }, orderBy: { verifiedAt: "desc" } },
      },
    });
    if (!user) throw new NotFoundException("Usuário não encontrado.");
    const today = this.dayRange(user.timezone);
    const nextMonth = new Date(today.end); nextMonth.setUTCDate(nextMonth.getUTCDate() + 31);
    const [appointments, tasks, reminders, actions, preferencesRows, memory] = await Promise.all([
      this.prisma.appointment.findMany({ where: { userId, status: "SCHEDULED", startAt: { gte: today.start, lt: nextMonth } }, orderBy: { startAt: "asc" } }),
      this.prisma.task.findMany({ where: { userId, status: "PENDING" }, orderBy: [{ priority: "desc" }, { dueAt: "asc" }] }),
      this.prisma.reminder.findMany({ where: { userId, status: "PENDING", scheduledAt: { gte: new Date() } }, orderBy: { scheduledAt: "asc" }, take: 12 }),
      this.prisma.actionLog.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, action: true, status: true, createdAt: true } }),
      this.prisma.userPreference.findMany({ where: { userId } }),
      this.prisma.userMemory.findUnique({ where: { userId }, select: { facts: true, updatedAt: true } }),
    ]);
    const priorities = tasks.filter((task) => task.priority === "URGENT" || task.priority === "HIGH" || (task.dueAt && task.dueAt < today.start)).slice(0, 5);
    const todayAppointments = appointments.filter((appointment) => appointment.startAt >= today.start && appointment.startAt < today.end);
    const overdueCount = tasks.filter((task) => task.dueAt && task.dueAt < today.start).length;
    const preferences = this.readPreferences(preferencesRows);
    const personalization = this.personalization(memory, user.name, priorities, todayAppointments.length, overdueCount);
    return {
      user: { id: user.id, name: user.name, phone: user.phone, timezone: user.timezone },
      account: user.customerAccount ? {
        ...user.customerAccount,
        linked: user.whatsappIdentities.length > 0,
        identities: user.whatsappIdentities,
      } : null,
      preferences,
      personalization,
      today: { appointments: todayAppointments, tasks: tasks.slice(0, 8), reminders: reminders.slice(0, 6), priorities, overdueCount },
      calendar: appointments,
      summary: this.dailySummary(todayAppointments.length, tasks.length, overdueCount, personalization.preference),
      actions,
    };
  }

  async updatePreferences(userId: string, input: { timezone: string; reminderAdvanceMinutes: number }) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: input.timezone }).format();
    } catch {
      throw new BadRequestException("Fuso horário inválido.");
    }
    const user = await this.prisma.user.update({ where: { id: userId }, data: { timezone: input.timezone }, select: { id: true, name: true, phone: true, timezone: true } });
    await this.prisma.userPreference.upsert({
      where: { userId_key: { userId, key: "reminder_advance_minutes" } },
      create: { userId, key: "reminder_advance_minutes", value: String(input.reminderAdvanceMinutes) },
      update: { value: String(input.reminderAdvanceMinutes) },
    });
    return { user, preferences: { reminderAdvanceMinutes: input.reminderAdvanceMinutes } };
  }

  private readPreferences(preferences: Array<{ key: string; value: string }>) {
    const reminderAdvanceMinutes = Number(preferences.find((item) => item.key === "reminder_advance_minutes")?.value ?? 15);
    return { reminderAdvanceMinutes: Number.isFinite(reminderAdvanceMinutes) ? reminderAdvanceMinutes : 15 };
  }

  private personalization(memory: { facts: unknown; updatedAt: Date } | null, fallbackName: string | null, priorities: Array<{ title: string }>, appointmentCount: number, overdueCount: number) {
    const facts = memory?.facts && typeof memory.facts === "object" && !Array.isArray(memory.facts) ? memory.facts as Record<string, unknown> : {};
    const fact = (key: string) => typeof facts[key] === "string" ? facts[key].trim().slice(0, 120) : undefined;
    const preference = fact("preference");
    const focus = overdueCount > 0
      ? `Você tem ${overdueCount} tarefa${overdueCount === 1 ? " atrasada" : "s atrasadas"} para destravar primeiro.`
      : priorities[0] ? `Sua prioridade agora é ${priorities[0].title}.`
        : appointmentCount > 0 ? "Sua agenda já está organizada para hoje."
          : "Seu dia está livre para você definir o próximo passo.";
    return {
      name: fact("name") ?? fallbackName,
      preference,
      location: fact("location"),
      memoryUpdatedAt: memory?.updatedAt ?? null,
      focus,
    };
  }

  private dailySummary(appointmentCount: number, taskCount: number, overdueCount: number, preference?: string) {
    const base = `Você tem ${appointmentCount} compromisso${appointmentCount === 1 ? "" : "s"} e ${taskCount} tarefa${taskCount === 1 ? "" : "s"} pendente${taskCount === 1 ? "" : "s"} hoje.`;
    const overdue = overdueCount ? ` ${overdueCount} tarefa${overdueCount === 1 ? " está" : "s estão"} atrasada${overdueCount === 1 ? "" : "s"}.` : "";
    return `${base}${overdue}${preference ? " A LIA considerou suas preferências ao organizar este espaço." : ""}`;
  }

  private dayRange(timezone: string) {
    const dateValue = new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date());
    const nominal = new Date(`${dateValue}T00:00:00.000Z`);
    const reference = new Date(`${dateValue}T12:00:00.000Z`);
    const timezoneName = new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "shortOffset", hour: "2-digit" }).formatToParts(reference).find((part) => part.type === "timeZoneName")?.value ?? "GMT+0";
    const match = timezoneName.match(/^GMT([+-])(\d{1,2})(?::(\d{2}))?$/);
    const offsetMinutes = match ? (Number(match[2]) * 60 + Number(match[3] ?? 0)) * (match[1] === "+" ? 1 : -1) : 0;
    const start = new Date(nominal.getTime() - offsetMinutes * 60_000);
    const end = new Date(start); end.setUTCDate(end.getUTCDate() + 1);
    return { start, end };
  }
}
