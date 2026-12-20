import { describe, expect, it } from 'vitest';
import { dayKeyFor, eligibleRewardsForLevel, planXpGrant, rewardGrantIdempotencyKey, xpGrantIdempotencyKey } from './rewards';
import { processMessageXp, type LevelLedgerStore } from './ledger';

class MemoryStore implements LevelLedgerStore {
  grants = new Map<string, { botId: string; guildId: string; userId: string; amount: number; dayKey: string; createdAt: Date }>();
  levels = new Map<string, number>();
  rewards = new Set<string>();

  async hasXpGrant(key: string) { return this.grants.has(key); }
  async lastXpGrantAt(botId: string, guildId: string, userId: string) {
    const rows = [...this.grants.values()].filter((r) => r.botId === botId && r.guildId === guildId && r.userId === userId);
    return rows.length ? new Date(Math.max(...rows.map((r) => r.createdAt.getTime()))) : null;
  }
  async dailyXp(botId: string, guildId: string, userId: string, dayKey: string) {
    return [...this.grants.values()].filter((r) => r.botId === botId && r.guildId === guildId && r.userId === userId && r.dayKey === dayKey).reduce((n, r) => n + r.amount, 0);
  }
  async commitXpGrant(record: { botId: string; guildId: string; userId: string; amount: number; dayKey: string; idempotencyKey: string; createdAt: Date }) {
    if (this.grants.has(record.idempotencyKey)) return null;
    this.grants.set(record.idempotencyKey, record);
    const key = record.botId + ':' + record.guildId + ':' + record.userId;
    const xp = (this.levels.get(key) ?? 0) + record.amount;
    this.levels.set(key, xp);
    return { xp, level: Math.floor((1 + Math.sqrt(1 + xp / 12.5)) / 2) };
  }
  async getXp(botId: string, guildId: string, userId: string) { return this.levels.get(botId + ':' + guildId + ':' + userId) ?? 0; }
  async hasRewardGrant(key: string) { return this.rewards.has(key); }
  async commitRewardGrant(record: { idempotencyKey: string }) {
    if (this.rewards.has(record.idempotencyKey)) return false;
    this.rewards.add(record.idempotencyKey);
    return true;
  }
}

const base = { botId: 'bot1', guildId: 'g1', userId: 'u1' };
const now = new Date('2026-12-20T12:00:00Z');

