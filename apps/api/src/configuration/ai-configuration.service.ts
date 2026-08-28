import { BadRequestException, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "crypto";
import OpenAI from "openai";
import { PrismaService } from "../prisma/prisma.service";

const settingKeys = {
  apiKey: "openai_api_key",
  model: "openai_model",
  transcriptionModel: "openai_transcription_model",
} as const;

type SettingKey = (typeof settingKeys)[keyof typeof settingKeys];

export type UpdateAiConfiguration = {
  apiKey?: string;
  model?: string;
  transcriptionModel?: string;
  resetApiKey?: boolean;
};

export type AiConnectionCheck = {
  status: "connected" | "disconnected";
  model: string;
  checkedAt: string;
  message: string;
};

@Injectable()
export class AiConfigurationService {
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  async status() {
    const settings = await this.getSettings();
    const hasStoredApiKey = Boolean(settings.get(settingKeys.apiKey));
    const hasEnvironmentApiKey = Boolean(this.config.get<string>("OPENAI_API_KEY"));
    return {
      configured: hasStoredApiKey || hasEnvironmentApiKey,
      credentialSource: hasStoredApiKey ? "admin_panel" as const : hasEnvironmentApiKey ? "environment" as const : "none" as const,
      model: settings.get(settingKeys.model) ?? this.config.get<string>("OPENAI_MODEL", "gpt-5-mini"),
      transcriptionModel: settings.get(settingKeys.transcriptionModel) ?? this.config.get<string>("OPENAI_TRANSCRIPTION_MODEL", "gpt-4o-mini-transcribe"),
    };
  }

  async runtimeConfiguration() {
    const settings = await this.getSettings();
    const encryptedApiKey = settings.get(settingKeys.apiKey);
    return {
      apiKey: encryptedApiKey ? this.decrypt(encryptedApiKey) : this.config.get<string>("OPENAI_API_KEY"),
      model: settings.get(settingKeys.model) ?? this.config.get<string>("OPENAI_MODEL", "gpt-5-mini"),
      transcriptionModel: settings.get(settingKeys.transcriptionModel) ?? this.config.get<string>("OPENAI_TRANSCRIPTION_MODEL", "gpt-4o-mini-transcribe"),
    };
  }

  async testConnection(): Promise<AiConnectionCheck> {
    const checkedAt = new Date().toISOString();
    let runtime: Awaited<ReturnType<AiConfigurationService["runtimeConfiguration"]>>;

    try {
      runtime = await this.runtimeConfiguration();
    } catch {
      return {
        status: "disconnected",
        model: this.config.get<string>("OPENAI_MODEL", "gpt-5-mini"),
        checkedAt,
        message: "Não foi possível abrir a chave salva. Verifique a configuração de segurança da LIA.",
      };
    }

    if (!runtime.apiKey) {
      return {
        status: "disconnected",
        model: runtime.model,
        checkedAt,
        message: "Nenhuma chave da OpenAI está configurada.",
      };
    }

    try {
      const client = new OpenAI({ apiKey: runtime.apiKey });
      // Consultar os metadados do modelo valida apenas a chave. Uma conta sem
      // créditos ainda consegue responder a essa consulta, embora falhe ao
      // processar mensagens. O teste precisa executar a mesma operação usada
      // pela LIA para representar a conexão real.
      await client.chat.completions.create({
        model: runtime.model,
        messages: [{ role: "user", content: "Responda somente OK." }],
        max_completion_tokens: 16,
      });
      return {
        status: "connected",
        model: runtime.model,
        checkedAt,
        message: "Chave, saldo e modelo respondendo corretamente.",
      };
    } catch (error) {
      return {
        status: "disconnected",
        model: runtime.model,
        checkedAt,
        message: this.connectionErrorMessage(error),
      };
    }
  }

  async update(input: UpdateAiConfiguration) {
    const apiKey = input.apiKey?.trim();
    const model = input.model?.trim();
    const transcriptionModel = input.transcriptionModel?.trim();
    if (!apiKey && !model && !transcriptionModel && !input.resetApiKey) {
      throw new BadRequestException("Informe ao menos uma configuração para atualizar.");
    }

    if (input.resetApiKey) await this.prisma.adminSetting.deleteMany({ where: { key: settingKeys.apiKey } });
    if (apiKey) await this.upsert(settingKeys.apiKey, this.encrypt(apiKey));
    if (model) await this.upsert(settingKeys.model, model);
    if (transcriptionModel) await this.upsert(settingKeys.transcriptionModel, transcriptionModel);
    return this.status();
  }

  private async getSettings() {
    const rows = await this.prisma.adminSetting.findMany({
      where: { key: { in: Object.values(settingKeys) } },
      select: { key: true, value: true },
    });
    return new Map(rows.map((row) => [row.key as SettingKey, row.value]));
  }

  private upsert(key: SettingKey, value: string) {
    return this.prisma.adminSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
  }

  private encrypt(value: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.encryptionKey(), iv);
    const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
    return `v1.${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${encrypted.toString("base64url")}`;
  }

  private decrypt(value: string) {
    const [version, encodedIv, encodedTag, encodedValue] = value.split(".");
    if (version !== "v1" || !encodedIv || !encodedTag || !encodedValue) {
      throw new Error("A chave da IA armazenada está em um formato inválido.");
    }
    try {
      const decipher = createDecipheriv("aes-256-gcm", this.encryptionKey(), Buffer.from(encodedIv, "base64url"));
      decipher.setAuthTag(Buffer.from(encodedTag, "base64url"));
      return Buffer.concat([decipher.update(Buffer.from(encodedValue, "base64url")), decipher.final()]).toString("utf8");
    } catch {
      throw new Error("Não foi possível abrir a chave da IA. Verifique APP_ENCRYPTION_KEY ou JWT_SECRET.");
    }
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

  private connectionErrorMessage(error: unknown) {
    const status = typeof error === "object" && error && "status" in error && typeof error.status === "number" ? error.status : undefined;
    const code = typeof error === "object" && error && "code" in error && typeof error.code === "string" ? error.code : undefined;
    const message = typeof error === "object" && error && "message" in error && typeof error.message === "string" ? error.message : "";
    if (status === 401 || status === 403) return "A OpenAI recusou a chave informada. Confira a chave da API.";
    if (status === 404) return "A chave está válida, mas o modelo configurado não está disponível para este projeto.";
    if (status === 429 && (code === "insufficient_quota" || /quota|billing/i.test(message))) {
      return "A chave foi reconhecida, mas a conta da OpenAI está sem cota ou saldo disponível.";
    }
    if (status === 429) return "A OpenAI limitou temporariamente as requisições. Aguarde um instante e teste novamente.";
    if (status && status >= 500) return "A OpenAI está indisponível no momento. Tente novamente em instantes.";
    return "Não foi possível alcançar a OpenAI. Verifique a internet, a chave e o modelo configurado.";
  }
}
