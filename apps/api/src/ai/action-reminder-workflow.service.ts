import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { AiToolsService } from "./ai-tools.service";

type ActionReminderDraft = {
  message: string;
  createdAt: string;
};

export type ActionReminderWorkflowOutcome =
  | { kind: "reply"; text: string }
  | { kind: "created"; reminder: unknown };

/**
 * Fluxo determinístico para pedidos pessoais urgentes, como "preciso ir buscar
 * minha esposa". A LIA pergunta apenas quando deve avisar e mantém o alerta
 * ativo até o usuário confirmar a conclusão.
 */
@Injectable()
export class ActionReminderWorkflowService {
  private readonly preferenceKey = "pending_acknowledged_reminder_workflow";
  private readonly acknowledgementIntervalMinutes = 5;

  constructor(
    private readonly prisma: PrismaService,
    private readonly tools: AiToolsService,
  ) {}

  async handle(userId: string, text: string, timezone: string): Promise<ActionReminderWorkflowOutcome | undefined> {
    if (/\b(?:a cada|de\s+(?:\d+|um|uma)\s+em)\b/i.test(text)) return undefined;
    const pending = await this.pendingDraft(userId);
    if (pending) return this.completeDraft(userId, text, timezone, pending);

    const message = this.extractAcknowledgedAction(text);
    if (!message) return undefined;
    const scheduledAt = this.parseScheduledAt(text, timezone);
    if (scheduledAt) return this.createReminder(userId, message, scheduledAt);

    await this.saveDraft(userId, { message, createdAt: new Date().toISOString() });
    return { kind: "reply", text: "Claro. Quando você quer que eu te avise?" };
  }

  private async completeDraft(userId: string, text: string, timezone: string, draft: ActionReminderDraft): Promise<ActionReminderWorkflowOutcome> {
    if (/^(cancelar|cancela|deixa pra lá|deixa pra la|não precisa|nao precisa)[.! ]*$/i.test(text.trim())) {
      await this.clearDraft(userId);
      return { kind: "reply", text: "Tudo bem, não vou criar esse alerta." };
    }

    const scheduledAt = this.parseScheduledAt(text, timezone);
    if (!scheduledAt) return { kind: "reply", text: "Que horas você quer que eu te avise? Pode dizer, por exemplo, *daqui a 15 minutos*." };
    return this.createReminder(userId, draft.message, scheduledAt);
  }

  private async createReminder(userId: string, message: string, scheduledAt: Date): Promise<ActionReminderWorkflowOutcome> {
    if (scheduledAt <= new Date()) return { kind: "reply", text: "Esse horário já passou. Quando você quer que eu te avise?" };
    const reminder = await this.tools.execute(userId, "create_reminder", {
      message,
      scheduledAt: scheduledAt.toISOString(),
      requiresAcknowledgement: true,
      acknowledgementIntervalMinutes: this.acknowledgementIntervalMinutes,
    });
    await this.clearDraft(userId);
    return { kind: "created", reminder };
  }

  private extractAcknowledgedAction(text: string) {
    const urgent = text.match(/(?:^|[.!?]\s*)(?:eu\s+)?(?:preciso|tenho\s+que)\s+((?:ir|buscar|levar|sair|passar|pegar|tomar|fazer|comprar|resolver|entregar|enviar|ligar|pagar|retirar)\b[^.!?]{2,300})/i)?.[1];
    if (urgent) return this.cleanAction(urgent);

    // Pedidos explícitos e de curto prazo como “me avise daqui 5 minutos de
    // buscar água” representam uma ação que o usuário precisa confirmar.
    if (!/\b(?:daqui(?:\s+a)?|em)\s+\d{1,4}\s*(?:minutos?|mins?|horas?|hrs?)\b/i.test(text)) return undefined;
    const alert = text.match(/^\s*(?:por favor[, ]+)?(?:me\s+)?(?:avise|avisa)(?:-me)?\s+(.+)$/i)?.[1];
    if (!alert) return undefined;
    return this.cleanAction(alert);
  }

  private cleanAction(value: string) {
    return value
      .replace(/\b(?:daqui(?:\s+a)?|em)\s+\d{1,4}\s*(?:minutos?|mins?|horas?|hrs?)\b/gi, " ")
      .replace(/\s+(?:daqui(?:\s+a)?|em)\s+\d+\s+(?:minutos?|mins?|horas?|hrs?).*$/i, "")
      .replace(/\s+(?:hoje|amanhã|amanha)\s+(?:às|as)\s+\d{1,2}(?::\d{2}|h(?:\d{2})?)?.*$/i, "")
      .replace(/^\s*(?:de|para|que)\s+/i, "")
      .replace(/^\s*(?:eu\s+)?(?:preciso|tenho\s+que)\s+/i, "")
      .replace(/[.,;!?]+$/g, "")
      .replace(/\s+/g, " ")
      .trim() || undefined;
  }

  private parseScheduledAt(text: string, timezone: string) {
    const relative = text.match(/\b(?:daqui(?:\s+a)?|em)\s+(\d{1,4})\s*(minutos?|mins?|horas?|hrs?)\b/i);
    if (relative) {
      const amount = Number(relative[1]);
      const minutes = /hora|hr/i.test(relative[2]) ? amount * 60 : amount;
      if (minutes < 1 || minutes > 7 * 24 * 60) return undefined;
      return new Date(Date.now() + minutes * 60_000);
    }

    const absolute = text.match(/(?:^|\s)(hoje|amanhã|amanha)?\s*(?:às|as)\s*(\d{1,2})(?:(?::|h)(\d{2})?)?\b/i);
    if (!absolute) return undefined;
    const hour = Number(absolute[2]);
    const minute = Number(absolute[3] ?? 0);
    if (hour > 23 || minute > 59) return undefined;
    const dayOffset = /amanhã|amanha/i.test(absolute[1] ?? "") ? 1 : 0;
    return this.localDateTimeToUtc(this.localDate(timezone, dayOffset), hour, minute, timezone);
  }

  private async pendingDraft(userId: string): Promise<ActionReminderDraft | undefined> {
    const preference = await this.prisma.userPreference.findUnique({ where: { userId_key: { userId, key: this.preferenceKey } } });
    if (!preference) return undefined;
    try {
      const draft = JSON.parse(preference.value) as ActionReminderDraft;
      if (!draft.message || Date.now() - new Date(draft.createdAt).getTime() > 60 * 60_000) {
        await this.clearDraft(userId);
        return undefined;
      }
      return draft;
    } catch {
      await this.clearDraft(userId);
      return undefined;
    }
  }

  private saveDraft(userId: string, draft: ActionReminderDraft) {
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
    const value = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const date = new Date(`${value}T12:00:00.000Z`);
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
}
