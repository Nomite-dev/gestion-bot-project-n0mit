CREATE TABLE "bot_modules" (
    "botId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bot_modules_pkey" PRIMARY KEY ("botId","name")
);
