import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { AiToolsService } from "./ai-tools.service";
import { decodeDailyRoutine, encodeDailyRoutine, nextDailyRoutineOccurrence, localDateAt, localMinuteToUtc } from "@assessor/contracts";

type RoutineDraft = {
  message: string;
  intervalMinutes: number;
  startAt: string;
  createdAt: string;
  explicitStart?: boolean;
  daily?: boolean;
};

const timePattern = "(\\d{1,2})(?:(?::|h)(\\d{2})?)?";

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

  async handle(userId: string, text: string, timezone: string, history: Array<{ role: string; content: string }> = []): Promise<RoutineWorkflowOutcome | undefined> {
    // Notícias, cotações e clima precisam ser consultados no momento do envio;
    // não são lembretes de hábito com texto estático.
    if (/\b(?:not[ií]cias?|cota[cç][aã]o|d[oó]lar|briefing|previs[aã]o do tempo|clima)\b/i.test(text)) return undefined;
    const change = await this.handleChange(userId, text, history);
    if (change) return change;
    const routine = this.parseRoutineRequest(text);
    const pending = await this.pendingRoutine(userId);
    if (pending && !routine) return this.completePendingRoutine(userId, text, timezone, pending);
    if (!routine) return undefined;

    const explicitStart = this.parseStartAt(text, timezone);
    const startAt = explicitStart ?? new Date(Date.now() + routine.intervalMinutes * 60_000);
    const endAt = this.parseEndAt(text, timezone, startAt);
    const draft: RoutineDraft = {
      ...routine,
      startAt: startAt.toISOString(),
      createdAt: new Date().toISOString(),
      explicitStart: Boolean(explicitStart),
    };

    const daily = await this.createDailyRoutine(userId, text, timezone, draft);
    if (daily) return daily;
    if (endAt) return this.createRoutine(userId, draft, endAt);

    await this.saveDraft(userId, draft);
    return { kind: "reply", text: `Claro! Até que horas você quer receber os lembretes para *${draft.message}* hoje?` };
  }

  private async handleChange(userId: string, text: string, history: Array<{ role: string; content: string }>): Promise<RoutineWorkflowOutcome | undefined> {
    const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const isChange = (value: string) => /nao precisa mais|mude|mudar|altere|alterar|troque|trocar|em vez|^agora\b|aumente|diminua/i.test(normalize(value));
    const sameWindow = /mesmo horario|mesmos horarios|como (?:ja )?estava|que ja tava/i.test(normalize(text));
    const interval = (value: string) => {
      const matches = [...normalize(value).matchAll(/(?:de\s+(\d{1,3})\s+em\s+\1|a cada\s+(\d{1,3})|para\s+(\d{1,3})(?=\s*(?:minutos?\b|mins?\b|horas?\b|hrs?\b)))\s*(minutos?|mins?|horas?|hrs?)?/g)];
      const last = matches.at(-1);
      if (!last) return undefined;
      // An omitted unit in "de 1 em 1 minuto ... de 10 em 10" inherits the stated unit.
      const unit = last[4] ?? matches.find((item) => item[4])?.[4] ?? "minuto";
      return Number(last[1] ?? last[2] ?? last[3]) * (/hora|hr/.test(unit) ? 60 : 1);
    };
    const key = "pending_routine_change";
    if (/^(nao|cancelar|cancela|deixa pra la)[.! ]*$/i.test(normalize(text.trim()))) {
      const cancelled = await this.prisma.confirmation.updateMany({ where: { userId, action: "update_routine", status: "PENDING" }, data: { status: "EXPIRED" } });
      if (cancelled.count) {
        await this.prisma.userPreference.deleteMany({ where: { userId, key } });
        await this.clearDraft(userId);
        return { kind: "reply", text: "Tudo bem, mantive a rotina como estava." };
      }
    }
    const saved = await this.prisma.userPreference.findUnique({ where: { userId_key: { userId, key } } });
    let choice: { intervalMinutes: number; ids: string[]; createdAt: number } | undefined;
    try { if (saved) choice = JSON.parse(saved.value); } catch { /* ignore stale data */ }
    if (choice && Date.now() - choice.createdAt > 10 * 60_000) {
      await this.prisma.userPreference.deleteMany({ where: { userId, key } });
      choice = undefined;
    }
    if (choice && /^(nao|cancelar|cancela|deixa pra la)[.! ]*$/i.test(normalize(text))) {
      await this.prisma.userPreference.deleteMany({ where: { userId, key } });
      return { kind: "reply", text: "Tudo bem, mantive a rotina como estava." };
    }
    let request = text;
    if (sameWindow) request = [...history].reverse().find((message) => message.role === "user" && isChange(message.content) && interval(message.content))?.content ?? text;
    const minutes = choice?.intervalMinutes ?? interval(request);
    const shortInterval = /^(?:me lembre|me avise)?\s*(?:de\s+\d+\s+em\s+\d+|a cada\s+\d+)\s*(?:minutos?|horas?)?[.! ]*$/i.test(text.trim());
    if (!choice && !(minutes && (isChange(request) || shortInterval))) return undefined;
    if (!minutes || minutes < 1 || minutes > 1440) return { kind: "reply", text: "Qual intervalo devo usar? Pode ser de 1 a 1440 minutos." };
    let active = await this.prisma.reminder.findMany({ where: { userId, recurrenceRule: { not: null }, status: { in: ["PENDING", "PROCESSING"] } }, orderBy: { createdAt: "desc" }, take: 50 });
    if (choice) {
      // Resolve the current descendant instead of relying on an occurrence ID that may have been sent.
      const originals = await this.prisma.reminder.findMany({ where: { userId, id: { in: choice.ids } } });
      active = active.filter((item) => originals.some((old) => old.message === item.message && old.recurrenceRule === item.recurrenceRule));
    }
    const mentioned = active.filter((item) => normalize(item.message).split(/\W+/).filter((word) => word.length >= 4).some((word) => normalize(request).includes(word)));
    if (mentioned.length) active = mentioned;
    if (!active.length) return { kind: "reply", text: "Não encontrei uma rotina ativa para alterar. Qual lembrete você quer ajustar?" };
    if (active.length !== 1) {
      await this.prisma.userPreference.upsert({ where: { userId_key: { userId, key } }, create: { userId, key, value: JSON.stringify({ intervalMinutes: minutes, ids: active.map((r) => r.id), createdAt: Date.now() }) }, update: { value: JSON.stringify({ intervalMinutes: minutes, ids: active.map((r) => r.id), createdAt: Date.now() }) } });
      return { kind: "reply", text: `Qual rotina você quer mudar para ${minutes} minutos?\n${active.map((item) => `• ${item.message}`).join("\n")}` };
    }
    const selected = active[0];
    try {
      await this.tools.execute(userId, "update_routine", { reminderId: selected.id, intervalMinutes: minutes });
      await this.clearDraft(userId);
      await this.prisma.userPreference.deleteMany({ where: { userId, key } });
      const daily = decodeDailyRoutine(selected.recurrenceRule!);
      const time = (value: number) => `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
      const window = daily ? `todos os dias das ${time(daily.startMinute)} às ${time(daily.endMinute)}` : "o período já programado";
      return { kind: "reply", text: `🔄 Quer mudar *${selected.message}* para *a cada ${minutes} minutos*, mantendo ${window}?\n\nPosso confirmar a alteração?` };
    } catch (error) {
      return { kind: "reply", text: error instanceof Error ? error.message : "Não consegui preparar a alteração agora." };
    }
  }

  private async completePendingRoutine(userId: string, text: string, timezone: string, draft: RoutineDraft): Promise<RoutineWorkflowOutcome | undefined> {
    if (/^(cancelar|cancela|deixa pra lá|deixa pra la|não quero|nao quero)[.! ]*$/i.test(text.trim())) {
      await this.clearDraft(userId);
      return { kind: "reply", text: "Tudo bem, não vou criar essa rotina." };
    }

    const daily = await this.createDailyRoutine(userId, text, timezone, draft);
    if (daily) return daily;
    // A follow-up such as "das 8 às 18" also supplies the opening time.
    const explicitStart = this.parseStartAt(text, timezone);
    if (explicitStart) draft = { ...draft, startAt: explicitStart.toISOString(), explicitStart: true };
    const endAt = this.parseEndAt(text, timezone, new Date(draft.startAt));
    if (!endAt) {
      if (/(tarefa|agenda|reunião|reuniao|compromisso|que tenho|meu dia)/i.test(text)) return undefined;
      return { kind: "reply", text: "Até que horas quer que eu te lembre? Pode dizer ‘até as 18h’ ou ‘todos os dias das 8h às 18h’." };
    }

    return this.createRoutine(userId, draft, endAt);
  }

  private async createRoutine(userId: string, draft: RoutineDraft, endAt: Date): Promise<RoutineWorkflowOutcome> {
    let startAt = new Date(draft.startAt);
    // Never replay an expired draft or start a periodic habit immediately.
    if (!draft.explicitStart) startAt = new Date(Date.now() + draft.intervalMinutes * 60_000);
    else if (startAt <= new Date()) {
      const steps = Math.floor((Date.now() - startAt.getTime()) / (draft.intervalMinutes * 60_000)) + 1;
      startAt = new Date(startAt.getTime() + steps * draft.intervalMinutes * 60_000);
    }
    if (endAt < startAt) {
      return { kind: "reply", text: "Não cabe um lembrete nesse intervalo. Até que horas você quer receber os avisos?" };
    }

    const reminder = await this.tools.execute(userId, "create_reminder", {
      message: draft.message,
      scheduledAt: startAt.toISOString(),
      recurrenceRule: `RRULE:FREQ=MINUTELY;INTERVAL=${draft.intervalMinutes};UNTIL=${this.toRruleUtc(endAt)}`,
    });
    await this.clearDraft(userId);
    return { kind: "created", reminder };
  }

  private async createDailyRoutine(userId: string, text: string, timezone: string, draft: RoutineDraft): Promise<RoutineWorkflowOutcome | undefined> {
    if (!draft.daily && !/todos? os dias|todo dia|diariamente/i.test(text)) return undefined;
    const period = text.match(new RegExp(`\\b(?:das|entre)\\s+${timePattern}\\s*(?:h(?:oras?)?)?\\s+(?:às|as|até|ate)\\s+${timePattern}`, "i"));
    if (!period) {
      await this.saveDraft(userId, { ...draft, daily: true });
      return { kind: "reply", text: "Em qual horário todos os dias? Por exemplo, das 8h às 18h." };
    }
    const startMinute = Number(period[1]) * 60 + Number(period[2] ?? 0);
    const endMinute = Number(period[3]) * 60 + Number(period[4] ?? 0);
    if (Number(period[1]) > 23 || Number(period[3]) > 23 || Number(period[2] ?? 0) > 59 || Number(period[4] ?? 0) > 59 || startMinute === endMinute) {
      return { kind: "reply", text: "Me diga uma janela válida, como das 8h às 18h." };
    }
    const schedule = { timezone, intervalMinutes: draft.intervalMinutes, startMinute, endMinute };
    const reminder = await this.tools.execute(userId, "create_reminder", {
      message: draft.message,
      scheduledAt: nextDailyRoutineOccurrence(schedule, new Date()).toISOString(),
      recurrenceRule: encodeDailyRoutine(schedule),
    });
    await this.clearDraft(userId);
    return { kind: "created", reminder };
  }

  private parseRoutineRequest(text: string): Omit<RoutineDraft, "startAt" | "createdAt"> | undefined {
    text = text.replace(/\b(?:um|uma)\b(?=\s+(?:em|minutos?\b|mins?\b|horas?\b|hrs?\b))/gi, "1");
    if (!/(?:me\s+(?:lembre|lembra|avise|avisa)|lembre[- ]?me)/i.test(text)) return undefined;

    const repeated = text.match(/\bde\s+(\d{1,3})\s+em\s+\1\s+(minutos?|mins?|horas?|hrs?)\b/i);
    const every = text.match(/\ba\s+cada\s+(\d{1,3})\s+(minutos?|mins?|horas?|hrs?)\b/i);
    const match = repeated ?? every;
    if (!match) return undefined;

    const count = Number(match[1]);
    const unit = match[2].toLowerCase();
    const intervalMinutes = /(hora|hr)/.test(unit) ? count * 60 : count;
    if (!Number.isInteger(intervalMinutes) || intervalMinutes < 1 || intervalMinutes > 24 * 60) return undefined;

    const message = text
      .replace(/(?:^|\s)(?:hoje|amanhã|amanha)(?=\s|[,.;!?-]|$)\s*[,;-]?\s*/gi, " ")
      .replace(/(?:preciso\s+que\s+(?:você|vc)\s+)?\b(?:me\s+(?:lembre|lembra|avise|avisa)|lembre[- ]?me)\s*/i, "")
      .replace(match[0], "")
      .replace(/\b(?:todos? os dias|todo dia|diariamente)\b/gi, "")
      .replace(/\bpor\s+\d+\s*(?:minutos?|horas?)\b/gi, "")
      .replace(new RegExp(`\\b(?:das|entre)\\s+${timePattern}\\s*(?:h(?:oras?)?)?\\s+(?:às|as|até|ate)\\s+${timePattern}\\s*(?:h(?:oras?)?)?`, "i"), "")
      .replace(new RegExp(`\\b(?:a partir de|começando|comecando|início|inicio)\\s*(?:às|as)?\\s*${timePattern}\\s*(?:h(?:oras?)?)?`, "i"), "")
      .replace(new RegExp(`\\s+(?:até|ate)\\s*(?:às|as)?\\s*${timePattern}\\s*(?:h(?:oras?)?)?.*$`, "i"), "")
      .replace(/^\s*(?:de|para)\s+/i, "")
      .replace(/\s+/g, " ")
      .replace(/[.?!]+$/g, "")
      .trim();
    if (!message) return undefined;

    return { message, intervalMinutes };
  }

  private parseStartAt(text: string, timezone: string) {
    const period = text.match(new RegExp(`\\b(?:das|entre)\\s+${timePattern}\\s*(?:h(?:oras?)?)?\\s+(?:às|as|até|ate)\\s+${timePattern}`, "i"));
    const explicit = text.match(new RegExp(`\\b(?:a partir de|começando|comecando|início|inicio)\\s*(?:às|as)?\\s*${timePattern}`, "i"));
    const standalone = text.match(new RegExp(`(?:^|\\s)(?:hoje|amanhã|amanha)(?=\\s|[,.;!?-]|$)[^.;,]*?\\b(?:às|as)\\s*${timePattern}`, "i"));
    const match = period
      ? { hour: period[1], minute: period[2] }
      : explicit
        ? { hour: explicit[1], minute: explicit[2] }
        : standalone
          ? { hour: standalone[1], minute: standalone[2] }
          : undefined;
    if (!match) return undefined;
    const hour = Number(match.hour);
    const minute = Number(match.minute ?? 0);
    if (hour > 23 || minute > 59) return undefined;
    return this.localDateTimeToUtc(this.localDate(timezone, /(?:^|\s)(?:amanhã|amanha)(?=\s|[,.;!?-]|$)/i.test(text) ? 1 : 0), hour, minute, timezone);
  }

  private parseEndAt(text: string, timezone: string, startAt: Date): Date | undefined {
    const duration = text.match(/\bpor\s+(\d{1,4})\s*(minutos?|horas?)\b/i);
    if (duration) return new Date(Date.now() + Number(duration[1]) * (/hora/i.test(duration[2]) ? 60 : 1) * 60_000);
    const period = text.match(new RegExp(`\\b(?:das|entre)\\s+${timePattern}\\s*(?:h(?:oras?)?)?\\s+(?:às|as|até|ate)\\s+${timePattern}`, "i"));
    const until = text.match(new RegExp(`(?:^|\\s)(?:até|ate)\\s*(?:às|as)?\\s*${timePattern}`, "i"));
    const bare = text.match(new RegExp(`^\\s*(?:às|as)?\\s*${timePattern}\\s*[.!]?\\s*$`, "i"));
    const time = period
      ? { hour: period[3], minute: period[4], overnight: true }
      : until
        ? { hour: until[1], minute: until[2], overnight: false }
        : bare ? { hour: bare[1], minute: bare[2], overnight: false } : undefined;
    if (!time) return undefined;
    const hour = Number(time.hour);
    const minute = Number(time.minute ?? 0);
    if (hour > 23 || minute > 59) return undefined;

    const localDate = localDateAt(startAt, timezone);
    const endAt = localMinuteToUtc(localDate, hour * 60 + minute, timezone);
    if (time.overnight && endAt <= startAt) endAt.setUTCDate(endAt.getUTCDate() + 1);
    return endAt;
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
