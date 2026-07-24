import { Injectable } from "@nestjs/common";
import { AiOrchestratorService } from "../ai/ai-orchestrator.service";
import { WhatsAppConfigurationService } from "../configuration/whatsapp-configuration.service";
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
  ) {}

  async processInbound(message: InboundWhatsAppMessage) {
    const provider = this.providerFor(message.provider);
    const existing = await this.prisma.webhookEvent.findUnique({
      where: { provider_externalId: { provider: message.provider, externalId: message.externalId } },
    });
    if (existing) return { duplicate: true };

    const user = await this.prisma.$transaction(async (tx) => {
      await tx.webhookEvent.create({ data: { provider: message.provider, externalId: message.externalId, payload: message.raw as object } });
      return tx.user.upsert({
        where: { whatsappId: message.waId },
        update: { phone: message.phone },
        create: { whatsappId: message.waId, phone: message.phone },
      });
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
    if (message.type === "text" && message.text?.trim()) {
      responseText = await this.ai.handleText(user.id, message.text.trim(), user.timezone);
    } else if (message.type === "audio") {
      try {
        const audio = await this.downloadAudio(message, provider);
        const transcript = audio ? await this.ai.transcribeAudio(audio.data, audio.mimeType) : undefined;
        if (transcript) {
          await this.prisma.actionLog.create({ data: { userId: user.id, action: "audio_transcribed", input: { provider: message.provider }, output: { text: transcript }, status: "SUCCESS" } });
          responseText = await this.ai.handleText(user.id, transcript, user.timezone);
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

  private providerFor(name: "meta" | "evolution") { return name === "evolution" ? this.evolution : this.meta; }
}
