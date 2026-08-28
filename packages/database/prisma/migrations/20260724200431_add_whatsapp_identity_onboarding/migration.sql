-- AlterTable
ALTER TABLE "User" ADD COLUMN     "firstContactAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "onboardingCompletedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "WhatsAppIdentity" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT true,
    "verifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppIdentity_pkey" PRIMARY KEY ("id")
);

-- Preserve the identity of users created before channel-aware linking existed.
INSERT INTO "WhatsAppIdentity" (
    "id", "userId", "provider", "externalId", "phone", "isPrimary", "verifiedAt", "createdAt", "updatedAt"
)
SELECT
    'legacy-' || "id", "id", 'legacy', "whatsappId", "phone", true, "createdAt", "createdAt", CURRENT_TIMESTAMP
FROM "User";

UPDATE "User"
SET "onboardingCompletedAt" = "createdAt"
WHERE "name" IS NOT NULL;

-- CreateIndex
CREATE INDEX "WhatsAppIdentity_phone_idx" ON "WhatsAppIdentity"("phone");

-- CreateIndex
CREATE INDEX "WhatsAppIdentity_userId_isPrimary_idx" ON "WhatsAppIdentity"("userId", "isPrimary");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppIdentity_provider_externalId_key" ON "WhatsAppIdentity"("provider", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppIdentity_userId_provider_key" ON "WhatsAppIdentity"("userId", "provider");

-- CreateIndex
CREATE INDEX "User_isActive_lastSeenAt_idx" ON "User"("isActive", "lastSeenAt");

-- AddForeignKey
ALTER TABLE "WhatsAppIdentity" ADD CONSTRAINT "WhatsAppIdentity_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
