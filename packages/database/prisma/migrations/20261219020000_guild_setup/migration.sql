ALTER TABLE "guild_configs" ADD COLUMN "welcomeChannelId" TEXT;
ALTER TABLE "guild_configs" ADD COLUMN "logChannelId" TEXT;
ALTER TABLE "guild_configs" ADD COLUMN "lastReminderAt" TIMESTAMP(3);
