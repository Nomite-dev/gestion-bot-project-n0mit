ALTER TABLE "Giveaway" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'scheduled', ADD COLUMN "startsAt" TIMESTAMP(3), ADD COLUMN "endedAt" TIMESTAMP(3), ADD COLUMN "cancelledAt" TIMESTAMP(3), ADD COLUMN "lastError" TEXT, ADD COLUMN "idempotencyKey" TEXT, ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE "Giveaway" SET "status" = CASE WHEN "ended" = true THEN 'ended' ELSE 'active' END, "startsAt" = "createdAt", "endedAt" = CASE WHEN "ended" = true THEN "createdAt" ELSE NULL END;

CREATE UNIQUE INDEX "Giveaway_idempotencyKey_key" ON "Giveaway"("idempotencyKey");
CREATE INDEX "Giveaway_botId_status_endsAt_idx" ON "Giveaway"("botId", "status", "endsAt");

CREATE TABLE "polls" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "options" JSONB NOT NULL,
    "authorId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "polls_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "polls_botId_status_endsAt_idx" ON "polls"("botId", "status", "endsAt");
