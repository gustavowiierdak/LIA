BEGIN;
ALTER TYPE "CustomerAccountStatus" ADD VALUE IF NOT EXISTS 'PENDING_PAYMENT';
COMMIT;
BEGIN;
ALTER TABLE "CustomerAccount" ADD COLUMN "paymentRequired" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "accessUntil" TIMESTAMP(3), ADD COLUMN "billingUpdatedAt" TIMESTAMP(3);
-- Preserve existing customers explicitly; all new accounts require payment.
ALTER TABLE "CustomerAccount" ALTER COLUMN "paymentRequired" SET DEFAULT true;
ALTER TABLE "CustomerAccount" ALTER COLUMN "status" SET DEFAULT 'PENDING_PAYMENT';
ALTER TABLE "CustomerAccount" ADD COLUMN "stripeCustomerId" TEXT, ADD COLUMN "stripeSubscriptionId" TEXT, ADD COLUMN "stripeCheckoutId" TEXT;
CREATE UNIQUE INDEX "CustomerAccount_stripeCustomerId_key" ON "CustomerAccount"("stripeCustomerId");
CREATE UNIQUE INDEX "CustomerAccount_stripeSubscriptionId_key" ON "CustomerAccount"("stripeSubscriptionId");
CREATE TABLE "BillingEvent" (
 "id" TEXT NOT NULL PRIMARY KEY, "userId" TEXT NOT NULL, "provider" TEXT NOT NULL,
 "externalId" TEXT NOT NULL, "kind" TEXT NOT NULL, "occurredAt" TIMESTAMP(3) NOT NULL,
 "applied" BOOLEAN NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "BillingEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "BillingEvent_provider_externalId_key" ON "BillingEvent"("provider", "externalId");
CREATE INDEX "BillingEvent_userId_createdAt_idx" ON "BillingEvent"("userId", "createdAt");
COMMIT;
