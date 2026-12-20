import { describe, expect, it } from 'vitest';
import { getServerWalletBalance, getWalletHistory, InMemoryEconomyStore, type EconomyWalletStore } from '@nomite/economy';
import { levelEconomyRewardKey, syncLevelEconomyRewards } from './economy-bridge';

const botId = 'bot-1';
const guildId = 'guild-1';
const userId = 'u1';

describe('V2-04 — pont XP vers récompenses économiques', () => {
  it('n’attribue aucune récompense avant le palier requis', async () => {
    const store = new InMemoryEconomyStore();
    const res = await syncLevelEconomyRewards(store, { botId, guildId, userId, xp: 0 }, [{ level: 2, coins: 100 }]);
    expect(res.level).toBe(1);
    expect(res.grants).toEqual([]);
    expect(await getServerWalletBalance(store, botId, guildId, userId)).toBe(0);
  });

  it('convertit un palier XP en crédit portefeuille une seule fois, même après redémarrage', async () => {
    const persistedLedger = new InMemoryEconomyStore();
    const rewards = [{ level: 2, coins: 100 }, { level: 3, coins: 250 }];
    const first = await syncLevelEconomyRewards(persistedLedger, { botId, guildId, userId, xp: 100 }, rewards);
    expect(first.level).toBe(2);
    expect(first.grants.length).toBe(1);
    expect(first.grants[0]?.status).toBe('granted');
    expect(first.grants[0]?.coins).toBe(100);
    expect(first.grants[0]?.idempotencyKey).toBe(levelEconomyRewardKey(botId, guildId, userId, 2));
    expect(await getServerWalletBalance(persistedLedger, botId, guildId, userId)).toBe(100);
    const historyBefore = await getWalletHistory(persistedLedger as EconomyWalletStore, botId, guildId, userId, 10);
    expect(historyBefore.length).toBe(1);
    expect(historyBefore[0]?.type).toBe('level_reward');

    const afterRestart = await syncLevelEconomyRewards(persistedLedger, { botId, guildId, userId, xp: 100 }, rewards);
    expect(afterRestart.grants.length).toBe(1);
    expect(afterRestart.grants[0]?.status).toBe('duplicate');
    expect(afterRestart.grants[0]?.idempotencyKey).toBe(first.grants[0]?.idempotencyKey);
    expect(await getServerWalletBalance(persistedLedger, botId, guildId, userId)).toBe(100);
    const historyAfter = await getWalletHistory(persistedLedger as EconomyWalletStore, botId, guildId, userId, 10);
    expect(historyAfter.length).toBe(1);
  });

  it('rattrape tous les paliers éligibles, ignore les configurations invalides et reste idempotent', async () => {
    const store = new InMemoryEconomyStore();
    const rewards = [
      { level: 3, coins: 250 },
      { level: 2, coins: 100 },
      { level: 4, coins: 500 },
      { level: 1, coins: 50 },
      { level: 3, coins: 999 },
      { level: 5, coins: 0 },
    ];
    const first = await syncLevelEconomyRewards(store, { botId, guildId, userId, xp: 1000 }, rewards);
    expect(first.level).toBe(5);
    expect(first.grants.map((g) => g.level)).toEqual([2, 3, 4]);
    expect(first.grants.every((g) => g.status === 'granted')).toBe(true);
    expect(first.skipped.length).toBe(3);
    expect(await getServerWalletBalance(store, botId, guildId, userId)).toBe(850);
    const second = await syncLevelEconomyRewards(store, { botId, guildId, userId, xp: 1000 }, rewards);
    expect(second.grants.every((g) => g.status === 'duplicate')).toBe(true);
    expect(await getServerWalletBalance(store, botId, guildId, userId)).toBe(850);
  });

  it('isole les récompenses par serveur pour un même membre', async () => {
    const store = new InMemoryEconomyStore();
    await syncLevelEconomyRewards(store, { botId, guildId, userId, xp: 100 }, [{ level: 2, coins: 100 }]);
    await syncLevelEconomyRewards(store, { botId, guildId: 'guild-2', userId, xp: 100 }, [{ level: 2, coins: 75 }]);
    expect(await getServerWalletBalance(store, botId, guildId, userId)).toBe(100);
    expect(await getServerWalletBalance(store, botId, 'guild-2', userId)).toBe(75);
  });
});
