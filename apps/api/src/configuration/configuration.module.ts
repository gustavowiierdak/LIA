import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { AiConfigurationService } from "./ai-configuration.service";
import { AssistantProfileConfigurationService } from "./assistant-profile-configuration.service";
import { WhatsAppConfigurationService } from "./whatsapp-configuration.service";

@Module({ imports: [PrismaModule], providers: [AiConfigurationService, AssistantProfileConfigurationService, WhatsAppConfigurationService], exports: [AiConfigurationService, AssistantProfileConfigurationService, WhatsAppConfigurationService] })
export class ConfigurationModule {}
