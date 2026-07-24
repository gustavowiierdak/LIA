import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { AiToolsService } from "./ai-tools.service";

type RoutineDraft = {
  message: string;
  intervalMinutes: number;
  startAt: string;
  createdAt: string;
};

export type RoutineWorkflowOutcome =
  | { kind: "reply"; text: string }
  | { kind: "created"; reminder: unknown };

/**
 * Fluxo determinístico para hábitos recorrentes. Ele evita que o modelo trate
 * uma rotina simples como um formulário e mantém a informação parcial por usuário.
 */
@Injectable()
export class RoutineWorkflowService {
  private readonly preferenceKey = "pending_routine_workflow";

  constructor(
    private readonly prisma: PrismaService,
    private readonly tools: AiToolsService,
  ) {}

  async handle(userId: string, text: string, timezone: string): Promise<RoutineWorkflowOutcome | undefined> {
    const pending = await this.pendingRoutine(userId);
    if (pending) return this.completePendingRoutine(userId, text, timezone, pending);

    const routine = this.parseRoutineRequest(text);
    if (!routine) return undefined;

    const endAt = this.parseEndAt(text, timezone);
    const draft: RoutineDraft = {
      ...routine,
      startAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };

    if (endAt) return this.createRoutine(userId, draft, endAt);

    await this.saveDraft(userId, draft);
    return { kind: "reply", text: `Claro! Até que horas você quer receber os lembretes para *${draft.message}* hoje?` };
  }

  private async completePendingRoutine(userId: string, text: string, timezone: string, draft: RoutineDraft): Promise<RoutineWorkflowOutcome> {
    if (/^(cancelar|cancela|deixa pra lá|deixa pra la|não quero|nao quero)[.! ]*$/i.test(text.trim())) {
      await this.clearDraft(userId);
      return { kind: "reply", text: "Tudo bem, não vou criar essa rotina." };
    }

    const endAt = this.parseEndAt(text, timezone);
    if (!endAt) {
      return { kind: "reply", text: "Só preciso saber até que horas hoje. Por exemplo: *até as 16h*." };
    }

    return this.createRoutine(userId, draft, endAt);
  }

  private async createRoutine(userId: string, draft: RoutineDraft, endAt: Date): Promise<RoutineWorkflowOutcome> {
    const startAt = new Date(draft.startAt);
    if (endAt <= startAt) {
      return { kind: "reply", text: "Esse horário já passou. Até que horas você quer receber os lembretes?" };
    }

    const reminder = await this.tools.execute(userId, "create_reminder", {
      message: draft.message,
      scheduledAt: startAt.toISOString(),
      recurrenceRule: `RRULE:FREQ=MINUTELY;INTERVAL=${draft.intervalMinutes};UNTIL=${this.toRruleUtc(endAt)}`,
    });
    await this.clearDraft(userId);
    return { kind: "created", reminder };
  }

  private parseRoutineRequest(text: string): Omit<RoutineDraft, "startAt" | "createdAt"> | undefined {
    if (!/(?:me\s+lembre|preciso\s+que\s+(?:você|vc)\s+me\s+lembre|lembre[- ]?me)/i.test(text)) return undefined;

    const repeated = text.match(/\bde\s+(\d{1,3})\s+em\s+\1\s+(minutos?|mins?|horas?|hrs?)\b/i);
    const every = text.match(/\ba\s+cada\s+(\d{1,3})\s+(minutos?|mins?|horas?|hrs?)\b/i);
    const match = repeated ?? every;
    if (!match) return undefined;

    const count = Number(match[1]);
    const unit = match[2].toLowerCase();
    const intervalMinutes = /(hora|hr)/.test(unit) ? count * 60 : count;
    if (!Number.isInteger(intervalMinutes) || intervalMinutes < 5 || intervalMinutes > 24 * 60) return undefined;

    const message = text
      .replace(/^(?:preciso\s+que\s+(?:você|vc)\s+)?me\s+lembre\s*/i, "")
      .replace(match[0], "")
      .replace(/\s+(?:até|ate)\s+.+$/i, "")
      .replace(/^\s*(?:de|para)\s+/i, "")
      .replace(/[.?!]+$/g, "")
      .trim();
    if (!message) return undefined;

    return { message, intervalMinutes };
  }

  private parseEndAt(text: string, timezone: string): Date | undefined {
    if (!/(?:^|\s)(?:até|ate)(?=\s|$)/i.test(text)) return undefined;
    const time = text.match(/\b(\d{1,2})(?:[:h](\d{2})?)\b/i);
    if (!time) return undefined;
    const hour = Number(time[1]);
    const minute = Number(time[2] ?? 0);
    if (hour > 23 || minute > 59) return undefined;

    const localDate = this.localDate(timezone, /\bamanhã\b/i.test(text) ? 1 : 0);
    return this.localDateTimeToUtc(localDate, hour, minute, timezone);
  }

  private async pendingRoutine(userId: string): Promise<RoutineDraft | undefined> {
    const preference = await this.prisma.userPreference.findUnique({ where: { userId_key: { userId, key: this.preferenceKey } } });
    if (!preference) return undefined;
    try {
      const draft = JSON.parse(preference.value) as RoutineDraft;
      if (!draft.message || !Number.isInteger(draft.intervalMinutes) || !draft.startAt || Date.now() - new Date(draft.createdAt).getTime() > 60 * 60_000) {
        await this.clearDraft(userId);
        return undefined;
      }
      return draft;
    } catch {
      await this.clearDraft(userId);
      return undefined;
    }
  }

  private saveDraft(userId: string, draft: RoutineDraft) {
    return this.prisma.userPreference.upsert({
      where: { userId_key: { userId, key: this.preferenceKey } },
      create: { userId, key: this.preferenceKey, value: JSON.stringify(draft) },
      update: { value: JSON.stringify(draft) },
    });
  }

  private clearDraft(userId: string) {
    return this.prisma.userPreference.deleteMany({ where: { userId, key: this.preferenceKey } });
  }

  private localDate(timezone: string, daysFromToday: number) {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
    const year = parts.find((part) => part.type === "year")?.value;
    const month = parts.find((part) => part.type === "month")?.value;
    const day = parts.find((part) => part.type === "day")?.value;
    const date = new Date(`${year}-${month}-${day}T12:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + daysFromToday);
    return date.toISOString().slice(0, 10);
  }

  private localDateTimeToUtc(date: string, hour: number, minute: number, timezone: string) {
    const nominal = new Date(`${date}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00.000Z`);
    const timezoneName = new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "shortOffset", hour: "2-digit" })
      .formatToParts(new Date(`${date}T12:00:00.000Z`))
      .find((part) => part.type === "timeZoneName")?.value ?? "GMT+0";
    const match = timezoneName.match(/^GMT([+-])(\d{1,2})(?::(\d{2}))?$/);
    const offsetMinutes = match ? (Number(match[2]) * 60 + Number(match[3] ?? 0)) * (match[1] === "+" ? 1 : -1) : 0;
    return new Date(nominal.getTime() - offsetMinutes * 60_000);
  }

  private toRruleUtc(date: Date) {
    return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  }
}
