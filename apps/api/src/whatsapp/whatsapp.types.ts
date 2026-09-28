export type InboundWhatsAppMessage = {
  provider: "meta" | "evolution" | "telegram";
  externalId: string;
  waId: string;
  phone: string;
  type: "text" | "audio" | "unknown";
  text?: string;
  mediaId?: string;
  mediaUrl?: string;
  mediaBase64?: string;
  mimeType?: string;
  /** Estrutura original da mensagem Evolution, necessária para descriptografar mídia. */
  evolutionMessage?: Record<string, unknown>;
  raw: unknown;
};

export interface WhatsAppProvider {
  readonly name: "meta" | "evolution" | "telegram";
  sendText(to: string, body: string): Promise<{ externalId?: string }>;
  downloadMedia?(mediaId: string): Promise<{ data: Buffer; mimeType: string }>;
}

export const WHATSAPP_PROVIDER = Symbol("WHATSAPP_PROVIDER");
