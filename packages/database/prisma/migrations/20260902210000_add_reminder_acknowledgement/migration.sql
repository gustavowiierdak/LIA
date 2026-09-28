ALTER TABLE "Reminder"
ADD COLUMN "requiresAcknowledgement" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "acknowledgementIntervalMinutes" INTEGER,
ADD COLUMN "acknowledgedAt" TIMESTAMP(3);

CREATE INDEX "Reminder_requiresAcknowledgement_acknowledgedAt_status_idx"
ON "Reminder"("requiresAcknowledgement", "acknowledgedAt", "status");
