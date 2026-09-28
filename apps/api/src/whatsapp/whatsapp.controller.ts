import { Body, Controller, Get, Headers, HttpCode, Post, Query, Req, Res, UnauthorizedException } from "@nestjs/common";
import { createHmac, timingSafeEqual } from "crypto";
import type { Request, Response } from "express";
import { WhatsAppConfigurationService } from "../configuration/whatsapp-configuration.service";
import { WhatsAppService } from "./whatsapp.service";

@Controller("webhooks")
export class WhatsAppController {
  constructor(private readonly whatsapp: WhatsAppService, private readonly configuration: WhatsAppConfigurationService) {}

  @Get("meta")
  verifyMeta(@Query("hub.mode") mode: string, @Query("hub.verify_token") token: string, @Query("hub.challenge") challenge: string, @Res() response: Response) {
    if (mode === "subscribe" && token === process.env.META_VERIFY_TOKEN) return response.status(200).send(challenge);
    return response.sendStatus(403);
  }

  @Post("meta")
  @HttpCode(200)
  async receiveMeta(@Body() payload: any, @Headers("x-hub-signature-256") signature: string | undefined, @Req() request: Request & { rawBody?: Buffer }) {
    this.verifyMetaSignature(signature, request.rawBody);
    const change = payload.entry?.[0]?.changes?.[0]?.value;
    const incoming = change?.messages?.[0];
    if (!incoming) return { ignored: true };
    return this.whatsapp.processInbound({
      provider: "meta",
      externalId: incoming.id,
      waId: incoming.from,
      phone: incoming.from,
      type: incoming.type === "text" ? "text" : incoming.type === "audio" ? "audio" : "unknown",
      text: incoming.text?.body,
      mediaId: incoming.audio?.id,
      mimeType: incoming.audio?.mime_type,
      raw: payload,
    });
  }

  @Post("evolution")
  @HttpCode(200)
  async receiveEvolution(@Body() payload: any, @Headers("apikey") apiKey?: string) {
    const configuredApiKey = await this.configuration.webhookApiKey();
    if (configuredApiKey && apiKey !== configuredApiKey) throw new UnauthorizedException("Webhook Evolution não autorizado.");
    const message = payload.data?.message;
    const remoteJid = payload.data?.key?.remoteJid ?? "";
    if (remoteJid.endsWith("@g.us") || remoteJid.endsWith("@broadcast")) return { ignored: true, reason: "private_chats_only" };
    const phone = remoteJid.replace(/@.*$/, "");
    if (!message || !phone || payload.data?.key?.fromMe) return { ignored: true };
    const text = message.conversation ?? message.extendedTextMessage?.text;
    const audio = message.audioMessage;
    return this.whatsapp.processInbound({
      provider: "evolution",
      externalId: payload.data?.key?.id,
      waId: phone,
      phone,
      type: text ? "text" : message.audioMessage ? "audio" : "unknown",
      text,
      mediaId: audio?.id,
      mediaUrl: audio?.url,
      mediaBase64: audio?.base64,
      mimeType: audio?.mimetype,
      evolutionMessage: audio ? payload.data : undefined,
      raw: payload,
    });
  }

  @Post("telegram")
  @HttpCode(200)
  async receiveTelegram(@Body() payload: any, @Headers("x-telegram-bot-api-secret-token") secret?: string) {
    const configuredSecret = await this.configuration.telegramWebhookSecret();
    this.verifyTelegramSecret(secret, configuredSecret);
    const updateId = payload.update_id;
    if (updateId === undefined) return { ignored: true };
    const callback = payload.callback_query;
    if (callback) {
      if (callback.message?.chat?.type !== "private" || callback.from?.is_bot) return { ignored: true, reason: "private_chats_only" };
      return this.whatsapp.processTelegramCallback({
        updateId: String(updateId),
        callbackQueryId: String(callback.id ?? ""),
        userId: String(callback.from?.id ?? ""),
        chatId: String(callback.message?.chat?.id ?? ""),
        messageId: Number(callback.message?.message_id),
        messageText: String(callback.message?.text ?? ""),
        data: String(callback.data ?? ""),
        raw: payload,
      });
    }
    const message = payload.message;
    if (!message) return { ignored: true };
    if (message.chat?.type !== "private" || message.from?.is_bot) return { ignored: true, reason: "private_chats_only" };
    const activation = message.text?.match(/^\/start(?:@\w+)?\s+lia_([A-Z2-9]{12})$/i);
    const text = activation ? `VINCULAR ${activation[1]}` : message.text === "/start" ? "oi" : message.text ?? message.caption;
    const audio = message.voice ?? message.audio;
    const userId = String(message.from?.id ?? "");
    const chatId = String(message.chat?.id ?? "");
    if (!userId || !chatId) return { ignored: true };
    return this.whatsapp.processInbound({
      provider: "telegram",
      externalId: String(updateId),
      waId: userId,
      phone: chatId,
      type: text ? "text" : audio?.file_id ? "audio" : "unknown",
      text,
      mediaId: audio?.file_id,
      mimeType: audio?.mime_type ?? (message.voice ? "audio/ogg" : undefined),
      raw: payload,
    });
  }

  private verifyMetaSignature(signature?: string, rawBody?: Buffer) {
    const secret = process.env.META_APP_SECRET;
    if (!secret) return; // desenvolvimento local; produção deve sempre configurar META_APP_SECRET.
    if (!signature || !rawBody) throw new UnauthorizedException("Assinatura Meta ausente.");
    const expected = `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`;
    if (expected.length !== signature.length || !timingSafeEqual(Buffer.from(expected), Buffer.from(signature))) {
      throw new UnauthorizedException("Assinatura Meta inválida.");
    }
  }

  private verifyTelegramSecret(received?: string, configured?: string) {
    if (!received || !configured) throw new UnauthorizedException("Webhook Telegram não autorizado.");
    const receivedBuffer = Buffer.from(received);
    const configuredBuffer = Buffer.from(configured);
    if (receivedBuffer.length !== configuredBuffer.length || !timingSafeEqual(receivedBuffer, configuredBuffer)) {
      throw new UnauthorizedException("Webhook Telegram não autorizado.");
    }
  }
}
