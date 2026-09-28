import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { INFORMATION_ROUTINES_QUEUE, REMINDERS_QUEUE } from "./queues.constants";
import { ReminderQueueService } from "./reminder-queue.service";
import { InformationRoutineQueueService } from "./information-routine-queue.service";

@Module({
  imports: [
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const url = new URL(config.get<string>("REDIS_URL") ?? "redis://localhost:6379");
        return { prefix: config.get<string>("BULLMQ_PREFIX", "bull"), connection: { host: url.hostname, port: Number(url.port || 6379), username: url.username || undefined, password: url.password || undefined } };
      },
    }),
    BullModule.registerQueue({ name: REMINDERS_QUEUE }, { name: INFORMATION_ROUTINES_QUEUE }),
  ],
  providers: [ReminderQueueService, InformationRoutineQueueService],
  exports: [ReminderQueueService, InformationRoutineQueueService],
})
export class QueuesModule {}
