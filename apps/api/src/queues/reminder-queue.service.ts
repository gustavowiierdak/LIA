import { Injectable } from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import type { Queue } from "bullmq";
import { REMINDERS_QUEUE } from "./queues.constants";

@Injectable()
export class ReminderQueueService {
  constructor(@InjectQueue(REMINDERS_QUEUE) private readonly queue: Queue) {}

  async schedule(reminderId: string, scheduledAt: Date) {
    const delay = Math.max(0, scheduledAt.getTime() - Date.now());
    await this.queue.add("deliver", { reminderId }, { jobId: `reminder-${reminderId}`, delay, removeOnComplete: 500, removeOnFail: 1_000 });
  }

  async cancel(reminderId: string) {
    const job = await this.queue.getJob(`reminder-${reminderId}`);
    await job?.remove();
  }

  async cancelAcknowledgement(reminderId: string) {
    const jobs = await Promise.all([
      this.queue.getJob(`reminder-ack-${reminderId}-a`),
      this.queue.getJob(`reminder-ack-${reminderId}-b`),
    ]);
    await Promise.all(jobs.map(async (job) => {
      if (!job || await job.isActive()) return;
      await job.remove();
    }));
  }
}
