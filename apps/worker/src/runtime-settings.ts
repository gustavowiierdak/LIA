import { createDecipheriv, scryptSync } from "crypto";
import type { PrismaClient } from "@assessor/database/generated";

export function decryptStoredSetting(value?: string) {
  if (!value) return undefined;
  const [version, encodedIv, encodedTag, encodedValue] = value.split(".");
  if (version !== "v1" || !encodedIv || !encodedTag || !encodedValue) throw new Error("A configuração armazenada está em um formato inválido.");
  const configuredKey = process.env.APP_ENCRYPTION_KEY;
  const key = configuredKey
    ? Buffer.from(configuredKey, "base64").length === 32 ? Buffer.from(configuredKey, "base64") : scryptSync(configuredKey, "lia-ai-settings-v1", 32)
    : scryptSync(process.env.JWT_SECRET ?? "lia-local-development-secret", "lia-ai-settings-v1", 32);
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(encodedIv, "base64url"));
  decipher.setAuthTag(Buffer.from(encodedTag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(encodedValue, "base64url")), decipher.final()]).toString("utf8");
}

export async function loadAiRuntimeConfiguration(prisma: PrismaClient) {
  const rows = await prisma.adminSetting.findMany({
    where: { key: { in: ["openai_api_key", "openai_model"] } },
    select: { key: true, value: true },
  });
  const settings = new Map(rows.map((row) => [row.key, row.value]));
  return {
    apiKey: decryptStoredSetting(settings.get("openai_api_key")) ?? process.env.OPENAI_API_KEY,
    model: settings.get("openai_model") ?? process.env.OPENAI_MODEL ?? "gpt-5-mini",
  };
}
