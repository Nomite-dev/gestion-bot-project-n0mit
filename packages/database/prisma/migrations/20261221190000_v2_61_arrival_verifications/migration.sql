-- V2-61 : socle persistant de vérification à l'arrivée (bouton / rôle temporaire).
CREATE TABLE "arrival_verifications" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'button',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "channelId" TEXT,
    "messageId" TEXT,
    "tempRoleId" TEXT,
    "verifiedRoleId" TEXT,
    "kickOnTimeout" BOOLEAN NOT NULL DEFAULT false,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "arrival_verifications_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "arrival_verifications_botId_guildId_userId_key" ON "arrival_verifications"("botId", "guildId", "userId");
CREATE INDEX "arrival_verifications_botId_status_expiresAt_idx" ON "arrival_verifications"("botId", "status", "expiresAt");
CREATE INDEX "arrival_verifications_guildId_userId_idx" ON "arrival_verifications"("guildId", "userId");
