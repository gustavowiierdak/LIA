import { HttpException, HttpStatus, Injectable, OnModuleDestroy } from "@nestjs/common";
import IORedis from "ioredis";
import { createHash } from "crypto";

@Injectable()
export class PortalAuthRateLimitService implements OnModuleDestroy {
  private readonly redis = new IORedis(process.env.REDIS_URL ?? "redis://localhost:6379", { maxRetriesPerRequest: 1 });
  private key(scope: string, value: string) { return `${process.env.BULLMQ_PREFIX ?? "bull"}:portal-auth:${scope}:${createHash("sha256").update(value.toLowerCase()).digest("hex")}`; }

  async consume(scope: "login" | "register" | "link" | "global", key: string) {
    const windowMs = scope === "register" || scope === "global" ? 60 * 60_000 : 15 * 60_000;
    const limit = scope === "global" ? 100 : scope === "register" ? 5 : 8;
    const count = Number(await this.redis.eval("local n = redis.call('INCR', KEYS[1]); if n == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end; return n", 1, this.key(scope, key), windowMs));
    if (count > limit) {
      throw new HttpException(
        "Muitas tentativas. Aguarde alguns minutos antes de tentar novamente.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  async reset(scope: "login" | "register", key: string) {
    await this.redis.del(this.key(scope, key));
  }
  async onModuleDestroy() { await this.redis.quit(); }
}
