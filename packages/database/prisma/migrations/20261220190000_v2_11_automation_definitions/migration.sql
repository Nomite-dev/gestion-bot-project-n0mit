-- V2-11 : définitions d'automatisations persistées (chargement des actives)
CREATE TABLE "automation_definitions" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "trigger" JSONB NOT NULL,
    "conditions" JSONB NOT NULL DEFAULT '[]',
    "actions" JSONB NOT NULL DEFAULT '[]',
    "cooldownMs" INTEGER NOT NULL DEFAULT 0,
    "maxRunsPerWindow" INTEGER NOT NULL DEFAULT 100,
    "windowMs" INTEGER NOT NULL DEFAULT 60000,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "automation_definitions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "automation_definitions_botId_enabled_idx" ON "automation_definitions"("botId", "enabled");
CREATE INDEX "automation_definitions_botId_guildId_enabled_idx" ON "automation_definitions"("botId", "guildId", "enabled");
