-- V1.1-10 : tickets idempotents, formulaires et journal d'événements

ALTER TABLE "Ticket"
  ADD COLUMN "activeKey" TEXT,
  ADD COLUMN "idempotencyKey" TEXT,
  ADD COLUMN "formId" TEXT,
  ADD COLUMN "formData" JSONB,
  ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "closedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "Ticket_activeKey_key" ON "Ticket"("activeKey");
CREATE UNIQUE INDEX "Ticket_idempotencyKey_key" ON "Ticket"("idempotencyKey");
CREATE INDEX "Ticket_botId_guildId_userId_idx" ON "Ticket"("botId", "guildId", "userId");

CREATE TABLE "ticket_forms" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "fields" JSONB NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ticket_forms_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ticket_forms_botId_guildId_name_key" ON "ticket_forms"("botId", "guildId", "name");
CREATE INDEX "ticket_forms_botId_guildId_enabled_idx" ON "ticket_forms"("botId", "guildId", "enabled");

CREATE TABLE "ticket_events" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "actorId" TEXT,
    "payload" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ticket_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ticket_events_ticketId_idx" ON "ticket_events"("ticketId");

ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_formId_fkey" FOREIGN KEY ("formId") REFERENCES "ticket_forms"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ticket_events" ADD CONSTRAINT "TicketEvent_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE CASCADE ON UPDATE CASCADE;
