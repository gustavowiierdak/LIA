import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { z } from "zod";
import { AppointmentsService } from "../appointments/appointments.service";
import { PrismaService } from "../prisma/prisma.service";
import { RemindersService } from "../reminders/reminders.service";
import { TasksService } from "../tasks/tasks.service";
import { PortalAuthService } from "../portal/portal-auth.service";
import { MemoryService } from "../memory/memory.service";
import { InformationRoutinesService } from "../information-routines/information-routines.service";

const toolNameSchema = z.enum([
  "create_appointment", "list_appointments", "update_appointment", "cancel_appointment", "find_available_time",
  "create_task", "list_tasks", "complete_task", "delete_task", "create_reminder", "list_reminders",
  "cancel_reminder", "update_routine", "organize_day", "generate_daily_summary",
  "complete_appointment",
  "create_portal_link", "clear_memory",
  "create_information_routine", "list_information_routines", "update_information_routine", "cancel_information_routine",
  "get_user_location", "set_user_location", "clear_user_location",
]);

const appointmentIdSchema = z.object({ appointmentId: z.string().uuid() });
const taskIdSchema = z.object({ taskId: z.string().uuid() });
const reminderIdSchema = z.object({ reminderId: z.string().uuid() });
const routineChangeSchema = reminderIdSchema.extend({ intervalMinutes: z.number().int().min(1).max(1440) });
const appointmentListSchema = z.object({ from: z.string().datetime().optional(), to: z.string().datetime().optional() });
const taskListSchema = z.object({ status: z.enum(["PENDING", "COMPLETED", "CANCELLED"]).optional() });
const availableTimeSchema = z.object({ fromAt: z.string().datetime(), toAt: z.string().datetime(), durationMinutes: z.number().int().min(15).max(480) });
const daySchema = z.object({ date: z.string().date().optional() });
const informationRoutineIdSchema = z.object({ routineId: z.string().uuid() });
const userLocationSchema = z.object({ location: z.string().trim().min(2).max(120) });

export type AiToolName = z.infer<typeof toolNameSchema>;

