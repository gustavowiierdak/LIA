import { IsBoolean, IsIn, IsOptional, IsString, Matches, MaxLength } from "class-validator";

export class UpdateAdminUserDto {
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
  @IsIn(["meta", "evolution"])
  provider?: "meta" | "evolution";
}
