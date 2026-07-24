import { Module } from "@nestjs/common";
import { QueuesModule } from "../queues/queues.module";
import { RemindersService } from "./reminders.service";
@Module({ imports: [QueuesModule], providers: [RemindersService], exports: [RemindersService] })
export class RemindersModule {}
