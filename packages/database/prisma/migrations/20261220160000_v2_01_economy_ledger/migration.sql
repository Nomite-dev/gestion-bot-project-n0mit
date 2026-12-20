CREATE TABLE "economy_accounts" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "balance" INTEGER NOT NULL DEFAULT 0,
    "allowNegative" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "economy_accounts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "economy_accounts_botId_guildId_kind_ownerId_key" ON "economy_accounts"("botId", "guildId", "kind", "ownerId");
CREATE INDEX "economy_accounts_botId_guildId_kind_idx" ON "economy_accounts"("botId", "guildId", "kind");

CREATE TABLE "economy_transactions" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "actorId" TEXT,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "economy_transactions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "economy_transactions_idempotencyKey_key" ON "economy_transactions"("idempotencyKey");
CREATE INDEX "economy_transactions_botId_guildId_createdAt_idx" ON "economy_transactions"("botId", "guildId", "createdAt");

CREATE TABLE "economy_ledger_entries" (
    "id" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "delta" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "economy_ledger_entries_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "economy_ledger_entries_transactionId_idx" ON "economy_ledger_entries"("transactionId");
CREATE INDEX "economy_ledger_entries_accountId_createdAt_idx" ON "economy_ledger_entries"("accountId", "createdAt");

ALTER TABLE "economy_ledger_entries" ADD CONSTRAINT "economy_ledger_entries_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "economy_transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "economy_ledger_entries" ADD CONSTRAINT "economy_ledger_entries_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "economy_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
