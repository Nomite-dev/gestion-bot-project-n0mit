-- V1.1-08 : registre AntiRaid (incidents + actions idempotentes)
CREATE TABLE "antiraid_incidents" (
  "id" TEXT NOT NULL,
  "botId" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'raid',
  "severity" TEXT,
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "correlationId" TEXT,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" TIMESTAMP(3),
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "antiraid_incidents_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "antiraid_actions" (
  "id" TEXT NOT NULL,
  "incidentId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "targetId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "lastError" TEXT,
  "startedAt" TIMESTAMP(3),
  "appliedAt" TIMESTAMP(3),
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "antiraid_actions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "antiraid_actions_idempotencyKey_key" ON "antiraid_actions"("idempotencyKey");
CREATE INDEX "antiraid_incidents_botId_guildId_status_idx" ON "antiraid_incidents"("botId", "guildId", "status");
CREATE INDEX "antiraid_actions_incidentId_idx" ON "antiraid_actions"("incidentId");
CREATE INDEX "antiraid_actions_status_idx" ON "antiraid_actions"("status");
ALTER TABLE "antiraid_actions" ADD CONSTRAINT "antiraid_actions_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "antiraid_incidents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
