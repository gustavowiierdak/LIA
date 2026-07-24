import { Injectable } from "@nestjs/common";
import axios from "axios";
import type { WhatsAppProvider } from "../whatsapp.types";

@Injectable()
export class MetaWhatsAppProvider implements WhatsAppProvider {
  readonly name = "meta" as const;

  async sendText(to: string, body: string) {
    const phoneNumberId = process.env.META_PHONE_NUMBER_ID;
    const accessToken = process.env.META_ACCESS_TOKEN;
    if (!phoneNumberId || !accessToken) throw new Error("Meta WhatsApp não configurado.");

    const { data } = await axios.post(
      `https://graph.facebook.com/v22.0/${phoneNumberId}/messages`,
      { messaging_product: "whatsapp", to, type: "text", text: { body } },
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    return { externalId: data.messages?.[0]?.id as string | undefined };
  }

  async downloadMedia(mediaId: string) {
    const accessToken = process.env.META_ACCESS_TOKEN;
    if (!accessToken) throw new Error("Meta WhatsApp não configurado.");
    const media = await axios.get<{ url: string; mime_type?: string }>(`https://graph.facebook.com/v22.0/${mediaId}`, { headers: { Authorization: `Bearer ${accessToken}` } });
    const content = await axios.get<ArrayBuffer>(media.data.url, { responseType: "arraybuffer", headers: { Authorization: `Bearer ${accessToken}` } });
    return { data: Buffer.from(content.data), mimeType: media.data.mime_type ?? "audio/ogg" };
  }
}
