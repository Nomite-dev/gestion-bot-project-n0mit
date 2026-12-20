import { describe, expect, it } from 'vitest';
import { postAdminAdjustment } from './wallet';
import { InMemoryEconomyStore } from './memory-store';
import { createShopItem, purchaseShopItem, setShopItemAvailability, setShopItemStock, getInventoryQuantity } from './shop';

const botId = 'bot-1';
const guildId = 'guild-1';

async function fundedStore(balance = 500): Promise<InMemoryEconomyStore> {
  const store = new InMemoryEconomyStore();
  const res = await postAdminAdjustment(store, { botId, guildId, userId: 'u1', delta: balance, actorId: 'admin-1', reason: 'Dotation test', idempotencyKey: 'fund-' + balance });
  expect(res.status).toBe('posted');
  return store;
}

describe('V2-03 — boutique et inventaire', () => {
  it('crée un article, débite le portefeuille et livre l’inventaire', async () => {
    const store = await fundedStore();
    await createShopItem(store, { botId, guildId, sku: 'VIP_7J', name: 'VIP 7 jours', description: 'Accès VIP', price: 150, stock: 5 });
    const res = await purchaseShopItem(store, { botId, guildId, userId: 'u1', sku: 'VIP_7J', quantity: 1, idempotencyKey: 'buy-1' });
    expect(res.status).toBe('purchased');
    if (res.status === 'purchased') {
      expect(res.total).toBe(150);
      expect(res.balance).toBe(350);
      expect(res.inventoryQuantity).toBe(1);
      expect(res.stockRemaining).toBe(4);
    }
    expect(await store.getBalance({ botId, guildId, kind: 'wallet', ownerId: 'u1' })).toBe(350);
    expect(await getInventoryQuantity(store, botId, guildId, 'u1', 'VIP_7J')).toBe(1);
  });

  it('rend les achats idempotents sans double débit ni double stock', async () => {
    const store = await fundedStore();
    await createShopItem(store, { botId, guildId, sku: 'BOOST', name: 'Boost', price: 200, stock: 3 });
    const first = await purchaseShopItem(store, { botId, guildId, userId: 'u1', sku: 'BOOST', quantity: 2, idempotencyKey: 'buy-same' });
    expect(first.status).toBe('purchased');
    const firstId = first.status === 'purchased' ? first.transactionId : '';
    const second = await purchaseShopItem(store, { botId, guildId, userId: 'u1', sku: 'BOOST', quantity: 2, idempotencyKey: 'buy-same' });
    expect(second.status).toBe('duplicate');
    if (second.status === 'duplicate') expect(second.transactionId).toBe(firstId);
    expect(await store.getBalance({ botId, guildId, kind: 'wallet', ownerId: 'u1' })).toBe(100);
    expect(await getInventoryQuantity(store, botId, guildId, 'u1', 'BOOST')).toBe(2);
    const item = await store.getShopItem(botId, guildId, 'BOOST');
    expect(item?.stock).toBe(1);
  });

  it('refuse la rupture de stock et respecte le stock illimité', async () => {
    const store = await fundedStore(1000);
    await createShopItem(store, { botId, guildId, sku: 'LIMITED', name: 'Édition limitée', price: 50, stock: 2 });
    const ok = await purchaseShopItem(store, { botId, guildId, userId: 'u1', sku: 'LIMITED', quantity: 2, idempotencyKey: 'lim-1' });
    expect(ok.status).toBe('purchased');
    const soldOut = await purchaseShopItem(store, { botId, guildId, userId: 'u1', sku: 'LIMITED', quantity: 1, idempotencyKey: 'lim-2' });
    expect(soldOut.status).toBe('rejected');
    if (soldOut.status === 'rejected') expect(soldOut.reason).toBe('out_of_stock');
    await createShopItem(store, { botId, guildId, sku: 'UNLIMITED', name: 'Illimité', price: 10, stock: null });
    const u1 = await purchaseShopItem(store, { botId, guildId, userId: 'u1', sku: 'UNLIMITED', quantity: 5, idempotencyKey: 'unlim-1' });
    expect(u1.status).toBe('purchased');
    if (u1.status === 'purchased') expect(u1.stockRemaining).toBeNull();
    const item = await store.getShopItem(botId, guildId, 'UNLIMITED');
    expect(item?.stock).toBeNull();
  });

  it('gère la disponibilité et le réapprovisionnement admin', async () => {
    const store = await fundedStore();
    await createShopItem(store, { botId, guildId, sku: 'CACHE', name: 'Cadeau caché', price: 100, stock: 0, active: false });
    const unavailable = await purchaseShopItem(store, { botId, guildId, userId: 'u1', sku: 'CACHE', quantity: 1, idempotencyKey: 'avail-1' });
    expect(unavailable.status).toBe('rejected');
    if (unavailable.status === 'rejected') expect(unavailable.reason).toBe('unavailable');
    expect(await setShopItemStock(store, { botId, guildId, sku: 'CACHE', stock: 4 })).toBe(true);
    expect(await setShopItemAvailability(store, { botId, guildId, sku: 'CACHE', active: true })).toBe(true);
    const available = await purchaseShopItem(store, { botId, guildId, userId: 'u1', sku: 'CACHE', quantity: 1, idempotencyKey: 'avail-2' });
    expect(available.status).toBe('purchased');
    expect(await setShopItemAvailability(store, { botId, guildId, sku: 'CACHE', active: false })).toBe(true);
    const closed = await purchaseShopItem(store, { botId, guildId, userId: 'u1', sku: 'CACHE', quantity: 1, idempotencyKey: 'avail-3' });
    expect(closed.status).toBe('rejected');
    if (closed.status === 'rejected') expect(closed.reason).toBe('unavailable');
  });

  it('refuse un solde insuffisant sans consommer le stock', async () => {
    const store = await fundedStore(30);
    await createShopItem(store, { botId, guildId, sku: 'CHER', name: 'Article cher', price: 100, stock: 5 });
    const res = await purchaseShopItem(store, { botId, guildId, userId: 'u1', sku: 'CHER', quantity: 1, idempotencyKey: 'poor-1' });
    expect(res.status).toBe('rejected');
    if (res.status === 'rejected') expect(res.reason).toBe('insufficient_funds');
    const item = await store.getShopItem(botId, guildId, 'CHER');
    expect(item?.stock).toBe(5);
    expect(await store.getBalance({ botId, guildId, kind: 'wallet', ownerId: 'u1' })).toBe(30);
    expect(await getInventoryQuantity(store, botId, guildId, 'u1', 'CHER')).toBe(0);
  });
});
