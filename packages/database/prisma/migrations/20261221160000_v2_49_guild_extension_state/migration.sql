-- V2-49 : état d'installation et d'activation des extensions par serveur (bot + guilde).
CREATE TABLE "guild_extension_states" (
    "botId" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "extensionId" TEXT NOT NULL,
    "installed" BOOLEAN NOT NULL DEFAULT false,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guild_extension_states_pkey" PRIMARY KEY ("botId","guildId","extensionId")
);

CREATE INDEX "guild_extension_states_botId_guildId_idx" ON "guild_extension_states"("botId", "guildId");
