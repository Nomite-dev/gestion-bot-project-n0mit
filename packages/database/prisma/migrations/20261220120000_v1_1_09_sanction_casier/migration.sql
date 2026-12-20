-- V1.1-09 : casier de moderation (cycle de sanction + notes)
ALTER TABLE "sanctions" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'APPLIED',
ADD COLUMN "idempotencyKey" TEXT,
ADD COLUMN "appliedAt" TIMESTAMP(3),
ADD COLUMN "expiresAt" TIMESTAMP(3),
ADD COLUMN "revokedAt" TIMESTAMP(3),
ADD COLUMN "lastError" TEXT;
CREATE UNIQUE INDEX "sanctions_idempotencyKey_key" ON "sanctions"("idempotencyKey");
CREATE TABLE "sanction_notes" (
  "id" TEXT NOT NULL,
  "sanctionId" TEXT NOT NULL,
  "authorId" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sanction_notes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "sanction_notes_sanctionId_idx" ON "sanction_notes"("sanctionId");
ALTER TABLE "sanction_notes" ADD CONSTRAINT "sanction_notes_sanctionId_fkey" FOREIGN KEY ("sanctionId") REFERENCES "sanctions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
