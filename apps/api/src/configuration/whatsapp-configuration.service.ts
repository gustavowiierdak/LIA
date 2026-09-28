import { BadRequestException, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createDecipheriv, createCipheriv, randomBytes, scryptSync } from "crypto";
import { PrismaService } from "../prisma/prisma.service";

const settingKeys = {
  provider: "whatsapp_provider",
  evolutionApiUrl: "evolution_api_url",
  evolutionApiKey: "evolution_api_key",
  evolutionInstance: "evolution_instance",
  evolutionWebhookApiKey: "evolution_webhook_api_key",
  telegramBotToken: "telegram_bot_token",
  telegramWebhookSecret: "telegram_webhook_secret",
  telegramWebhookUrl: "telegram_webhook_url",
} as const;

type SettingKey = (typeof settingKeys)[keyof typeof settingKeys];
type ProviderName = "meta" | "evolution";

export type UpdateWhatsAppConfiguration = {
  provider?: ProviderName;
  evolutionApiUrl?: string;
  evolutionApiKey?: string;
  evolutionInstance?: string;
  evolutionWebhookApiKey?: string;
  resetEvolutionApiKey?: boolean;
  resetEvolutionWebhookApiKey?: boolean;
  telegramBotToken?: string;
  telegramWebhookSecret?: string;
  telegramWebhookUrl?: string;
  resetTelegramBotToken?: boolean;
  resetTelegramWebhookSecret?: boolean;
};

@Injectable()
export class WhatsAppConfigurationService {
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  async status() {
    const runtime = await this.runtimeConfiguration();
    return {
      provider: runtime.provider,
      meta: { configured: Boolean(this.config.get<string>("META_ACCESS_TOKEN") && this.config.get<string>("META_PHONE_NUMBER_ID")) },
      evolution: {
        configured: Boolean(runtime.evolution.apiUrl && runtime.evolution.apiKey && runtime.evolution.instance),
        apiUrl: runtime.evolution.apiUrl ?? "",
        instance: runtime.evolution.instance ?? "",
        hasApiKey: Boolean(runtime.evolution.apiKey),
        hasWebhookApiKey: Boolean(runtime.evolution.webhookApiKey),
      },
      telegram: {
        configured: Boolean(runtime.telegram.botToken && runtime.telegram.webhookSecret && runtime.telegram.webhookUrl),
        webhookUrl: runtime.telegram.webhookUrl ?? "",
        hasBotToken: Boolean(runtime.telegram.botToken),
        hasWebhookSecret: Boolean(runtime.telegram.webhookSecret),
      },
    };
  }

  async runtimeConfiguration() {
    const settings = await this.getSettings();
    const provider = settings.get(settingKeys.provider) === "evolution" ? "evolution" as const : this.config.get<string>("WHATSAPP_PROVIDER", "meta") === "evolution" ? "evolution" as const : "meta" as const;
    return {
      provider,
      evolution: {
        apiUrl: settings.get(settingKeys.evolutionApiUrl) ?? this.config.get<string>("EVOLUTION_API_URL"),
        apiKey: this.secret(settings.get(settingKeys.evolutionApiKey)) ?? this.config.get<string>("EVOLUTION_API_KEY"),
        instance: settings.get(settingKeys.evolutionInstance) ?? this.config.get<string>("EVOLUTION_INSTANCE"),
        webhookApiKey: this.secret(settings.get(settingKeys.evolutionWebhookApiKey)) ?? this.config.get<string>("EVOLUTION_WEBHOOK_API_KEY") ?? this.config.get<string>("EVOLUTION_API_KEY"),
      },
      telegram: {
        botToken: this.secret(settings.get(settingKeys.telegramBotToken)) ?? this.config.get<string>("TELEGRAM_BOT_TOKEN"),
        webhookSecret: this.secret(settings.get(settingKeys.telegramWebhookSecret)) ?? this.config.get<string>("TELEGRAM_WEBHOOK_SECRET"),
        webhookUrl: settings.get(settingKeys.telegramWebhookUrl) ?? this.config.get<string>("TELEGRAM_WEBHOOK_URL"),
      },
    };
  }

