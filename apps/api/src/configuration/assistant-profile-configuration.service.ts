import { BadRequestException, Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

const settingKeys = {
  displayName: "assistant_display_name",
  styleInstructions: "assistant_style_instructions",
  proactivity: "assistant_proactivity",
  dailyBriefingEnabled: "assistant_daily_briefing_enabled",
  dailyBriefingHour: "assistant_daily_briefing_hour",
} as const;

type SettingKey = (typeof settingKeys)[keyof typeof settingKeys];

export type AssistantProactivity = "DISCREET" | "BALANCED" | "PROACTIVE";

export type AssistantProfile = {
  displayName: string;
  styleInstructions: string;
  proactivity: AssistantProactivity;
  dailyBriefingEnabled: boolean;
  dailyBriefingHour: number;
};

export type UpdateAssistantProfile = Partial<AssistantProfile>;

const defaults: AssistantProfile = {
  displayName: "LIA",
  styleInstructions: "Fale em português do Brasil de forma acolhedora, objetiva e prática. Use frases curtas, organização visual, emojis discretos quando ajudarem e confirme ações com clareza.",
  proactivity: "BALANCED",
  dailyBriefingEnabled: true,
  dailyBriefingHour: 8,
};

@Injectable()
export class AssistantProfileConfigurationService {
  constructor(private readonly prisma: PrismaService) {}

  async runtimeConfiguration(): Promise<AssistantProfile> {
    const settings = await this.getSettings();
    const proactivity = settings.get(settingKeys.proactivity);
    return {
      displayName: settings.get(settingKeys.displayName)?.trim() || defaults.displayName,
      styleInstructions: settings.get(settingKeys.styleInstructions)?.trim() || defaults.styleInstructions,
      proactivity: proactivity === "DISCREET" || proactivity === "PROACTIVE" || proactivity === "BALANCED" ? proactivity : defaults.proactivity,
      dailyBriefingEnabled: settings.get(settingKeys.dailyBriefingEnabled) ? settings.get(settingKeys.dailyBriefingEnabled) !== "false" : defaults.dailyBriefingEnabled,
      dailyBriefingHour: this.validHour(settings.get(settingKeys.dailyBriefingHour)),
    };
  }

  async update(input: UpdateAssistantProfile) {
    if (!Object.values(input).some((value) => value !== undefined)) throw new BadRequestException("Informe ao menos uma preferência de comunicação.");
    if (input.displayName !== undefined) await this.upsert(settingKeys.displayName, this.requiredText(input.displayName, "Nome da assistente"));
    if (input.styleInstructions !== undefined) await this.upsert(settingKeys.styleInstructions, this.requiredText(input.styleInstructions, "Estilo de comunicação"));
    if (input.proactivity !== undefined) await this.upsert(settingKeys.proactivity, input.proactivity);
    if (input.dailyBriefingEnabled !== undefined) await this.upsert(settingKeys.dailyBriefingEnabled, String(input.dailyBriefingEnabled));
    if (input.dailyBriefingHour !== undefined) {
      if (!Number.isInteger(input.dailyBriefingHour) || input.dailyBriefingHour < 0 || input.dailyBriefingHour > 23) throw new BadRequestException("O horário do resumo diário deve estar entre 0 e 23.");
      await this.upsert(settingKeys.dailyBriefingHour, String(input.dailyBriefingHour));
    }
    return this.runtimeConfiguration();
  }

  private async getSettings() {
    const rows = await this.prisma.adminSetting.findMany({ where: { key: { in: Object.values(settingKeys) } }, select: { key: true, value: true } });
    return new Map(rows.map((row) => [row.key as SettingKey, row.value]));
  }

  private upsert(key: SettingKey, value: string) {
    return this.prisma.adminSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
  }

  private requiredText(value: string, field: string) {
    const normalized = value.trim();
    if (!normalized) throw new BadRequestException(`${field} não pode ficar vazio.`);
    return normalized;
  }

  private validHour(value?: string) {
    const hour = Number(value);
    return Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : defaults.dailyBriefingHour;
  }
}
