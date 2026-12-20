-- V2-06 : reçus d'idempotence des actions d'automatisation
CREATE TABLE "automation_action_receipts" (
    "id" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "automationId" TEXT NOT NULL DEFAULT '',
    "eventId" TEXT NOT NULL DEFAULT '',
    "actionId" TEXT NOT NULL DEFAULT '',
    "actionType" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "automation_action_receipts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "automation_action_receipts_idempotencyKey_key" ON "automation_action_receipts"("idempotencyKey");
CREATE INDEX "automation_action_receipts_automationId_createdAt_idx" ON "automation_action_receipts"("automationId", "createdAt");
