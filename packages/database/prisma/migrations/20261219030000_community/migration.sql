CREATE TABLE "tickets" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "subject" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'open',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "tickets_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "levels" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "xp" INTEGER NOT NULL DEFAULT 0,
    "messages" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "levels_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "giveaways" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "messageId" TEXT,
    "prize" TEXT NOT NULL,
    "hostId" TEXT NOT NULL,
    "winners" INTEGER NOT NULL DEFAULT 1,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "ended" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "giveaways_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "reaction_roles" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "emoji" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "reaction_roles_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "tags" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "authorId" TEXT NOT NULL DEFAULT '',
    "uses" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "tags_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "tickets_botId_guildId_status_idx" ON "tickets"("botId", "guildId", "status");
CREATE UNIQUE INDEX "levels_botId_guildId_userId_key" ON "levels"("botId", "guildId", "userId");
CREATE INDEX "levels_botId_guildId_xp_idx" ON "levels"("botId", "guildId", "xp");
CREATE INDEX "giveaways_botId_ended_endsAt_idx" ON "giveaways"("botId", "ended", "endsAt");
CREATE UNIQUE INDEX "reaction_roles_messageId_emoji_key" ON "reaction_roles"("messageId", "emoji");
CREATE INDEX "reaction_roles_botId_guildId_idx" ON "reaction_roles"("botId", "guildId");
CREATE UNIQUE INDEX "tags_botId_guildId_name_key" ON "tags"("botId", "guildId", "name");
