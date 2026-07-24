import { Injectable, OnModuleInit } from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import type { Queue } from "bullmq";
import { DAILY_SUMMARY_QUEUE } from "./summary.constants";

@Injectable()
export class SummaryQueueService implements OnModuleInit {
  constructor(@InjectQueue(DAILY_SUMMARY_QUEUE) private readonly queue: Queue) {}

  async onModuleInit() {
    // Remove schedulers antigos do MVP antes de consolidar um único scheduler estável.
    const existing = await this.queue.getRepeatableJobs();
    await Promise.all(existing.map((job) => this.queue.removeRepeatableByKey(job.key)));
    // Rodar a cada cinco minutos evita depender do minuto em que a API foi iniciada.
    await this.queue.upsertJobScheduler("daily-summary-scheduler", { every: 5 * 60 * 1_000 }, {
      name: "dispatch",
      data: {},
      opts: { removeOnComplete: 24, removeOnFail: 100 },
    });
  }
}
