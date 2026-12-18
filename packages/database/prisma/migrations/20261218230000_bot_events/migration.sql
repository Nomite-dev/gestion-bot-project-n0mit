-- Journal persistant des evenements de bots
CREATE TABLE "bot_events" (
    "id" SERIAL NOT NULL,
    "botId" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'info',
    "message" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "bot_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "bot_events_createdAt_idx" ON "bot_events"("createdAt");