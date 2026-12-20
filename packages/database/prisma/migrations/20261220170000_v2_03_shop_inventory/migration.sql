-- V2-03 : boutique et inventaire économiques
CREATE TABLE "economy_shop_items" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "price" INTEGER NOT NULL,
    "stock" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "economy_shop_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "economy_inventory_items" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "economy_inventory_items_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "economy_shop_items_botId_guildId_sku_key" ON "economy_shop_items"("botId", "guildId", "sku");
CREATE INDEX "economy_shop_items_botId_guildId_active_idx" ON "economy_shop_items"("botId", "guildId", "active");
CREATE UNIQUE INDEX "economy_inventory_items_botId_guildId_userId_sku_key" ON "economy_inventory_items"("botId", "guildId", "userId", "sku");
CREATE INDEX "economy_inventory_items_botId_guildId_userId_idx" ON "economy_inventory_items"("botId", "guildId", "userId");
