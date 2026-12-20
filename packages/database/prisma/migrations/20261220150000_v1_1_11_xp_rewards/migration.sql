CREATE TABLE "xp_grants" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "dayKey" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "xp_grants_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "level_rewards" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "level" INTEGER NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "level_rewards_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "xp_grants_idempotencyKey_key" ON "xp_grants"("idempotencyKey");
CREATE INDEX "xp_grants_botId_guildId_userId_dayKey_idx" ON "xp_grants"("botId", "guildId", "userId", "dayKey");
CREATE INDEX "xp_grants_createdAt_idx" ON "xp_grants"("createdAt");
CREATE UNIQUE INDEX "level_rewards_idempotencyKey_key" ON "level_rewards"("idempotencyKey");
CREATE INDEX "level_rewards_botId_guildId_userId_idx" ON "level_rewards"("botId", "guildId", "userId");
