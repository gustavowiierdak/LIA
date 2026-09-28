CREATE TYPE "InformationRoutineType" AS ENUM ('NEWS', 'EXCHANGE_RATE', 'MORNING_BRIEFING');
CREATE TYPE "InformationRoutineStatus" AS ENUM ('ACTIVE', 'PAUSED', 'CANCELLED');
CREATE TYPE "InformationRoutineRunStatus" AS ENUM ('PROCESSING', 'SENT', 'FAILED', 'SKIPPED');

CREATE TABLE "InformationRoutine" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" "InformationRoutineType" NOT NULL,
    "title" TEXT NOT NULL,
    "prompt" TEXT,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "recurrenceRule" TEXT NOT NULL,
    "status" "InformationRoutineStatus" NOT NULL DEFAULT 'ACTIVE',
    "lastRunAt" TIMESTAMP(3),
    "lastSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "InformationRoutine_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "InformationRoutineRun" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "routineId" TEXT NOT NULL,
    "scheduledFor" TIMESTAMP(3) NOT NULL,
    "status" "InformationRoutineRunStatus" NOT NULL DEFAULT 'PROCESSING',
    "content" TEXT,
    "sources" JSONB,
    "error" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "InformationRoutineRun_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "InformationRoutine_userId_status_scheduledAt_idx" ON "InformationRoutine"("userId", "status", "scheduledAt");
CREATE INDEX "InformationRoutine_status_scheduledAt_idx" ON "InformationRoutine"("status", "scheduledAt");
CREATE UNIQUE INDEX "InformationRoutineRun_routineId_scheduledFor_key" ON "InformationRoutineRun"("routineId", "scheduledFor");
CREATE INDEX "InformationRoutineRun_userId_createdAt_idx" ON "InformationRoutineRun"("userId", "createdAt");
CREATE INDEX "InformationRoutineRun_status_createdAt_idx" ON "InformationRoutineRun"("status", "createdAt");

ALTER TABLE "InformationRoutine" ADD CONSTRAINT "InformationRoutine_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InformationRoutineRun" ADD CONSTRAINT "InformationRoutineRun_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InformationRoutineRun" ADD CONSTRAINT "InformationRoutineRun_routineId_fkey" FOREIGN KEY ("routineId") REFERENCES "InformationRoutine"("id") ON DELETE CASCADE ON UPDATE CASCADE;
