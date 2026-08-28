import { Module } from "@nestjs/common";
import { AiModule } from "../ai/ai.module";
import { ConfigurationModule } from "../configuration/configuration.module";
import { MemoryModule } from "../memory/memory.module";
import { MetaWhatsAppProvider } from "./providers/meta.provider";
import { EvolutionWhatsAppProvider } from "./providers/evolution.provider";
import { WhatsAppController } from "./whatsapp.controller";
import { WhatsAppService } from "./whatsapp.service";

@Module({
  imports: [AiModule, ConfigurationModule, MemoryModule],
  controllers: [WhatsAppController],
  providers: [
    MetaWhatsAppProvider,
    EvolutionWhatsAppProvider,
    WhatsAppService,
  ],
  exports: [WhatsAppService, MetaWhatsAppProvider, EvolutionWhatsAppProvider],
})
export class WhatsAppModule {}
