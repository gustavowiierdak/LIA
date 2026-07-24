import { Type } from "class-transformer";
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";
import type { AssistantProactivity } from "../../configuration/assistant-profile-configuration.service";

export class UpdateAssistantProfileDto {
  @IsOptional() @IsString() @MaxLength(40)
  displayName?: string;

  @IsOptional() @IsString() @MaxLength(1500)
  styleInstructions?: string;

  @IsOptional() @IsIn(["DISCREET", "BALANCED", "PROACTIVE"])
  proactivity?: AssistantProactivity;

  @IsOptional() @IsBoolean()
  dailyBriefingEnabled?: boolean;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(23)
  dailyBriefingHour?: number;
}