@Injectable()
export class AiToolsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly appointments: AppointmentsService,
    private readonly tasks: TasksService,
    private readonly reminders: RemindersService,
    private readonly portalAuth: PortalAuthService,
    private readonly memory: MemoryService,
    private readonly informationRoutines: InformationRoutinesService,
  ) {}

  async execute(userId: string, rawToolName: string, input: unknown) {
    const toolName = toolNameSchema.parse(rawToolName);
    const safeInput = this.removeReservedFields(input);
    const output = await this.dispatch(userId, toolName, safeInput);
    const status = this.isConfirmation(output) ? "PENDING_CONFIRMATION" : "SUCCESS";
    const loggedOutput = toolName === "create_portal_link" ? { linkGenerated: true, expiresAt: (output as { expiresAt?: Date }).expiresAt ?? null } : output;
    await this.log(userId, toolName, safeInput, loggedOutput, status);
    return output;
  }

  async confirmLatest(userId: string) {
    const confirmation = await this.prisma.confirmation.findFirst({
      where: { userId, status: "PENDING", expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
    });
    if (!confirmation) throw new NotFoundException("Não encontrei nenhuma confirmação pendente.");
    const result = await this.confirm(userId, confirmation.id);
    return { action: confirmation.action as AiToolName, result };
  }

  async confirm(userId: string, confirmationId: string) {
    const confirmation = await this.prisma.confirmation.findFirst({ where: { id: confirmationId, userId, status: "PENDING" } });
    if (!confirmation) throw new NotFoundException("Confirmação pendente não encontrada.");
    if (confirmation.expiresAt < new Date()) {
      await this.prisma.confirmation.update({ where: { id: confirmation.id }, data: { status: "EXPIRED" } });
      throw new BadRequestException("A confirmação expirou.");
    }
    const result = await this.executeSensitive(userId, confirmation.action as AiToolName, confirmation.input);
    await this.prisma.confirmation.update({ where: { id: confirmation.id }, data: { status: "CONFIRMED", confirmedAt: new Date() } });
    await this.log(userId, `${confirmation.action}_confirmed`, confirmation.input, result, "SUCCESS");
    return result;
  }

  private async dispatch(userId: string, toolName: AiToolName, input: unknown): Promise<unknown> {
    switch (toolName) {
      case "create_appointment": return this.appointments.create(userId, input);
      case "list_appointments": { const v = appointmentListSchema.parse(input); return this.appointments.list(userId, v.from ? new Date(v.from) : undefined, v.to ? new Date(v.to) : undefined); }
      case "update_appointment": return this.requestConfirmation(userId, toolName, input);
      case "cancel_appointment": return this.requestConfirmation(userId, toolName, appointmentIdSchema.parse(input));
      case "complete_appointment": { const v = appointmentIdSchema.parse(input); return this.appointments.complete(userId, v.appointmentId); }
      case "find_available_time": return this.findAvailableTime(userId, availableTimeSchema.parse(input));
      case "create_task": return this.tasks.create(userId, input);
      case "list_tasks": { const v = taskListSchema.parse(input); return this.tasks.list(userId, v.status); }
      case "complete_task": { const v = taskIdSchema.parse(input); return this.tasks.complete(userId, v.taskId); }
      case "delete_task": return this.requestConfirmation(userId, toolName, taskIdSchema.parse(input));
      case "create_reminder": return this.reminders.create(userId, input);
      case "list_reminders": return this.reminders.list(userId);
      case "cancel_reminder": return this.requestConfirmation(userId, toolName, reminderIdSchema.parse(input));
      case "update_routine": {
        const v = routineChangeSchema.parse(input);
        const preview = await this.reminders.previewRoutineChange(userId, v.reminderId, v.intervalMinutes);
        await this.prisma.confirmation.updateMany({ where: { userId, action: "update_routine", status: "PENDING" }, data: { status: "EXPIRED" } });
        return { ...await this.requestConfirmation(userId, toolName, v), message: preview.source.message, previousRule: preview.source.recurrenceRule, recurrenceRule: preview.recurrenceRule };
      }
      case "organize_day": return this.organizeDay(userId, daySchema.parse(input));
      case "generate_daily_summary": return this.dailySummary(userId, daySchema.parse(input));
      case "create_portal_link": return this.portalAuth.createAccessLink(userId);
      case "clear_memory": return this.requestConfirmation(userId, toolName, {});
      case "create_information_routine": return this.informationRoutines.create(userId, input);
      case "list_information_routines": return this.informationRoutines.list(userId);
      case "update_information_routine": return this.requestConfirmation(userId, toolName, input);
      case "cancel_information_routine": return this.requestConfirmation(userId, toolName, informationRoutineIdSchema.parse(input));
      case "get_user_location": return this.informationRoutines.getLocation(userId);
      case "set_user_location": return this.informationRoutines.setLocation(userId, userLocationSchema.parse(input).location);
      case "clear_user_location": return this.requestConfirmation(userId, toolName, {});
    }
  }

  private async executeSensitive(userId: string, toolName: AiToolName, input: unknown) {
    switch (toolName) {
      case "update_appointment": return this.appointments.update(userId, input);
      case "cancel_appointment": return this.appointments.cancel(userId, appointmentIdSchema.parse(input).appointmentId);
      case "delete_task": return this.tasks.delete(userId, taskIdSchema.parse(input).taskId);
      case "cancel_reminder": return this.reminders.cancel(userId, reminderIdSchema.parse(input).reminderId);
      case "update_routine": { const v = routineChangeSchema.parse(input); return this.reminders.updateRoutine(userId, v.reminderId, v.intervalMinutes); }
      case "clear_memory": return this.memory.clear(userId);
      case "update_information_routine": return this.informationRoutines.update(userId, input);
      case "cancel_information_routine": return this.informationRoutines.cancel(userId, informationRoutineIdSchema.parse(input).routineId);
      case "clear_user_location": return this.informationRoutines.clearLocation(userId);
      default: throw new BadRequestException("Esta ação não exige confirmação.");
    }
  }

  private async requestConfirmation(userId: string, action: AiToolName, input: unknown) {
    const confirmation = await this.prisma.confirmation.create({ data: { userId, action, input: input as object, expiresAt: new Date(Date.now() + 10 * 60 * 1_000) } });
    return { requiresConfirmation: true, confirmationId: confirmation.id, expiresAt: confirmation.expiresAt };
  }

  private async findAvailableTime(userId: string, input: z.infer<typeof availableTimeSchema>) {
    const from = new Date(input.fromAt); const to = new Date(input.toAt);
    if (to <= from) throw new BadRequestException("A janela de busca é inválida.");
    const appointments = await this.appointments.list(userId, from, to);
    const durationMs = input.durationMinutes * 60_000;
    let cursor = from.getTime();
    const slots: Array<{ startAt: string; endAt: string }> = [];
    for (const appointment of appointments) {
      const start = appointment.startAt.getTime();
      if (start - cursor >= durationMs) slots.push({ startAt: new Date(cursor).toISOString(), endAt: new Date(cursor + durationMs).toISOString() });
      cursor = Math.max(cursor, appointment.endAt.getTime());
      if (slots.length === 3) break;
    }
    if (slots.length < 3 && to.getTime() - cursor >= durationMs) slots.push({ startAt: new Date(cursor).toISOString(), endAt: new Date(cursor + durationMs).toISOString() });
    return slots;
  }

  private async organizeDay(userId: string, input: z.infer<typeof daySchema>) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } });
    const range = this.dayRange(input.date, user?.timezone ?? "UTC");
    const [appointments, tasks] = await Promise.all([this.appointments.list(userId, range.start, range.end), this.tasks.list(userId)]);
    const overdue = tasks.filter((task) => task.dueAt && task.dueAt < range.start);
    return { date: range.start.toISOString().slice(0, 10), appointments, priorities: [...overdue, ...tasks.filter((task) => task.priority === "URGENT" || task.priority === "HIGH")].slice(0, 5) };
  }

  private async dailySummary(userId: string, input: z.infer<typeof daySchema>) {
    const plan = await this.organizeDay(userId, input);
    return { ...plan, summary: { appointmentCount: plan.appointments.length, priorityCount: plan.priorities.length } };
  }

  private dayRange(date: string | undefined, timezone: string) {
    const dateValue = date ?? new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date());
    const nominal = new Date(`${dateValue}T00:00:00.000Z`);
    const reference = new Date(`${dateValue}T12:00:00.000Z`);
    const timezoneName = new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "shortOffset", hour: "2-digit" }).formatToParts(reference).find((part) => part.type === "timeZoneName")?.value ?? "GMT+0";
    const offsetMatch = timezoneName.match(/^GMT([+-])(\d{1,2})(?::(\d{2}))?$/);
    const offsetMinutes = offsetMatch ? (Number(offsetMatch[2]) * 60 + Number(offsetMatch[3] ?? 0)) * (offsetMatch[1] === "+" ? 1 : -1) : 0;
    const start = new Date(nominal.getTime() - offsetMinutes * 60_000);
    const end = new Date(start); end.setUTCDate(end.getUTCDate() + 1);
    return { start, end };
  }

  private log(userId: string, action: string, input: unknown, output: unknown, status: "SUCCESS" | "FAILED" | "PENDING_CONFIRMATION") {
    return this.prisma.actionLog.create({ data: { userId, action, input: input as object, output: output as object, status } });
  }

  private isConfirmation(output: unknown): output is { requiresConfirmation: true } {
    return typeof output === "object" && output !== null && "requiresConfirmation" in output && (output as { requiresConfirmation?: unknown }).requiresConfirmation === true;
  }

  private removeReservedFields(input: unknown) {
    if (!input || typeof input !== "object" || Array.isArray(input)) return input;
    const { userId: _ignoredUserId, ...safeInput } = input as Record<string, unknown>;
    return Object.fromEntries(Object.entries(safeInput).map(([key, value]) => [
      key,
      (key === "title" || key === "description" || key === "message" || key === "prompt" || key === "location") && typeof value === "string"
        ? this.cleanPresentationText(value)
        : value,
    ]));
  }

  /** Evita que marcadores de formatação virem parte do título salvo pela ferramenta. */
  private cleanPresentationText(value: string) {
    return value.trim().replace(/^[*_~`]+|[*_~`]+$/g, "").trim();
  }
}
