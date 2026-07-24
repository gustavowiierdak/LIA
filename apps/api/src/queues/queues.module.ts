import { BullModule } from "@nestjs/bullmq";
import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { REMINDERS_QUEUE } from "./queues.constants";
import { ReminderQueueService } from "./reminder-queue.service";

@Module({
  imports: [
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const url = new URL(config.get<string>("REDIS_URL") ?? "redis://localhost:6379");
        return { connection: { host: url.hostname, port: Number(url.port || 6379), username: url.username || undefined, password: url.password || undefined } };
      },
    }),
    BullModule.registerQueue({ name: REMINDERS_QUEUE }),
  ],
  providers: [ReminderQueueService],
  exports: [ReminderQueueService],
})
export class QueuesModule {}
