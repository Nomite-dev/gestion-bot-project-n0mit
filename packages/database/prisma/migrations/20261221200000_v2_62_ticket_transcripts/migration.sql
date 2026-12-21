-- V2-62 : prise en charge des tickets et transcripts texte bornés
ALTER TABLE "tickets" ADD COLUMN "claimedById" TEXT;
ALTER TABLE "tickets" ADD COLUMN "claimedAt" TIMESTAMP(3);

CREATE TABLE "ticket_transcripts" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "format" TEXT NOT NULL DEFAULT 'text',
    "content" TEXT NOT NULL,
    "messageCount" INTEGER NOT NULL DEFAULT 0,
    "truncated" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ticket_transcripts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ticket_transcripts_ticketId_key" ON "ticket_transcripts"("ticketId");
CREATE INDEX "ticket_transcripts_botId_guildId_idx" ON "ticket_transcripts"("botId", "guildId");
CREATE INDEX "ticket_transcripts_expiresAt_idx" ON "ticket_transcripts"("expiresAt");

ALTER TABLE "ticket_transcripts" ADD CONSTRAINT "ticket_transcripts_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
