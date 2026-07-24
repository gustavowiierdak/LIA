import axios from "axios";
import { createDecipheriv, scryptSync } from "crypto";
import type { PrismaClient } from "@assessor/database/generated";

const settings = {
  provider: "whatsapp_provider",
  evolutionApiUrl: "evolution_api_url",
  evolutionApiKey: "evolution_api_key",
  evolutionInstance: "evolution_instance",
} as const;

export async function sendWhatsAppText(prisma: PrismaClient, to: string, body: string) {
  const runtime = await loadRuntimeConfiguration(prisma);
  if (runtime.provider === "evolution") return { externalId: await sendEvolution(to, body, runtime.evolution), provider: "evolution" as const };
  return { externalId: await sendMeta(to, body), provider: "meta" as const };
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

async function loadRuntimeConfiguration(prisma: PrismaClient) {
  const rows = await prisma.adminSetting.findMany({ where: { key: { in: Object.values(settings) } }, select: { key: true, value: true } });
  const saved = new Map(rows.map((row) => [row.key, row.value]));
  const provider = saved.get(settings.provider) === "evolution" ? "evolution" as const : process.env.WHATSAPP_PROVIDER === "evolution" ? "evolution" as const : "meta" as const;
  return {
    provider,
    evolution: {
      apiUrl: saved.get(settings.evolutionApiUrl) ?? process.env.EVOLUTION_API_URL,
      apiKey: decrypt(saved.get(settings.evolutionApiKey)) ?? process.env.EVOLUTION_API_KEY,
      instance: saved.get(settings.evolutionInstance) ?? process.env.EVOLUTION_INSTANCE,
    },
  };
}

function decrypt(value?: string) {
  if (!value) return undefined;
  const [version, encodedIv, encodedTag, encodedValue] = value.split(".");
  if (version !== "v1" || !encodedIv || !encodedTag || !encodedValue) throw new Error("A chave da Evolution armazenada está em um formato inválido.");
  const configuredKey = process.env.APP_ENCRYPTION_KEY;
  const key = configuredKey
    ? Buffer.from(configuredKey, "base64").length === 32 ? Buffer.from(configuredKey, "base64") : scryptSync(configuredKey, "lia-ai-settings-v1", 32)
    : scryptSync(process.env.JWT_SECRET ?? "lia-local-development-secret", "lia-ai-settings-v1", 32);
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(encodedIv, "base64url"));
  decipher.setAuthTag(Buffer.from(encodedTag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(encodedValue, "base64url")), decipher.final()]).toString("utf8");
}
