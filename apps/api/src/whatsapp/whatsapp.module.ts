import { Module } from "@nestjs/common";
import { AiModule } from "../ai/ai.module";
import { ConfigurationModule } from "../configuration/configuration.module";
import { MemoryModule } from "../memory/memory.module";
import { RemindersModule } from "../reminders/reminders.module";
import { MetaWhatsAppProvider } from "./providers/meta.provider";
import { EvolutionWhatsAppProvider } from "./providers/evolution.provider";
import { TelegramProvider } from "./providers/telegram.provider";
import { WhatsAppController } from "./whatsapp.controller";
import { WhatsAppService } from "./whatsapp.service";
import { PortalModule } from "../portal/portal.module";

@Module({
  imports: [AiModule, ConfigurationModule, MemoryModule, RemindersModule, PortalModule],
  controllers: [WhatsAppController],
  providers: [
    MetaWhatsAppProvider,
    EvolutionWhatsAppProvider,
    TelegramProvider,
    WhatsAppService,
  ],
  exports: [WhatsAppService, MetaWhatsAppProvider, EvolutionWhatsAppProvider, TelegramProvider],
})
export class WhatsAppModule {}