  async update(input: UpdateWhatsAppConfiguration) {
    const apiUrl = input.evolutionApiUrl?.trim();
    const apiKey = input.evolutionApiKey?.trim();
    const instance = input.evolutionInstance?.trim();
    const webhookApiKey = input.evolutionWebhookApiKey?.trim();
    const telegramBotToken = input.telegramBotToken?.trim();
    const telegramWebhookSecret = input.telegramWebhookSecret?.trim();
    const telegramWebhookUrl = input.telegramWebhookUrl?.trim();
    if (!input.provider && !apiUrl && !apiKey && !instance && !webhookApiKey && !telegramBotToken && !telegramWebhookSecret && !telegramWebhookUrl && !input.resetEvolutionApiKey && !input.resetEvolutionWebhookApiKey && !input.resetTelegramBotToken && !input.resetTelegramWebhookSecret) {
      throw new BadRequestException("Informe ao menos uma configuração para atualizar.");
    }
    if (telegramWebhookUrl) {
      const pathname = new URL(telegramWebhookUrl).pathname.replace(/\/$/, "");
      if (pathname !== "/webhooks/telegram") {
        throw new BadRequestException("A URL pública do Telegram deve terminar com /webhooks/telegram.");
      }
    }
    if (input.provider) await this.upsert(settingKeys.provider, input.provider);
    if (apiUrl) await this.upsert(settingKeys.evolutionApiUrl, apiUrl.replace(/\/$/, ""));
    if (instance) await this.upsert(settingKeys.evolutionInstance, instance);
    if (apiKey) await this.upsert(settingKeys.evolutionApiKey, this.encrypt(apiKey));
    if (webhookApiKey) await this.upsert(settingKeys.evolutionWebhookApiKey, this.encrypt(webhookApiKey));
    if (input.resetEvolutionApiKey) await this.prisma.adminSetting.deleteMany({ where: { key: settingKeys.evolutionApiKey } });
    if (input.resetEvolutionWebhookApiKey) await this.prisma.adminSetting.deleteMany({ where: { key: settingKeys.evolutionWebhookApiKey } });
    if (telegramBotToken) await this.upsert(settingKeys.telegramBotToken, this.encrypt(telegramBotToken));
    if (telegramWebhookSecret) await this.upsert(settingKeys.telegramWebhookSecret, this.encrypt(telegramWebhookSecret));
    if (telegramWebhookUrl) await this.upsert(settingKeys.telegramWebhookUrl, telegramWebhookUrl.replace(/\/$/, ""));
    if (input.resetTelegramBotToken) await this.prisma.adminSetting.deleteMany({ where: { key: settingKeys.telegramBotToken } });
    if (input.resetTelegramWebhookSecret) await this.prisma.adminSetting.deleteMany({ where: { key: settingKeys.telegramWebhookSecret } });
    return this.status();
  }

  async testEvolution() {
    const runtime = await this.runtimeConfiguration();
    const { apiUrl, apiKey, instance } = runtime.evolution;
    if (!apiUrl || !apiKey || !instance) return { status: "disconnected" as const, message: "Informe a URL, a chave e o nome da instância da Evolution antes de testar." };
    try {
      const response = await fetch(`${apiUrl}/instance/connectionState/${encodeURIComponent(instance)}`, { headers: { apikey: apiKey } });
      if (response.ok) return { status: "connected" as const, message: "Evolution acessível. A instância respondeu ao teste de conexão." };
      if (response.status === 401 || response.status === 403) return { status: "disconnected" as const, message: "A Evolution recusou a chave informada." };
      if (response.status === 404) return { status: "disconnected" as const, message: "A instância não foi encontrada. Confira a URL e o nome da instância." };
      return { status: "disconnected" as const, message: `A Evolution respondeu com erro ${response.status}.` };
    } catch {
      return { status: "disconnected" as const, message: "Não foi possível alcançar a Evolution. Confira a URL e a conectividade." };
    }
  }

  async webhookApiKey() { return (await this.runtimeConfiguration()).evolution.webhookApiKey; }

  async telegramWebhookSecret() { return (await this.runtimeConfiguration()).telegram.webhookSecret; }

  async telegramUsername() {
    const runtime = await this.runtimeConfiguration();
    if (!runtime.telegram.botToken) throw new Error("Telegram ainda não configurado.");
    const bot = await this.telegramRequest<{ username?: string }>(runtime.telegram.botToken, "getMe");
    if (!bot.username || !/^[a-zA-Z0-9_]+$/.test(bot.username)) throw new Error("Bot do Telegram indisponível.");
    return bot.username;
  }

