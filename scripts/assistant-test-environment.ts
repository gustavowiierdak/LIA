import { PrismaClient } from "@assessor/database/generated";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import IORedis from "ioredis";

/** Disposable schema + Redis namespace: tests never enqueue real customer messages. */
export async function isolatedAssistantEnvironment() {
  const schema = `lia_test_${randomBytes(8).toString("hex")}`;
  const source = new PrismaClient();
  const settings = await source.adminSetting.findMany({ where: { OR: [{ key: { startsWith: "openai_" } }, { key: { startsWith: "assistant_" } }] }, select: { key: true, value: true } });
  const url = new URL(process.env.DATABASE_URL!);
  url.searchParams.set("schema", schema);
  process.env.DATABASE_URL = url.toString();
  process.env.BULLMQ_PREFIX = schema;
  process.env.TELEGRAM_BOT_TOKEN = "test-only-token";
  execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "db", "push", "--skip-generate", "--schema", "packages/database/prisma/schema.prisma"], { env: process.env, stdio: "pipe" });
  const testDb = new PrismaClient();
  await testDb.adminSetting.createMany({ data: settings.filter((s) => s.key !== "assistant_daily_briefing_enabled") });
  await testDb.adminSetting.create({ data: { key: "assistant_daily_briefing_enabled", value: "false" } });
  await testDb.$disconnect();
  return async () => {
    // Only the exact, randomly generated test namespace is removed.
    const redis = new IORedis(process.env.REDIS_URL ?? "redis://localhost:6379");
    const keys = await redis.keys(`${schema}:*`);
    if (keys.length) await redis.del(...keys);
    await redis.quit();
    await source.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
    await source.$disconnect();
  };
}
