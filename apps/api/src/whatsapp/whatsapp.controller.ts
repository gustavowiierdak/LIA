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

  private verifyMetaSignature(signature?: string, rawBody?: Buffer) {
    const secret = process.env.META_APP_SECRET;
    if (!secret) return; // desenvolvimento local; produção deve sempre configurar META_APP_SECRET.
    if (!signature || !rawBody) throw new UnauthorizedException("Assinatura Meta ausente.");
    const expected = `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`;
    if (expected.length !== signature.length || !timingSafeEqual(Buffer.from(expected), Buffer.from(signature))) {
      throw new UnauthorizedException("Assinatura Meta inválida.");
    }
  }
}