  async testTelegram() {
    const runtime = await this.runtimeConfiguration();
    if (!runtime.telegram.botToken) return { status: "disconnected" as const, message: "Informe o token do bot do Telegram antes de testar." };
    try {
      const [identity, webhook] = await Promise.all([
        this.telegramRequest<{ id: number; first_name: string; username?: string }>(runtime.telegram.botToken, "getMe"),
        this.telegramRequest<{ url: string; pending_update_count: number; last_error_message?: string }>(runtime.telegram.botToken, "getWebhookInfo"),
      ]);
      const webhookReady = Boolean(webhook.url);
      return {
        status: "connected" as const,
        message: webhookReady
          ? `Bot @${identity.username ?? identity.first_name} conectado e webhook ativo.`
          : `Bot @${identity.username ?? identity.first_name} conectado. Falta ativar o webhook.`,
        bot: { id: String(identity.id), name: identity.first_name, username: identity.username ?? null },
        webhook: { active: webhookReady, url: webhook.url, pendingUpdates: webhook.pending_update_count, lastError: webhook.last_error_message ?? null },
      };
    } catch (error) {
      return { status: "disconnected" as const, message: this.telegramErrorMessage(error) };
    }
  }

  async registerTelegramWebhook() {
    const runtime = await this.runtimeConfiguration();
    const { botToken, webhookSecret, webhookUrl } = runtime.telegram;
    if (!botToken || !webhookSecret || !webhookUrl) {
      throw new BadRequestException("Salve o token, o segredo e a URL pública do webhook antes de ativar o Telegram.");
    }
    const result = await this.telegramRequest<boolean>(botToken, "setWebhook", {
      url: webhookUrl,
      secret_token: webhookSecret,
      allowed_updates: ["message", "callback_query"],
      drop_pending_updates: false,
    });
    if (!result) throw new BadRequestException("O Telegram não confirmou a ativação do webhook.");
    return this.testTelegram();
  }

  private async telegramRequest<T>(botToken: string, method: string, body?: object): Promise<T> {
    const response = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const payload = await response.json() as { ok?: boolean; result?: T; description?: string };
    if (!response.ok || !payload.ok || payload.result === undefined) {
      const error = new Error(payload.description ?? `Telegram respondeu com erro ${response.status}.`) as Error & { status?: number };
      error.status = response.status;
      throw error;
    }
    return payload.result;
  }

  private telegramErrorMessage(error: unknown) {
    const status = typeof error === "object" && error && "status" in error && typeof error.status === "number" ? error.status : undefined;
    if (status === 401 || status === 404) return "O Telegram recusou o token do bot. Gere ou copie novamente pelo BotFather.";
    if (status === 429) return "O Telegram limitou temporariamente as requisições. Aguarde e teste novamente.";
    return "Não foi possível alcançar o Telegram. Confira o token e a conexão com a internet.";
  }

  private async getSettings() {
    const rows = await this.prisma.adminSetting.findMany({ where: { key: { in: Object.values(settingKeys) } }, select: { key: true, value: true } });
    return new Map(rows.map((row) => [row.key as SettingKey, row.value]));
  }

  private upsert(key: SettingKey, value: string) {
    return this.prisma.adminSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
  }

  private secret(value?: string) { return value ? this.decrypt(value) : undefined; }

  private encrypt(value: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.encryptionKey(), iv);
    const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
    return `v1.${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${encrypted.toString("base64url")}`;
  }

  private decrypt(value: string) {
    const [version, encodedIv, encodedTag, encodedValue] = value.split(".");
    if (version !== "v1" || !encodedIv || !encodedTag || !encodedValue) throw new Error("A chave da Evolution armazenada está em um formato inválido.");
    const decipher = createDecipheriv("aes-256-gcm", this.encryptionKey(), Buffer.from(encodedIv, "base64url"));
    decipher.setAuthTag(Buffer.from(encodedTag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(encodedValue, "base64url")), decipher.final()]).toString("utf8");
  }

  private encryptionKey() {
    const configuredKey = this.config.get<string>("APP_ENCRYPTION_KEY");
    if (configuredKey) {
      const decoded = Buffer.from(configuredKey, "base64");
      if (decoded.length === 32) return decoded;
      return scryptSync(configuredKey, "lia-ai-settings-v1", 32);
    }
    return scryptSync(this.config.get<string>("JWT_SECRET", "lia-local-development-secret"), "lia-ai-settings-v1", 32);
  }
}
