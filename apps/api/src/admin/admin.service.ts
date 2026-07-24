import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { RemindersService } from "../reminders/reminders.service";
import { AiConfigurationService } from "../configuration/ai-configuration.service";
import { WhatsAppConfigurationService } from "../configuration/whatsapp-configuration.service";

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly remindersService: RemindersService,
    private readonly aiConfiguration: AiConfigurationService,
    private readonly whatsappConfiguration: WhatsAppConfigurationService,
  ) {}

  async overview() {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const [users, messages, remindersSent, reminderFailures, pendingReminders] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.actionLog.count({ where: { action: "message_received", createdAt: { gte: today } } }),
      this.prisma.reminder.count({ where: { status: "SENT", sentAt: { gte: today } } }),
      this.prisma.reminder.count({ where: { status: "FAILED" } }),
      this.prisma.reminder.findMany({
        where: { status: "FAILED" }, orderBy: { updatedAt: "desc" }, take: 5,
        include: { user: { select: { name: true, phone: true } } },
      }),
    ]);
    return { metrics: { users, messages, remindersSent, reminderFailures }, pendingReminders };
  }

  users(query?: string) {
    return this.prisma.user.findMany({
      where: query ? { OR: [{ name: { contains: query, mode: "insensitive" } }, { phone: { contains: query } }, { whatsappId: { contains: query } }] } : undefined,
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, name: true, phone: true, whatsappId: true, timezone: true, createdAt: true, _count: { select: { appointments: true, tasks: true } } },
    });
  }

  actionLogs() {
    return this.prisma.actionLog.findMany({
      include: { user: { select: { name: true, phone: true, whatsappId: true } } },
      orderBy: { createdAt: "desc" }, take: 50,
    });
  }

  reminders() {
    return this.prisma.reminder.findMany({
      include: { user: { select: { name: true, phone: true } } },
      orderBy: { scheduledAt: "asc" }, take: 50,
    });
  }

  async integrations() {
    const [ai, whatsapp] = await Promise.all([this.aiConfiguration.status(), this.whatsappConfiguration.status()]);
    return {
      provider: whatsapp.provider,
      ai: {
        ...ai,
        required: ["OPENAI_API_KEY"],
      },
      meta: {
        configured: whatsapp.meta.configured,
        webhookPath: "/webhooks/meta",
        required: ["META_VERIFY_TOKEN", "META_ACCESS_TOKEN", "META_PHONE_NUMBER_ID"],
      },
      evolution: {
        configured: whatsapp.evolution.configured,
        webhookPath: "/webhooks/evolution",
        required: ["EVOLUTION_API_URL", "EVOLUTION_API_KEY", "EVOLUTION_INSTANCE", "EVOLUTION_WEBHOOK_API_KEY"],
      },
    };
  }

  async operations() {
    const [users, pendingReminders, failedReminders, actionsToday] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.reminder.count({ where: { status: "PENDING" } }),
      this.prisma.reminder.count({ where: { status: "FAILED" } }),
      this.prisma.actionLog.count({ where: { createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } } }),
    ]);
    const whatsapp = await this.whatsappConfiguration.status();
    return {
      provider: whatsapp.provider,
      users,
      pendingReminders,
      failedReminders,
      actionsToday,
      worker: "BullMQ · Redis · lembretes + resumo diário",
    };
  }

  retryReminder(reminderId: string) { return this.remindersService.retry(reminderId); }
}