describe('V1.1-11 — XP anti-farm et récompenses de rôles', () => {
  it('refuse les bots, commandes, messages trop courts et doublons', () => {
    const baseCtx = { now, lastGrantAt: null, dailyXp: 0, alreadyGranted: false };
    expect(planXpGrant({ ...base, messageId: 'm1', content: 'bonjour', isBot: true }, baseCtx).allowed).toBe(false);
    expect(planXpGrant({ ...base, messageId: 'm1', content: '/progression', isCommand: true }, baseCtx).allowed).toBe(false);
    expect(planXpGrant({ ...base, messageId: 'm1', content: 'ok' }, baseCtx).allowed).toBe(false);
    expect(planXpGrant({ ...base, messageId: 'm1', content: 'bonjour' }, { ...baseCtx, alreadyGranted: true }).allowed).toBe(false);
  });

  it('applique le cooldown, le plafond journalier et des clés stables', () => {
    const cooldown = planXpGrant({ ...base, messageId: 'm2', content: 'bonjour' }, { now, lastGrantAt: new Date(now.getTime() - 30_000), dailyXp: 0, alreadyGranted: false });
    expect(cooldown.allowed).toBe(false);
    if (!cooldown.allowed) expect(cooldown.reason).toBe('cooldown');
    expect(xpGrantIdempotencyKey({ ...base, messageId: 'm2' })).toBe('bot1:g1:u1:m2');
    expect(dayKeyFor(now)).toBe('2026-12-20');
    const capped = planXpGrant({ ...base, messageId: 'm3', content: 'bonjour' }, { now, lastGrantAt: null, dailyXp: 295, alreadyGranted: false });
    expect(capped.allowed).toBe(true);
    if (capped.allowed) expect(capped.amount).toBe(5);
    const full = planXpGrant({ ...base, messageId: 'm4', content: 'bonjour' }, { now, lastGrantAt: null, dailyXp: 300, alreadyGranted: false });
    expect(full.allowed).toBe(false);
    if (!full.allowed) expect(full.reason).toBe('daily_cap');
  });

  it('ne réattribue pas les XP après redémarrage grâce à l’idempotence persistante', async () => {
    const store = new MemoryStore();
    const mapping = [{ level: 2, roleId: 'role-niveau-2' }, { level: 3, roleId: 'role-niveau-3' }];
    const first = await processMessageXp(store, { ...base, messageId: 'm1', content: 'bonjour' }, mapping, { now, rules: { amountPerMessage: 50, cooldownMs: 1000, dailyCap: 1000, minLength: 3 } });
    expect(first.status).toBe('granted');
    expect(first.xp).toBe(50);
    expect(first.level).toBe(1);
    const replay = await processMessageXp(store, { ...base, messageId: 'm1', content: 'bonjour' }, mapping, { now: new Date(now.getTime() + 5000), rules: { amountPerMessage: 50, cooldownMs: 1000, dailyCap: 1000, minLength: 3 } });
    expect(replay.status).toBe('duplicate');
    expect(replay.xp).toBe(50);
    expect(store.levels.get('bot1:g1:u1')).toBe(50);
  });

  it('attribue une récompense de rôle au franchissement de niveau sans doublon et réessaie après erreur Discord', async () => {
    const store = new MemoryStore();
    const mapping = [{ level: 2, roleId: 'role-niveau-2' }, { level: 3, roleId: 'role-niveau-3' }];
    let applied: string[] = [];
    const options = { now, rules: { amountPerMessage: 150, cooldownMs: 0, dailyCap: 10000, minLength: 3 } };
    const one = await processMessageXp(store, { ...base, messageId: 'a', content: 'bonjour' }, mapping, { ...options, applyRole: async (role) => { applied.push(role); return true; } });
    expect(one.level).toBe(2);
    expect(one.rewards.map((r) => r.roleId)).toEqual(['role-niveau-2']);
    expect(one.rewards[0]?.granted).toBe(true);
    const two = await processMessageXp(store, { ...base, messageId: 'b', content: 'bonjour' }, mapping, { ...options, applyRole: async (role) => { applied.push(role); return true; } });
    expect(two.level).toBe(3);
    expect(two.xp).toBe(300);
    expect(two.rewards.filter((r) => r.granted).map((r) => r.roleId)).toEqual(['role-niveau-3']);
    expect(two.rewards.find((r) => r.roleId === 'role-niveau-2')?.reason).toBe('already_granted');
    expect(applied.filter((r) => r === 'role-niveau-2')).toHaveLength(1);
    const rewardKey = rewardGrantIdempotencyKey({ ...base, level: 2, roleId: 'role-niveau-2' });
    expect(await store.hasRewardGrant(rewardKey)).toBe(true);
    expect(eligibleRewardsForLevel(1, mapping, base)).toEqual([]);
    expect(eligibleRewardsForLevel(3, mapping, base).map((r) => r.roleId)).toEqual(['role-niveau-2', 'role-niveau-3']);
  });

  it('réessaie une récompense non appliquée par Discord sans redonner les XP', async () => {
    const store = new MemoryStore();
    const mapping = [{ level: 2, roleId: 'role-niveau-2' }];
    const options = { now, rules: { amountPerMessage: 100, cooldownMs: 0, dailyCap: 10000, minLength: 3 } };
    const failed = await processMessageXp(store, { ...base, messageId: 'x1', content: 'bonjour' }, mapping, { ...options, applyRole: async () => { throw new Error('permission'); } });
    expect(failed.xp).toBe(100);
    expect(failed.level).toBe(2);
    expect(failed.rewards[0]?.reason).toBe('discord_error');
    expect(await store.hasRewardGrant(rewardGrantIdempotencyKey({ ...base, level: 2, roleId: 'role-niveau-2' }))).toBe(false);
    const retried = await processMessageXp(store, { ...base, messageId: 'x1', content: 'bonjour' }, mapping, { ...options, applyRole: async () => true });
    expect(retried.status).toBe('duplicate');
    expect(retried.xp).toBe(100);
    expect(retried.rewards[0]?.granted).toBe(true);
  });
});
