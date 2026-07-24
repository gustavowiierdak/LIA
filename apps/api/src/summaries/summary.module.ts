import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { AiModule } from "../ai/ai.module";
import { ConfigurationModule } from "../configuration/configuration.module";
import { WhatsAppModule } from "../whatsapp/whatsapp.module";
import { DAILY_SUMMARY_QUEUE } from "./summary.constants";
import { SummaryProcessor } from "./summary.processor";
import { SummaryQueueService } from "./summary-queue.service";

@Module({
  imports: [BullModule.registerQueue({ name: DAILY_SUMMARY_QUEUE }), AiModule, ConfigurationModule, WhatsAppModule],
  providers: [SummaryQueueService, SummaryProcessor],
})
export class SummaryModule {}
