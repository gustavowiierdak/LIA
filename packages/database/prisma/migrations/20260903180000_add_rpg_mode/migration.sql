ALTER TABLE "Appointment"
ADD COLUMN "completedAt" TIMESTAMP(3);

CREATE TABLE "RpgProfile" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "totalXp" INTEGER NOT NULL DEFAULT 0,
  "level" INTEGER NOT NULL DEFAULT 1,
  "currentStreak" INTEGER NOT NULL DEFAULT 0,
  "longestStreak" INTEGER NOT NULL DEFAULT 0,
  "lastActivityDate" TEXT,
  "activatedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RpgProfile_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "XpTransaction" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "amount" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "sourceType" TEXT NOT NULL,
  "sourceId" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "XpTransaction_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DailyRpgProgress" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "plannedTasks" INTEGER NOT NULL DEFAULT 0,
  "completedTasks" INTEGER NOT NULL DEFAULT 0,
  "plannedAppointments" INTEGER NOT NULL DEFAULT 0,
  "completedAppointments" INTEGER NOT NULL DEFAULT 0,
  "agendaViewed" BOOLEAN NOT NULL DEFAULT false,
  "dayOrganized" BOOLEAN NOT NULL DEFAULT false,
  "perfectDayAwarded" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DailyRpgProgress_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RpgAchievement" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "metadata" JSONB,
  "unlockedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RpgAchievement_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RpgProfile_userId_key" ON "RpgProfile"("userId");
CREATE INDEX "RpgProfile_enabled_level_idx" ON "RpgProfile"("enabled", "level");
CREATE UNIQUE INDEX "XpTransaction_idempotencyKey_key" ON "XpTransaction"("idempotencyKey");
CREATE INDEX "XpTransaction_userId_createdAt_idx" ON "XpTransaction"("userId", "createdAt");
CREATE INDEX "XpTransaction_userId_sourceType_sourceId_idx" ON "XpTransaction"("userId", "sourceType", "sourceId");
CREATE UNIQUE INDEX "DailyRpgProgress_userId_date_key" ON "DailyRpgProgress"("userId", "date");
CREATE INDEX "DailyRpgProgress_userId_date_idx" ON "DailyRpgProgress"("userId", "date");
CREATE UNIQUE INDEX "RpgAchievement_userId_code_key" ON "RpgAchievement"("userId", "code");
CREATE INDEX "RpgAchievement_userId_unlockedAt_idx" ON "RpgAchievement"("userId", "unlockedAt");

ALTER TABLE "RpgProfile" ADD CONSTRAINT "RpgProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "XpTransaction" ADD CONSTRAINT "XpTransaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DailyRpgProgress" ADD CONSTRAINT "DailyRpgProgress_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RpgAchievement" ADD CONSTRAINT "RpgAchievement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
