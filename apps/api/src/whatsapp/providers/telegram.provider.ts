import { Injectable } from "@nestjs/common";
import { WhatsAppConfigurationService } from "../../configuration/whatsapp-configuration.service";
import type { WhatsAppProvider } from "../whatsapp.types";
import { reminderKeyboard } from "@assessor/contracts";

type TelegramResponse<T> = { ok: boolean; result?: T; description?: string };

@Injectable()
export class TelegramProvider implements WhatsAppProvider {
  readonly name = "telegram" as const;

  constructor(private readonly configuration: WhatsAppConfigurationService) {}

  async sendText(to: string, body: string) {
    const token = await this.botToken();
    const message = await this.request<{ message_id: number }>(token, "sendMessage", {
      chat_id: to,
      text: this.toHtml(body),
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
    });
    return { externalId: String(message.message_id) };
  }

  async answerCallbackQuery(callbackQueryId: string, text: string) {
    const token = await this.botToken();
    await this.request<boolean>(token, "answerCallbackQuery", {
      callback_query_id: callbackQueryId,
      text,
    });
  }

  async removeInlineKeyboard(chatId: string, messageId: number) {
    const token = await this.botToken();
    await this.request<{ message_id: number } | boolean>(token, "editMessageReplyMarkup", {
      chat_id: chatId,
      message_id: messageId,
      reply_markup: { inline_keyboard: [] },
    });
  }

  async markMessageAcknowledged(chatId: string, messageId: number, originalText: string, recurring = false) {
    const token = await this.botToken();
    const clean = originalText.replace(/\n\n⏳ Ainda não concluído\.[\s\S]*$/, "").trim();
    const body = `${clean}\n\n${recurring ? "✅ *Concluído neste horário. Sua rotina não foi alterada.*" : "✅ *Confirmado — avisos encerrados.*"}`;
    await this.request<{ message_id: number }>(token, "editMessageText", {
      chat_id: chatId,
      message_id: messageId,
      text: this.toHtml(body),
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      reply_markup: { inline_keyboard: [] },
    });
  }

  async markReminderResponse(chatId: string, messageId: number, originalText: string, reminderId: string, message: string, skip: boolean, recurring: boolean) {
    const token = await this.botToken();
    const clean = originalText.replace(/\n\n⏳ Ainda não concluído\.[\s\S]*$/, "").trim();
    const status = skip ? "⏭ Aviso pulado, sem marcar como concluído." : "⏳ Ainda não concluído.";
    const next = recurring ? "Sua rotina não foi alterada. Os demais avisos seguem a programação." : skip ? "Não vou mais repetir este aviso." : "Vou continuar avisando até você confirmar ou pular.";
    return this.request(token, "editMessageText", {
      chat_id: chatId, message_id: messageId, text: this.toHtml(`${clean}\n\n${status}\n${next}`), parse_mode: "HTML",
      reply_markup: skip ? { inline_keyboard: [] } : reminderKeyboard(reminderId, message),
    });
  }

  async downloadMedia(fileId: string) {
    const token = await this.botToken();
    const file = await this.request<{ file_path?: string }>(token, "getFile", { file_id: fileId });
    if (!file.file_path) throw new Error("O Telegram não retornou o caminho do áudio.");
    const response = await fetch(`https://api.telegram.org/file/bot${token}/${file.file_path}`);
    if (!response.ok) throw new Error(`Não foi possível baixar o áudio do Telegram (${response.status}).`);
    const responseMimeType = response.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
    return {
      data: Buffer.from(await response.arrayBuffer()),
      mimeType: responseMimeType?.startsWith("audio/") ? responseMimeType : this.mimeTypeFromPath(file.file_path),
    };
  }

  private mimeTypeFromPath(path: string) {
    const extension = path.split("?")[0].split(".").pop()?.toLowerCase();
    return ({ ogg: "audio/ogg", oga: "audio/ogg", mp3: "audio/mpeg", m4a: "audio/mp4", mp4: "audio/mp4", wav: "audio/wav", webm: "audio/webm", flac: "audio/flac" } as Record<string, string>)[extension ?? ""] ?? "audio/ogg";
  }

  private async botToken() {
    const runtime = await this.configuration.runtimeConfiguration();
    if (!runtime.telegram.botToken) throw new Error("Telegram não configurado.");
    return runtime.telegram.botToken;
  }

  private async request<T>(token: string, method: string, body: object): Promise<T> {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = await response.json() as TelegramResponse<T>;
    if (method.startsWith("editMessage") && payload.description?.includes("message is not modified")) return true as T;
    if (!response.ok || !payload.ok || payload.result === undefined) {
      throw new Error(payload.description ?? `Telegram respondeu com erro ${response.status}.`);
    }
    return payload.result;
  }

  private toHtml(value: string) {
    return value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\*([^*\n]+)\*/g, "<b>$1</b>")
      .replace(/_([^_\n]+)_/g, "<i>$1</i>");
  }
}
