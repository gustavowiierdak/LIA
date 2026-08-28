import { Injectable } from "@nestjs/common";
import { Prisma } from "@assessor/database/generated";
import { AiOrchestratorService } from "../ai/ai-orchestrator.service";
import { WhatsAppConfigurationService } from "../configuration/whatsapp-configuration.service";
import { MemoryService } from "../memory/memory.service";
import { PrismaService } from "../prisma/prisma.service";
import { EvolutionWhatsAppProvider } from "./providers/evolution.provider";
import { MetaWhatsAppProvider } from "./providers/meta.provider";
import type { InboundWhatsAppMessage, WhatsAppProvider } from "./whatsapp.types";

@Injectable()
export class WhatsAppService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly meta: MetaWhatsAppProvider,
    private readonly evolution: EvolutionWhatsAppProvider,
    private readonly configuration: WhatsAppConfigurationService,
    private readonly ai: AiOrchestratorService,
    private readonly memory: MemoryService,
  ) {}

  async processInbound(message: InboundWhatsAppMessage) {
    const provider = this.providerFor(message.provider);
    const existing = await this.prisma.webhookEvent.findUnique({
      where: { provider_externalId: { provider: message.provider, externalId: message.externalId } },
    });
    if (existing) return { duplicate: true };

    const { user, isNew } = await this.prisma.$transaction(async (tx) => {
      await tx.webhookEvent.create({ data: { provider: message.provider, externalId: message.externalId, payload: message.raw as object } });
      return this.resolveUser(tx, message);
    });

    // O userId nasce neste ponto e nunca é aceito da IA.
    await this.prisma.actionLog.create({
      data: {
        userId: user.id,
        action: message.type === "audio" ? "audio_received" : "message_received",
        input: { provider: message.provider, text: message.text ?? null },
        status: "SUCCESS",
      },
    });

    let responseText: string | undefined;
    if (!user.isActive) {
      responseText = "Seu acesso à LIA está temporariamente pausado. Fale com o responsável pelo serviço para reativá-lo.";
    } else if (message.type === "text" && message.text?.trim()) {
      responseText = await this.respondToText(user, message.text.trim(), isNew);
    } else if (message.type === "audio") {
      try {
        const audio = await this.downloadAudio(message, provider);
        const transcript = audio ? await this.ai.transcribeAudio(audio.data, audio.mimeType) : undefined;
        if (transcript) {
          await this.prisma.actionLog.create({ data: { userId: user.id, action: "audio_transcribed", input: { provider: message.provider }, output: { text: transcript }, status: "SUCCESS" } });
          responseText = await this.respondToText(user, transcript, isNew);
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
        outboundExternalId = (await provider.sendText(user.phone, responseText)).externalId;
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
    if (message.mediaId && provider.downloadMedia) return provider.downloadMedia(message.mediaId);
    return undefined;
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

    const linkedUser = await tx.user.findFirst({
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
        whatsappId: externalId,
        phone,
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
  ) {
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
          data: { userId: user.id, action: "onboarding_completed", input: { source: "whatsapp" }, output: { name: preferredName }, status: "SUCCESS" },
        }),
      ]);
      const response = `Prazer, *${preferredName}*! 😊\n\nSeu número já está vinculado ao seu espaço pessoal. O que você precisa organizar?`;
      await this.memory.addAssistantMessage(user.id, response);
      return response;
    }

    if (isNew && this.isSimpleGreeting(text)) {
      await this.prisma.actionLog.create({
        data: { userId: user.id, action: "onboarding_started", input: { source: "whatsapp" }, status: "SUCCESS" },
      });
      return "👋 *Oi! Eu sou a LIA.*\n\nVou cuidar dos seus compromissos, tarefas e lembretes por aqui. Como você prefere que eu te chame?";
    }

    const response = await this.ai.handleText(user.id, text, user.timezone);
    if (!isNew) return response;
    await this.prisma.actionLog.create({
      data: { userId: user.id, action: "onboarding_started", input: { source: "whatsapp", requestPreserved: true }, status: "SUCCESS" },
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

  private providerFor(name: "meta" | "evolution") { return name === "evolution" ? this.evolution : this.meta; }
}
