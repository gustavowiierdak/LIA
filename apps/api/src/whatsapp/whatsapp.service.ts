import { Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@assessor/database/generated";
import { AiOrchestratorService } from "../ai/ai-orchestrator.service";
import { WhatsAppConfigurationService } from "../configuration/whatsapp-configuration.service";
import { MemoryService } from "../memory/memory.service";
import { PrismaService } from "../prisma/prisma.service";
import { RemindersService } from "../reminders/reminders.service";
import { EvolutionWhatsAppProvider } from "./providers/evolution.provider";
import { MetaWhatsAppProvider } from "./providers/meta.provider";
import { TelegramProvider } from "./providers/telegram.provider";
import type { InboundWhatsAppMessage, WhatsAppProvider } from "./whatsapp.types";
import { PortalAuthService } from "../portal/portal-auth.service";

@Injectable()
export class WhatsAppService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly meta: MetaWhatsAppProvider,
    private readonly evolution: EvolutionWhatsAppProvider,
    private readonly telegram: TelegramProvider,
    private readonly configuration: WhatsAppConfigurationService,
    private readonly ai: AiOrchestratorService,
    private readonly memory: MemoryService,
    private readonly reminders: RemindersService,
    private readonly portalAuth: PortalAuthService,
  ) {}

  async processInbound(message: InboundWhatsAppMessage) {
    const linkCode = message.type === "text" ? message.text?.trim().match(/^(?:vincular|ativar)\s+([A-Z0-9 -]{8,30})[.! ]*$/i)?.[1] : undefined;
    const provider = this.providerFor(message.provider);
    const existing = await this.prisma.webhookEvent.findUnique({
      where: { provider_externalId: { provider: message.provider, externalId: message.externalId } },
    });
    if (existing) return { duplicate: true };

    const resolved = await this.prisma.$transaction(async (tx) => {
      await tx.webhookEvent.create({ data: { provider: message.provider, externalId: message.externalId, payload: linkCode ? { type: "channel_link", redacted: true } : message.raw as object } });
      return this.resolveUser(tx, message);
    });
    let user = resolved.user;
    let isNew = resolved.isNew;
    let linkResponse: string | undefined;
    if (linkCode) {
      try {
        user = await this.portalAuth.linkChannel(user.id, message.provider, this.normalizeIdentifier(message.waId), this.normalizeIdentifier(message.phone), linkCode);
        isNew = false;
        linkResponse = `✅ *Conta vinculada!*\n\nOlá, *${user.name ?? "bem-vindo"}*. Este ${message.provider === "telegram" ? "Telegram" : "WhatsApp"} agora está conectado ao seu espaço pessoal da LIA. Sua memória, agenda e tarefas ficam separadas na sua conta.\n\nPode começar: o que você quer organizar?`;
      } catch (error) {
        linkResponse = error instanceof Error ? error.message : "Não consegui validar esse código.";
      }
    }

    // O userId nasce neste ponto e nunca é aceito da IA.
    await this.prisma.actionLog.create({
      data: {
        userId: user.id,
        action: message.type === "audio" ? "audio_received" : "message_received",
        input: { provider: message.provider, text: linkCode ? "VINCULAR [redacted]" : message.text ?? null },
        status: "SUCCESS",
      },
    });

    const assistantAccess = await this.portalAuth.assistantAccess(user.id);
    let responseText: string | undefined = linkResponse;
    if (!user.isActive) {
      responseText = "Seu acesso à LIA está temporariamente pausado. Fale com o responsável pelo serviço para reativá-lo.";
    } else if (linkResponse) {
      // A resposta do vínculo (inclusive erro) tem prioridade e nunca passa pela IA.
    } else if (!assistantAccess.allowed && assistantAccess.registered) {
      responseText = `⚠️ *Acesso pausado*\n\n${assistantAccess.reason ?? "Sua conta está temporariamente indisponível."}\n\nEntre no seu painel ou fale com o suporte da LIA para regularizar o acesso.`;
    } else if (!assistantAccess.allowed) {
      const webUrl = (process.env.PORTAL_PUBLIC_URL ?? process.env.WEB_URL ?? "http://localhost:3000").replace(/\/$/, "");
      responseText = `👋 *Oi! Eu sou a LIA.*\n\nCrie sua conta e ative sua assinatura:\n${webUrl}/app/register\n\nDepois, toque em *Abrir LIA no Telegram* no site e em *Iniciar* aqui para conectar sua conta.`;
    } else if (message.type === "text" && message.text?.trim()) {
      responseText = await this.respondToText(user, message.text.trim(), isNew, message.provider);
    } else if (message.type === "audio") {
      try {
        const audio = await this.downloadAudio(message, provider);
        const transcript = audio ? await this.ai.transcribeAudio(audio.data, audio.mimeType) : undefined;
        if (transcript) {
          await this.prisma.actionLog.create({ data: { userId: user.id, action: "audio_transcribed", input: { provider: message.provider }, output: { text: transcript }, status: "SUCCESS" } });
          responseText = await this.respondToText(user, transcript, isNew, message.provider);
        } else {
          responseText = "Recebi seu áudio, mas a transcrição ainda não está configurada. Adicione OPENAI_API_KEY para ativá-la.";
        }
      } catch (error) {
        await this.prisma.actionLog.create({ data: { userId: user.id, action: "audio_transcription_failed", input: { provider: message.provider, mediaId: message.mediaId ?? null }, output: { error: error instanceof Error ? error.message : "falha na transcrição" }, status: "FAILED" } });
        responseText = "Não consegui transcrever esse áudio agora. Tente enviar uma mensagem de texto ou reenvie o áudio.";
      }
    }

    let outboundExternalId: string | undefined;
    if (responseText) {
      try {
        outboundExternalId = (await provider.sendText(message.phone, responseText)).externalId;
      } catch (error) {
        await this.prisma.actionLog.create({
          data: { userId: user.id, action: "message_send_failed", input: { provider: message.provider }, output: { error: error instanceof Error ? error.message : "falha no envio" }, status: "FAILED" },
        });
      }
    }

    return { duplicate: false, userId: user.id, responseText, outboundExternalId };
  }

  async sendText(to: string, body: string) {
    const runtime = await this.configuration.runtimeConfiguration();
    return this.providerFor(runtime.provider).sendText(to, body);
  }

  async sendTextForUser(userId: string, fallbackAddress: string, body: string) {
    const identities = await this.prisma.whatsAppIdentity.findMany({
      where: { userId },
      orderBy: [{ verifiedAt: "desc" }, { createdAt: "desc" }],
      select: { provider: true, phone: true },
    });
    const identity = identities.find((item) => ["telegram", "evolution", "meta"].includes(item.provider));
    if (identity?.provider === "telegram") return { ...(await this.telegram.sendText(identity.phone, body)), provider: "telegram" as const };
    if (identity?.provider === "evolution") return { ...(await this.evolution.sendText(identity.phone, body)), provider: "evolution" as const };
    if (identity?.provider === "meta") return { ...(await this.meta.sendText(identity.phone, body)), provider: "meta" as const };
    const runtime = await this.configuration.runtimeConfiguration();
    const provider = this.providerFor(runtime.provider);
    return { ...(await provider.sendText(fallbackAddress, body)), provider: provider.name };
  }

  async processTelegramCallback(input: {
    updateId: string;
    callbackQueryId: string;
    userId: string;
    chatId: string;
    messageId: number;
    messageText: string;
    data: string;
    raw: unknown;
  }) {
    if (!input.callbackQueryId || !input.userId || !input.chatId || !Number.isFinite(input.messageId)) return { ignored: true };
    const match = input.data.match(/^reminder_(ack|wait|skip):([0-9a-f-]{36})$/i);
    if (!match) {
      await this.telegram.answerCallbackQuery(input.callbackQueryId, "Esta ação não está disponível.");
      return { ignored: true, reason: "unsupported_callback" };
    }

    const externalId = this.normalizeIdentifier(input.userId);
    const identity = await this.prisma.whatsAppIdentity.findUnique({
      where: { provider_externalId: { provider: "telegram", externalId } },
      include: { user: true },
    });
    if (!identity || identity.phone !== this.normalizeIdentifier(input.chatId)) {
      await this.telegram.answerCallbackQuery(input.callbackQueryId, "Não consegui validar este alerta.");
      return { ignored: true, reason: "identity_not_found" };
    }
    if (!(await this.portalAuth.canUseAssistant(identity.userId))) {
      await this.telegram.answerCallbackQuery(input.callbackQueryId, "Seu acesso está pausado. Fale com o suporte da LIA.");
      return { ignored: true, reason: "account_unavailable" };
    }

    const eventId = input.callbackQueryId || input.updateId;
    const existing = await this.prisma.webhookEvent.findUnique({
      where: { provider_externalId: { provider: "telegram_callback", externalId: eventId } },
    });
    if (existing) {
      await this.telegram.answerCallbackQuery(input.callbackQueryId, "Essa resposta já foi registrada.");
      return { duplicate: true };
    }

    try {
      if (match[1] !== "ack") {
        const skip = match[1] === "skip";
        const reminder = await this.reminders.respondNotDone(identity.userId, match[2], skip);
        await this.prisma.$transaction([
          this.prisma.webhookEvent.create({ data: { provider: "telegram_callback", externalId: eventId, payload: input.raw as object } }),
          this.prisma.actionLog.create({ data: { userId: identity.userId, action: skip ? "reminder_skipped" : "reminder_not_done", input: { reminderId: reminder.id, provider: "telegram" }, status: "SUCCESS" } }),
        ]);
        const results = await Promise.allSettled([
          this.telegram.answerCallbackQuery(input.callbackQueryId, skip ? "Aviso pulado. Não conta como concluído." : "Tudo bem! Ainda não marquei como concluído."),
          this.telegram.markReminderResponse(input.chatId, input.messageId, input.messageText || reminder.message, reminder.id, reminder.message, skip, Boolean(reminder.recurrenceRule)),
        ]);
        if (results.some((result) => result.status === "rejected")) {
          await this.prisma.actionLog.create({ data: { userId: identity.userId, action: "reminder_response_feedback_failed", input: { reminderId: reminder.id, response: match[1] }, status: "FAILED" } });
        }
        return { duplicate: false, responded: true, skipped: skip };
      }
      const reminder = await this.reminders.acknowledge(identity.userId, match[2]);
      await this.prisma.$transaction([
        this.prisma.webhookEvent.create({
          data: { provider: "telegram_callback", externalId: eventId, payload: input.raw as object },
        }),
        this.prisma.actionLog.create({
          data: {
            userId: identity.userId,
            action: "reminder_acknowledged",
            input: { provider: "telegram", reminderId: match[2] },
            output: { alreadyAcknowledged: reminder.alreadyAcknowledged },
            status: "SUCCESS",
          },
        }),
      ]);
      const confirmationMessage = [
        "✅ *Confirmado!*",
        "",
        reminder.recurrenceRule ? `Registrei *${reminder.message}* como concluído neste horário. Sua rotina continua normalmente.` : `Parei os avisos de *${reminder.message}*.`,
      ].filter(Boolean).join("\n");
      const externalResults = await Promise.allSettled([
        this.telegram.answerCallbackQuery(input.callbackQueryId, reminder.recurrenceRule ? "Registrado! Sua rotina continua no próximo horário." : "Pronto! Não vou mais repetir este aviso."),
        input.messageText
          ? this.telegram.markMessageAcknowledged(input.chatId, input.messageId, input.messageText, Boolean(reminder.recurrenceRule))
          : this.telegram.removeInlineKeyboard(input.chatId, input.messageId),
        reminder.alreadyAcknowledged ? Promise.resolve() : this.telegram.sendText(input.chatId, confirmationMessage),
      ]);
      const failedExternalActions = externalResults.filter((result) => result.status === "rejected");
      if (failedExternalActions.length) {
        await this.prisma.actionLog.create({
          data: {
            userId: identity.userId,
            action: "reminder_acknowledgement_feedback_failed",
            input: { provider: "telegram", reminderId: match[2], failures: failedExternalActions.length },
            output: {
              errors: failedExternalActions.map((result) => result.reason instanceof Error ? result.reason.message : String(result.reason)),
            },
            status: "FAILED",
          },
        });
      }
      return { duplicate: false, acknowledged: true };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        await this.telegram.answerCallbackQuery(input.callbackQueryId, "Essa resposta já foi registrada.");
        return { duplicate: true };
      }
      if (error instanceof NotFoundException) {
        await this.telegram.answerCallbackQuery(input.callbackQueryId, "Este alerta não está mais ativo.");
        return { ignored: true, reason: "reminder_not_found" };
      }
      throw error;
    }
  }

  private async downloadAudio(message: InboundWhatsAppMessage, provider: WhatsAppProvider) {
    if (message.mediaBase64) {
      const encoded = message.mediaBase64.replace(/^data:[^;]+;base64,/, "");
      return { data: Buffer.from(encoded, "base64"), mimeType: message.mimeType ?? "audio/ogg" };
    }
    if (message.provider === "evolution" && message.evolutionMessage) {
      return this.evolution.downloadIncomingAudio(message.evolutionMessage, message.mimeType);
    }
    if (message.mediaUrl) {
      const response = await fetch(message.mediaUrl);
      if (!response.ok) throw new Error(`Falha ao baixar áudio (${response.status}).`);
      return { data: Buffer.from(await response.arrayBuffer()), mimeType: message.mimeType ?? response.headers.get("content-type") ?? "audio/ogg" };
    }
    if (message.mediaId && provider.downloadMedia) {
      const downloaded = await provider.downloadMedia(message.mediaId);
      return {
        ...downloaded,
        mimeType: this.preferredAudioMimeType(message.mimeType, downloaded.mimeType),
      };
    }
    return undefined;
  }

  /** Cabeçalhos genéricos de download não devem substituir o MIME de áudio recebido no webhook. */
  private preferredAudioMimeType(inboundMimeType?: string, downloadedMimeType?: string) {
    const candidates = [inboundMimeType, downloadedMimeType];
    return candidates.find((value) => value?.toLowerCase().startsWith("audio/"))
      ?? "audio/ogg";
  }

  private async resolveUser(tx: Prisma.TransactionClient, message: InboundWhatsAppMessage) {
    const phone = this.normalizeIdentifier(message.phone);
    const externalId = this.normalizeIdentifier(message.waId);
    const identity = await tx.whatsAppIdentity.findUnique({
      where: { provider_externalId: { provider: message.provider, externalId } },
      include: { user: true },
    });

    if (identity) {
      await tx.whatsAppIdentity.update({
        where: { id: identity.id },
        data: { phone, verifiedAt: new Date() },
      });
      const user = await tx.user.update({
        where: { id: identity.userId },
        data: { lastSeenAt: new Date() },
      });
      return { user, isNew: false };
    }

    // IDs numéricos do Telegram podem coincidir com um telefone real. Somente
    // identidades do mesmo provedor podem reencontrar um usuário do Telegram.
    const linkedUser = message.provider === "telegram" ? null : await tx.user.findFirst({
      where: { OR: [{ phone }, { whatsappId: externalId }] },
    });
    if (linkedUser) {
      await tx.whatsAppIdentity.create({
        data: { userId: linkedUser.id, provider: message.provider, externalId, phone, isPrimary: true },
      });
      const user = await tx.user.update({
        where: { id: linkedUser.id },
        data: { lastSeenAt: new Date() },
      });
      return { user, isNew: false };
    }

    const user = await tx.user.create({
      data: {
        whatsappId: message.provider === "telegram" ? `telegram:${externalId}` : externalId,
        phone: message.provider === "telegram" ? `telegram:${phone}` : phone,
        whatsappIdentities: {
          create: { provider: message.provider, externalId, phone, isPrimary: true },
        },
      },
    });
    return { user, isNew: true };
  }

  private async respondToText(
    user: { id: string; name: string | null; timezone: string },
    text: string,
    isNew: boolean,
    provider: InboundWhatsAppMessage["provider"],
  ) {
    if (/^(?:já|ja)\s+(?:fui|fiz|resolvi)[.! ]*$/i.test(text.trim())) {
      try {
        const reminder = await this.reminders.acknowledgeLatest(user.id);
        await this.prisma.actionLog.create({
          data: { userId: user.id, action: "reminder_acknowledged", input: { provider, reminderId: reminder.id, method: "text" }, status: "SUCCESS" },
        });
        return "✅ *Pronto!* Não vou mais repetir esse aviso.";
      } catch (error) {
        if (error instanceof NotFoundException) return "Não encontrei nenhum alerta aguardando sua confirmação.";
        throw error;
      }
    }

    const preferredName = user.name ? undefined : this.extractPreferredName(text);
    if (preferredName) {
      await Promise.all([
        this.prisma.user.update({
          where: { id: user.id },
          data: { name: preferredName, onboardingCompletedAt: new Date() },
        }),
        this.memory.addUserMessage(user.id, text),
        this.memory.rememberFacts(user.id, { name: preferredName }),
        this.prisma.actionLog.create({
          data: { userId: user.id, action: "onboarding_completed", input: { source: provider }, output: { name: preferredName }, status: "SUCCESS" },
        }),
      ]);
      const response = `Prazer, *${preferredName}*! 😊\n\nSeu acesso já está vinculado ao seu espaço pessoal. O que você precisa organizar?`;
      await this.memory.addAssistantMessage(user.id, response);
      return response;
    }

    if (isNew && this.isSimpleGreeting(text)) {
      await this.prisma.actionLog.create({
        data: { userId: user.id, action: "onboarding_started", input: { source: provider }, status: "SUCCESS" },
      });
      return "👋 *Oi! Eu sou a LIA.*\n\nVou cuidar dos seus compromissos, tarefas e lembretes por aqui. Como você prefere que eu te chame?";
    }

    const response = await this.ai.handleText(user.id, text, user.timezone);
    if (!isNew) return response;
    await this.prisma.actionLog.create({
      data: { userId: user.id, action: "onboarding_started", input: { source: provider, requestPreserved: true }, status: "SUCCESS" },
    });
    return `${response}\n\nPara deixar tudo mais pessoal: como você prefere que eu te chame?`;
  }

  private extractPreferredName(text: string) {
    const explicit = text.match(/(?:me chamo|meu nome [ée]|me chame de|pode me chamar de)\s+([^.!?,\n]{2,60})/i)?.[1]?.trim();
    if (explicit) return this.formatName(explicit);

    const candidate = text.trim();
    if (!/^[A-Za-zÀ-ÖØ-öø-ÿ' -]{2,50}$/.test(candidate)) return undefined;
    const words = candidate.toLocaleLowerCase("pt-BR").split(/\s+/);
    const reserved = new Set([
      "oi", "olá", "ola", "sim", "não", "nao", "ok", "pode", "confirmo", "isso",
      "hoje", "amanhã", "amanha", "agora", "depois", "cancelar", "agendar", "lembrar",
      "lembrete", "tarefa", "reunião", "reuniao", "outro", "horário", "horario",
    ]);
    if (words.length > 4 || words.some((word) => reserved.has(word))) return undefined;
    return this.formatName(candidate);
  }

  private formatName(value: string) {
    return value
      .replace(/\s+/g, " ")
      .trim()
      .split(" ")
      .map((part) => part ? `${part[0].toLocaleUpperCase("pt-BR")}${part.slice(1).toLocaleLowerCase("pt-BR")}` : part)
      .join(" ");
  }

  private isSimpleGreeting(text: string) {
    return /^(oi|olá|ola|bom dia|boa tarde|boa noite|e aí|e ai|hello|hey)[!,. ]*$/i.test(text.trim());
  }

  private normalizeIdentifier(value: string) {
    return value.replace(/\D/g, "") || value.trim();
  }

  private providerFor(name: "meta" | "evolution" | "telegram") {
    if (name === "telegram") return this.telegram;
    return name === "evolution" ? this.evolution : this.meta;
  }
}
