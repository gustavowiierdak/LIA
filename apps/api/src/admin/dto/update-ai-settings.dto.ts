import { IsBoolean, IsOptional, IsString, MaxLength, MinLength } from "class-validator";

export class UpdateAiSettingsDto {
  @IsOptional()
  @IsString()
  @MinLength(20)
  @MaxLength(500)
  apiKey?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  model?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  transcriptionModel?: string;

  @IsOptional()
  @IsBoolean()
  resetApiKey?: boolean;
}
