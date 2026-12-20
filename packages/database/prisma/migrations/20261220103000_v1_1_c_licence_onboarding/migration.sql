-- V1.1-C : machine a etats de licence et deduplication persistee de l onboarding post-MAJ
ALTER TABLE "bots" ADD COLUMN "licenceStatus" TEXT NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN "licenceValidUntil" TIMESTAMP(3),
ADD COLUMN "licenceGraceUntil" TIMESTAMP(3),
ADD COLUMN "licenceReason" TEXT,
ADD COLUMN "licenceRevokedAt" TIMESTAMP(3);

CREATE TABLE "onboarding_notices" (
  "botId" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "onboarding_notices_pkey" PRIMARY KEY ("botId", "guildId", "version")
);
