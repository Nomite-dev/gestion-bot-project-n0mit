-- Licence, prefixe et reglages par bot et par serveur
ALTER TABLE "bots" ADD COLUMN "licenceKey" TEXT,
ADD COLUMN "plan" TEXT NOT NULL DEFAULT 'free',
ADD COLUMN "prefix" TEXT NOT NULL DEFAULT '!';

CREATE UNIQUE INDEX "bots_licenceKey_key" ON "bots"("licenceKey");

CREATE TABLE "guild_configs" (
    "botId" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "prefix" TEXT NOT NULL DEFAULT '!',
    "locale" TEXT NOT NULL DEFAULT 'fr',
    "onboarded" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "guild_configs_pkey" PRIMARY KEY ("botId","guildId")
);