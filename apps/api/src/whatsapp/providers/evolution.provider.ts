import { Injectable } from "@nestjs/common";
import axios from "axios";
import { WhatsAppConfigurationService } from "../../configuration/whatsapp-configuration.service";
import type { WhatsAppProvider } from "../whatsapp.types";

@Injectable()
export class EvolutionWhatsAppProvider implements WhatsAppProvider {
  readonly name = "evolution" as const;

  constructor(private readonly configuration: WhatsAppConfigurationService) {}

  async sendText(to: string, body: string) {
    const runtime = await this.configuration.runtimeConfiguration();
    const { apiUrl: baseUrl, apiKey, instance } = runtime.evolution;
    if (!baseUrl || !apiKey || !instance) throw new Error("Evolution API não configurada.");

    const { data } = await axios.post(
      `${baseUrl.replace(/\/$/, "")}/message/sendText/${instance}`,
      { number: to, text: body },
      { headers: { apikey: apiKey } },
    );
    return { externalId: data.key?.id as string | undefined };
  }

  /**
   * URLs de áudio recebidas pelo WhatsApp apontam para um arquivo .enc. A
   * Evolution possui a chave da mensagem e converte esse arquivo para bytes
   * utilizáveis antes de a LIA enviá-lo ao serviço de transcrição.
   */
  async downloadIncomingAudio(message: Record<string, unknown>, fallbackMimeType = "audio/ogg") {
    const runtime = await this.configuration.runtimeConfiguration();
    const { apiUrl: baseUrl, apiKey, instance } = runtime.evolution;
    if (!baseUrl || !apiKey || !instance) throw new Error("Evolution API não configurada.");

    const { data } = await axios.post<{ base64?: string; mimetype?: string }>(
      `${baseUrl.replace(/\/$/, "")}/chat/getBase64FromMediaMessage/${instance}`,
      { message, convertToMp4: false },
      { headers: { apikey: apiKey } },
    );

    if (!data.base64 || typeof data.base64 !== "string") {
      throw new Error("A Evolution não retornou o conteúdo decodificado do áudio.");
    }

    const encoded = data.base64.replace(/^data:[^;]+;base64,/, "");
    return { data: Buffer.from(encoded, "base64"), mimeType: data.mimetype ?? fallbackMimeType };
  }
}
