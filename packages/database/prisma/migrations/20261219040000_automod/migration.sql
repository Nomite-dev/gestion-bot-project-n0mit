ALTER TABLE "guild_configs" ADD COLUMN "autoRoleId" TEXT;
ALTER TABLE "guild_configs" ADD COLUMN "welcomeText" TEXT;
ALTER TABLE "guild_configs" ADD COLUMN "automod" BOOLEAN NOT NULL DEFAULT false;
