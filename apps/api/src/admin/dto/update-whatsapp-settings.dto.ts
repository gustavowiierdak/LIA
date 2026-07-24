import { IsBoolean, IsIn, IsOptional, IsString, IsUrl, MaxLength, MinLength } from "class-validator";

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
}
