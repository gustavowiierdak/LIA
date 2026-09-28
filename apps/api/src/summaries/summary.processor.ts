import { Injectable } from "@nestjs/common";
import { Processor, WorkerHost } from "@nestjs/bullmq";
import type { Job } from "bullmq";
import { AiOrchestratorService } from "../ai/ai-orchestrator.service";
import { AssistantProfileConfigurationService, type AssistantProfile } from "../configuration/assistant-profile-configuration.service";
import { PrismaService } from "../prisma/prisma.service";
import { WhatsAppService } from "../whatsapp/whatsapp.service";
import { DAILY_SUMMARY_QUEUE } from "./summary.constants";
import { customerAccessAllowed } from "@assessor/contracts";

@Injectable()
@Processor(DAILY_SUMMARY_QUEUE)
export class SummaryProcessor extends WorkerHost {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiOrchestratorService,
    private readonly messaging: WhatsAppService,
    private readonly assistantProfile: AssistantProfileConfigurationService,
  ) { super(); }

  async process(_job: Job) {
    const users = await this.prisma.user.findMany({ where: { isActive: true, whatsappIdentities: { some: {} } }, include: { preferences: true, customerAccount: true } });
    const profile = await this.assistantProfile.runtimeConfiguration();
    let sent = 0;
    let skipped = 0;
    for (const user of users) {
      if (!customerAccessAllowed(user)) { skipped += 1; continue; }
      if (!this.isDue(user.timezone, user.preferences, profile)) { skipped += 1; continue; }
      const recent = await this.prisma.actionLog.findFirst({ where: { userId: user.id, action: "daily_summary_sent", createdAt: { gte: new Date(Date.now() - 90 * 60_000) } } });
      if (recent) { skipped += 1; continue; }
      try {
        const body = await this.ai.generateDailySummary(user.id, user.timezone);
        const result = await this.messaging.sendTextForUser(user.id, user.phone, body);
        await this.prisma.actionLog.create({ data: { userId: user.id, action: "daily_summary_sent", input: { provider: result.provider }, output: { externalId: result.externalId ?? null }, status: "SUCCESS" } });
        sent += 1;
      } catch (error) {
        await this.prisma.actionLog.create({ data: { userId: user.id, action: "daily_summary_failed", input: { channel: "user_primary" }, output: { error: error instanceof Error ? error.message : "falha no resumo diário" }, status: "FAILED" } });
      }
    }
    return { users: users.length, sent, skipped };
  }

  private isDue(timezone: string, preferences: Array<{ key: string; value: string }>, profile: AssistantProfile) {
    const preference = (key: string, fallback: string) => preferences.find((item) => item.key === key)?.value ?? fallback;
    if (!profile.dailyBriefingEnabled || preference("daily_summary_enabled", "true").toLowerCase() === "false") return false;
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
    const hour = Number(parts.find((part) => part.type === "hour")?.value ?? -1);
    const minute = Number(parts.find((part) => part.type === "minute")?.value ?? -1);
    const configuredHour = Number(preference("daily_summary_hour", String(profile.dailyBriefingHour)));
    const configuredMinute = Number(preference("daily_summary_minute", "0"));
    return hour === configuredHour && minute <= configuredMinute + 5;
  }
}
