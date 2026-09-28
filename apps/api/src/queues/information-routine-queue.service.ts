import { Injectable } from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import type { Queue } from "bullmq";
import { INFORMATION_ROUTINES_QUEUE } from "./queues.constants";

@Injectable()
export class InformationRoutineQueueService {
  constructor(@InjectQueue(INFORMATION_ROUTINES_QUEUE) private readonly queue: Queue) {}

  async schedule(routineId: string, scheduledAt: Date) {
    await this.queue.add(
      "deliver",
      { routineId, scheduledFor: scheduledAt.toISOString() },
      {
        jobId: this.jobId(routineId, scheduledAt),
        delay: Math.max(0, scheduledAt.getTime() - Date.now()),
        attempts: 3,
        backoff: { type: "exponential", delay: 30_000 },
        removeOnComplete: 500,
        removeOnFail: 1_000,
      },
    );
  }

  async cancel(routineId: string, scheduledAt: Date) {
    const job = await this.queue.getJob(this.jobId(routineId, scheduledAt));
    if (!job || await job.isActive()) return;
    await job.remove();
  }

  private jobId(routineId: string, scheduledAt: Date) {
    return `information-routine-${routineId}-${scheduledAt.getTime()}`;
  }
}
