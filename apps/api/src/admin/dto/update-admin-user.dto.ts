import { IsBoolean, IsIn, IsISO8601, IsOptional, IsString, Matches, MaxLength } from "class-validator";

export class UpdateAdminUserDto {
  @IsOptional()
  @IsIn(["PENDING_PAYMENT", "TRIAL", "ACTIVE", "PAST_DUE", "SUSPENDED", "CANCELLED"])
  accountStatus?: "PENDING_PAYMENT" | "TRIAL" | "ACTIVE" | "PAST_DUE" | "SUSPENDED" | "CANCELLED";

  @IsOptional()
  @IsISO8601()
  trialEndsAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\+?[0-9 ()-]{8,24}$/, { message: "Informe um telefone válido com DDD e código do país." })
  phone?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[0-9]{8,24}$/, { message: "O identificador do WhatsApp deve conter somente números." })
  whatsappId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  timezone?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsIn(["meta", "evolution", "telegram"])
  provider?: "meta" | "evolution" | "telegram";
}
