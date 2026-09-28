import axios from "axios";
import type { PrismaClient } from "@assessor/database/generated";
import { reminderKeyboard } from "@assessor/contracts";
import { decryptStoredSetting } from "./runtime-settings";

type ReminderOptions = { acknowledgementReminderId?: string; acknowledgementButtonText?: string; reminderMessage?: string; recurring?: boolean };

const settings = {
  provider: "whatsapp_provider",
  evolutionApiUrl: "evolution_api_url",
  evolutionApiKey: "evolution_api_key",
  evolutionInstance: "evolution_instance",
  telegramBotToken: "telegram_bot_token",
} as const;

export async function sendChannelText(
  prisma: PrismaClient,
  userId: string,
  fallbackAddress: string,
  body: string,
  options?: ReminderOptions,
) {
  const runtime = await loadRuntimeConfiguration(prisma);
  const identities = await prisma.whatsAppIdentity.findMany({
    where: { userId },
    orderBy: [{ verifiedAt: "desc" }, { createdAt: "desc" }],
    select: { provider: true, phone: true },
  });
  const identity = identities.find((item) => ["telegram", "evolution", "meta"].includes(item.provider));
  if (identity?.provider === "telegram") return { externalId: await sendTelegram(identity.phone, body, runtime.telegram.botToken, options), provider: "telegram" as const };
  const acknowledgementReply = options?.acknowledgementButtonText?.toLocaleLowerCase("pt-BR").includes("fui") ? "já fui" : "já fiz";
  const whatsappBody = options?.acknowledgementReminderId && !options.recurring ? `${body}\n\nResponda *${acknowledgementReply}* para parar os avisos.` : body;
  if (identity?.provider === "evolution") return { externalId: await sendEvolution(identity.phone, whatsappBody, runtime.evolution), provider: "evolution" as const };
  if (identity?.provider === "meta") return { externalId: await sendMeta(identity.phone, whatsappBody), provider: "meta" as const };
  if (runtime.provider === "evolution") return { externalId: await sendEvolution(fallbackAddress, whatsappBody, runtime.evolution), provider: "evolution" as const };
  return { externalId: await sendMeta(fallbackAddress, whatsappBody), provider: "meta" as const };
}

async function sendMeta(to: string, body: string) {
  const phoneNumberId = process.env.META_PHONE_NUMBER_ID;
  const accessToken = process.env.META_ACCESS_TOKEN;
  if (!phoneNumberId || !accessToken) throw new Error("Meta WhatsApp não configurado.");
  const { data } = await axios.post(`https://graph.facebook.com/v22.0/${phoneNumberId}/messages`, { messaging_product: "whatsapp", to, type: "text", text: { body } }, { headers: { Authorization: `Bearer ${accessToken}` } });
  return data.messages?.[0]?.id as string | undefined;
}

async function sendEvolution(to: string, body: string, config: { apiUrl?: string; apiKey?: string; instance?: string }) {
  const { apiUrl: baseUrl, apiKey, instance } = config;
  if (!baseUrl || !apiKey || !instance) throw new Error("Evolution API não configurada.");
  const { data } = await axios.post(`${baseUrl.replace(/\/$/, "")}/message/sendText/${instance}`, { number: to, text: body }, { headers: { apikey: apiKey } });
  return data.key?.id as string | undefined;
}

async function sendTelegram(to: string, body: string, token?: string, options?: ReminderOptions) {
  if (!token) throw new Error("Telegram não configurado.");
  const { data } = await axios.post<{ ok: boolean; result?: { message_id: number }; description?: string }>(
    `https://api.telegram.org/bot${token}/sendMessage`,
    {
      chat_id: to,
      text: toTelegramHtml(body),
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      ...(options?.acknowledgementReminderId ? {
        reply_markup: reminderKeyboard(options.acknowledgementReminderId, options.reminderMessage ?? body),
      } : {}),
    },
  );
  if (!data.ok || !data.result) throw new Error(data.description ?? "O Telegram não confirmou o envio.");
  return String(data.result.message_id);
}

function toTelegramHtml(value: string) {
  const urls: string[] = [];
  const withPlaceholders = value.replace(/https?:\/\/[^\s<>]+/g, (url) => {
    const clean = url.replace(/[.,;!?]+$/, "");
    const punctuation = url.slice(clean.length);
    const index = urls.push(clean) - 1;
    return `LIAURLPLACEHOLDER${index}END${punctuation}`;
  });
  return withPlaceholders
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\*([^*\n]+)\*/g, "<b>$1</b>")
    .replace(/_([^_\n]+)_/g, "<i>$1</i>")
    .replace(/LIAURLPLACEHOLDER(\d+)END/g, (_match, rawIndex: string) => {
      const url = urls[Number(rawIndex)];
      const escaped = url.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
      return `<a href="${escaped}">${escaped}</a>`;
    });
}

async function loadRuntimeConfiguration(prisma: PrismaClient) {
  const rows = await prisma.adminSetting.findMany({ where: { key: { in: Object.values(settings) } }, select: { key: true, value: true } });
  const saved = new Map(rows.map((row) => [row.key, row.value]));
  const provider = saved.get(settings.provider) === "evolution" ? "evolution" as const : process.env.WHATSAPP_PROVIDER === "evolution" ? "evolution" as const : "meta" as const;
  return {
    provider,
    evolution: {
      apiUrl: saved.get(settings.evolutionApiUrl) ?? process.env.EVOLUTION_API_URL,
      apiKey: decryptStoredSetting(saved.get(settings.evolutionApiKey)) ?? process.env.EVOLUTION_API_KEY,
      instance: saved.get(settings.evolutionInstance) ?? process.env.EVOLUTION_INSTANCE,
    },
    telegram: {
      botToken: decryptStoredSetting(saved.get(settings.telegramBotToken)) ?? process.env.TELEGRAM_BOT_TOKEN,
    },
  };
}
