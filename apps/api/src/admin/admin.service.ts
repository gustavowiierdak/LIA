import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { RemindersService } from "../reminders/reminders.service";
import { AiConfigurationService } from "../configuration/ai-configuration.service";
import { WhatsAppConfigurationService } from "../configuration/whatsapp-configuration.service";
import type { UpdateAdminUserDto } from "./dto/update-admin-user.dto";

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
      where: query ? { OR: [{ name: { contains: query, mode: "insensitive" } }, { phone: { contains: query } }, { whatsappId: { contains: query } }, { whatsappIdentities: { some: { OR: [{ externalId: { contains: query } }, { phone: { contains: query } }] } } }] } : undefined,
      orderBy: { lastSeenAt: "desc" },
      take: 50,
      select: {
        id: true,
        name: true,
        phone: true,
        whatsappId: true,
        timezone: true,
        isActive: true,
        firstContactAt: true,
        lastSeenAt: true,
        onboardingCompletedAt: true,
        createdAt: true,
        whatsappIdentities: {
          orderBy: [{ isPrimary: "desc" }, { verifiedAt: "desc" }],
          select: { id: true, provider: true, externalId: true, phone: true, isPrimary: true, verifiedAt: true },
        },
        customerAccount: { select: { email: true, status: true, trialEndsAt: true, createdAt: true } },
        _count: { select: { appointments: true, tasks: true } },
      },
    });
  }

  async updateUser(userId: string, input: UpdateAdminUserDto) {
    const current = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { whatsappIdentities: true, customerAccount: true },
    });
    if (!current) throw new NotFoundException("Usuário não encontrado.");
    if ((input.accountStatus || input.trialEndsAt) && !current.customerAccount) throw new BadRequestException("Este contato ainda não criou uma conta comercial.");
    if ((input.accountStatus ?? current.customerAccount?.status) === "TRIAL") {
      const endsAt = input.trialEndsAt ? new Date(input.trialEndsAt) : current.customerAccount?.trialEndsAt;
      if (input.accountStatus && (!endsAt || endsAt <= new Date())) throw new BadRequestException("Informe uma data futura para o fim do teste.");
    }
    if (!this.isValidTimezone(input.timezone)) throw new BadRequestException("Informe um fuso horário válido, como America/Sao_Paulo.");

    const phone = input.phone ? this.normalizeIdentifier(input.phone) : undefined;
    const whatsappId = input.whatsappId ? this.normalizeIdentifier(input.whatsappId) : undefined;
    const isTelegram = input.provider === "telegram";
    if ((input.provider && !whatsappId) || (whatsappId && !input.provider)) {
      throw new BadRequestException("Informe juntos o provedor e o identificador do canal.");
    }

    if (!isTelegram && (phone || whatsappId)) {
      const collision = await this.prisma.user.findFirst({
        where: {
          id: { not: userId },
          OR: [
            ...(phone ? [{ phone }] : []),
            ...(whatsappId ? [{ whatsappId }] : []),
          ],
        },
        select: { id: true },
      });
      if (collision) throw new ConflictException("Esse número já está vinculado a outro usuário.");
    }

    if (input.provider && whatsappId) {
      const identityCollision = await this.prisma.whatsAppIdentity.findUnique({
        where: { provider_externalId: { provider: input.provider, externalId: whatsappId } },
        select: { userId: true },
      });
      if (identityCollision && identityCollision.userId !== userId) {
        throw new ConflictException("Esse identificador já está vinculado a outro usuário.");
      }
    }

    await this.prisma.$transaction(async (tx) => {
      if (input.accountStatus || input.trialEndsAt) await tx.customerAccount.update({ where: { userId }, data: {
        ...(input.accountStatus ? { status: input.accountStatus } : {}),
        ...(input.trialEndsAt ? { trialEndsAt: new Date(input.trialEndsAt) } : {}),
      } });
      await tx.user.update({
        where: { id: userId },
        data: {
          ...(input.name !== undefined ? {
            name: input.name.trim() || null,
          } : {}),
          ...(!isTelegram && phone ? { phone } : {}),
          ...(!isTelegram && whatsappId ? { whatsappId } : {}),
          ...(input.timezone ? { timezone: input.timezone } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        },
      });

      if (phone && !input.provider) {
        await tx.whatsAppIdentity.updateMany({
          where: { userId, isPrimary: true },
          data: { phone },
        });
      }

      if (input.provider && whatsappId) {
        const providerIdentity = current.whatsappIdentities.find((identity) => identity.provider === input.provider);
        if (providerIdentity) {
          await tx.whatsAppIdentity.update({
            where: { id: providerIdentity.id },
            data: { externalId: whatsappId, phone: phone ?? providerIdentity.phone, isPrimary: true, verifiedAt: new Date() },
          });
        } else {
          await tx.whatsAppIdentity.create({
            data: { userId, provider: input.provider, externalId: whatsappId, phone: phone ?? (isTelegram ? whatsappId : current.phone), isPrimary: true },
          });
        }
      }
    });

    return this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        phone: true,
        whatsappId: true,
        timezone: true,
        isActive: true,
        firstContactAt: true,
        lastSeenAt: true,
        onboardingCompletedAt: true,
        createdAt: true,
        whatsappIdentities: {
          orderBy: [{ isPrimary: "desc" }, { verifiedAt: "desc" }],
          select: { id: true, provider: true, externalId: true, phone: true, isPrimary: true, verifiedAt: true },
        },
        customerAccount: { select: { email: true, status: true, trialEndsAt: true, createdAt: true } },
        _count: { select: { appointments: true, tasks: true } },
      },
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
      telegram: {
        configured: whatsapp.telegram.configured,
        webhookPath: "/webhooks/telegram",
        required: ["TELEGRAM_BOT_TOKEN", "TELEGRAM_WEBHOOK_SECRET", "TELEGRAM_WEBHOOK_URL"],
      },
    };
  }

  async operations() {
    const now = new Date();
    const last24Hours = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const staleReminderCutoff = new Date(now.getTime() - 5 * 60 * 1000);
    const [users, pendingReminders, failedReminders, actionsToday, staleReminders, aiFailures, deliveryFailures, ai, whatsapp] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.reminder.count({ where: { status: "PENDING" } }),
      this.prisma.reminder.count({ where: { status: "FAILED" } }),
      this.prisma.actionLog.count({ where: { createdAt: { gte: last24Hours } } }),
      this.prisma.reminder.count({ where: { status: "PENDING", scheduledAt: { lt: staleReminderCutoff } } }),
      this.prisma.actionLog.count({ where: { action: "ai_failed", createdAt: { gte: last24Hours } } }),
      this.prisma.actionLog.count({ where: { action: { in: ["message_send_failed", "reminder_delivery_failed"] }, createdAt: { gte: last24Hours } } }),
      this.aiConfiguration.status(),
      this.whatsappConfiguration.status(),
    ]);
    const activeProvider = whatsapp.provider === "meta" ? whatsapp.meta : whatsapp.evolution;
    const notifications: Array<{ id: string; severity: "info" | "warning" | "critical"; title: string; description: string; href?: string; actionLabel?: string }> = [];
    if (!ai.configured) notifications.push({ id: "ai-not-configured", severity: "critical", title: "IA da LIA não configurada", description: "Adicione uma chave válida para que as mensagens dos canais possam ser interpretadas.", href: "/admin/settings", actionLabel: "Configurar IA" });
    if (!activeProvider.configured) notifications.push({ id: "channel-not-configured", severity: "critical", title: "Canal do WhatsApp incompleto", description: `A configuração da ${whatsapp.provider === "meta" ? "Meta" : "Evolution"} ainda precisa ser concluída.`, href: "/admin/settings", actionLabel: "Revisar canal" });
    if (failedReminders) notifications.push({ id: "failed-reminders", severity: "critical", title: `${failedReminders} lembrete${failedReminders === 1 ? " com falha" : "s com falha"}`, description: "Há envios que não foram concluídos e podem ser reenfileirados com segurança.", href: "/admin/reminders", actionLabel: "Ver lembretes" });
    if (staleReminders) notifications.push({ id: "stale-reminders", severity: "warning", title: `${staleReminders} lembrete${staleReminders === 1 ? " aguardando há mais de 5 minutos" : "s aguardando há mais de 5 minutos"}`, description: "Verifique se o worker e o Redis estão ativos para retomar a fila.", href: "/admin/reminders", actionLabel: "Abrir fila" });
    if (aiFailures) notifications.push({ id: "ai-failures", severity: "warning", title: `${aiFailures} falha${aiFailures === 1 ? " recente" : "s recentes"} da IA`, description: "A LIA não conseguiu concluir algumas interpretações nas últimas 24 horas.", href: "/admin/actions", actionLabel: "Ver histórico" });
    if (deliveryFailures) notifications.push({ id: "delivery-failures", severity: "warning", title: `${deliveryFailures} falha${deliveryFailures === 1 ? " de envio" : "s de envio"}`, description: "Algumas respostas ou lembretes não chegaram ao canal do usuário nas últimas 24 horas.", href: "/admin/actions", actionLabel: "Ver histórico" });
    if (!notifications.length) notifications.push({ id: "all-clear", severity: "info", title: "Operação em ordem", description: "Nenhuma pendência crítica foi identificada na fila, nos envios ou na IA nas últimas 24 horas." });
    return {
      provider: whatsapp.provider,
      telegramConfigured: whatsapp.telegram.configured,
      users,
      pendingReminders,
      failedReminders,
      actionsToday,
      staleReminders,
      aiFailures,
      deliveryFailures,
      notifications,
      worker: "BullMQ · Redis · lembretes + resumo diário",
    };
  }

  retryReminder(reminderId: string) { return this.remindersService.retry(reminderId); }

  private normalizeIdentifier(value: string) {
    return value.replace(/\D/g, "");
  }

  private isValidTimezone(value?: string) {
    if (!value) return true;
    try {
      new Intl.DateTimeFormat("pt-BR", { timeZone: value }).format();
      return true;
    } catch {
      return false;
    }
  }
}
