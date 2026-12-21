-- V2-60 : numérotation de cas par serveur, compteurs atomiques et recours.
CREATE TABLE "guild_case_counters" (
    "botId" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "nextCaseNumber" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "guild_case_counters_pkey" PRIMARY KEY ("botId", "guildId")
);

ALTER TABLE "sanctions" ADD COLUMN "caseNumber" INTEGER;
WITH numbered AS (
    SELECT "id", ROW_NUMBER() OVER (PARTITION BY "botId", "guildId" ORDER BY "createdAt" ASC, "id" ASC) AS rn
    FROM "sanctions"
)
UPDATE "sanctions" AS s
SET "caseNumber" = numbered.rn
FROM numbered
WHERE s."id" = numbered."id";
ALTER TABLE "sanctions" ALTER COLUMN "caseNumber" SET NOT NULL;
ALTER TABLE "sanctions" ALTER COLUMN "caseNumber" SET DEFAULT 0;
CREATE UNIQUE INDEX "sanctions_botId_guildId_caseNumber_key" ON "sanctions"("botId", "guildId", "caseNumber");

INSERT INTO "guild_case_counters" ("botId", "guildId", "nextCaseNumber", "updatedAt")
SELECT "botId", "guildId", COALESCE(MAX("caseNumber"), 0) + 1, CURRENT_TIMESTAMP
FROM "sanctions"
GROUP BY "botId", "guildId"
ON CONFLICT ("botId", "guildId") DO UPDATE
SET "nextCaseNumber" = GREATEST("guild_case_counters"."nextCaseNumber", EXCLUDED."nextCaseNumber"),
    "updatedAt" = CURRENT_TIMESTAMP;

CREATE TABLE "sanction_appeals" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "sanctionId" TEXT NOT NULL,
    "caseNumber" INTEGER NOT NULL,
    "userId" TEXT NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "reviewerId" TEXT,
    "reviewNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),
    CONSTRAINT "sanction_appeals_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "sanction_appeals_botId_guildId_status_idx" ON "sanction_appeals"("botId", "guildId", "status");
CREATE INDEX "sanction_appeals_guildId_caseNumber_idx" ON "sanction_appeals"("guildId", "caseNumber");
CREATE INDEX "sanction_appeals_sanctionId_idx" ON "sanction_appeals"("sanctionId");
ALTER TABLE "sanction_appeals" ADD CONSTRAINT "sanction_appeals_sanctionId_fkey" FOREIGN KEY ("sanctionId") REFERENCES "sanctions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
