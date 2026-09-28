import { IsBoolean, IsIn, IsOptional, IsString, IsUrl, Matches, MaxLength, MinLength } from "class-validator";

export class UpdateWhatsAppSettingsDto {
  @IsOptional()
  @IsIn(["meta", "evolution"])
  provider?: "meta" | "evolution";

  @IsOptional()
  @IsUrl({ require_tld: false }, { message: "Informe uma URL válida para a Evolution." })
  @MaxLength(500)
  evolutionApiUrl?: string;

  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(500)
  evolutionApiKey?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  evolutionInstance?: string;

  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(500)
  evolutionWebhookApiKey?: string;

  @IsOptional()
  @IsBoolean()
  resetEvolutionApiKey?: boolean;

  @IsOptional()
  @IsBoolean()
  resetEvolutionWebhookApiKey?: boolean;

  @IsOptional()
  @IsString()
  @MinLength(20)
  @MaxLength(500)
  telegramBotToken?: string;

  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(256)
  @Matches(/^[A-Za-z0-9_-]+$/, { message: "O segredo do Telegram aceita apenas letras, números, _ e -." })
  telegramWebhookSecret?: string;

  @IsOptional()
  @IsUrl({ protocols: ["https"], require_protocol: true }, { message: "Informe uma URL HTTPS válida para o webhook do Telegram." })
  @MaxLength(500)
  telegramWebhookUrl?: string;

  @IsOptional()
  @IsBoolean()
  resetTelegramBotToken?: boolean;

  @IsOptional()
  @IsBoolean()
  resetTelegramWebhookSecret?: boolean;
}
