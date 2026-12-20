import { MAX_LEDGER_AMOUNT, postLedgerTransaction, type EconomyLedgerStore } from '@nomite/economy';
import { levelFromXp } from './level';

export interface EconomyLevelReward {
  level: number;
  coins: number;
}

export interface LevelProgressSnapshot {
  botId: string;
  guildId: string;
  userId: string;
  xp: number;
}

export interface LevelEconomyGrant {
  level: number;
  coins: number;
  idempotencyKey: string;
  status: 'granted' | 'duplicate' | 'rejected';
  transactionId: string | null;
  errors?: string[];
}

export interface SyncLevelEconomyRewardsResult {
  level: number;
  grants: LevelEconomyGrant[];
  skipped: number[];
}

export function levelEconomyRewardKey(botId: string, guildId: string, userId: string, level: number): string {
  return 'level:' + botId + ':' + guildId + ':' + userId + ':' + level;
}

function normalizeRewards(rewards: readonly EconomyLevelReward[]): { valid: EconomyLevelReward[]; skipped: number[] } {
  const byLevel = new Map<number, EconomyLevelReward>();
  const skipped: number[] = [];
  for (const reward of rewards) {
    if (!Number.isInteger(reward.level) || reward.level < 2 || reward.level > 1000 || !Number.isSafeInteger(reward.coins) || reward.coins <= 0 || reward.coins > MAX_LEDGER_AMOUNT) {
      skipped.push(reward.level);
      continue;
    }
    if (byLevel.has(reward.level)) {
      skipped.push(reward.level);
      continue;
    }
    byLevel.set(reward.level, { level: reward.level, coins: reward.coins });
  }
  return { valid: [...byLevel.values()].sort((a, b) => a.level - b.level), skipped };
}

export async function syncLevelEconomyRewards(
  store: EconomyLedgerStore,
  snapshot: LevelProgressSnapshot,
  rewards: readonly EconomyLevelReward[],
): Promise<SyncLevelEconomyRewardsResult> {
  const level = levelFromXp(snapshot.xp);
  const { valid, skipped } = normalizeRewards(rewards);
  const grants: LevelEconomyGrant[] = [];
  for (const reward of valid) {
    if (reward.level > level) continue;
    const idempotencyKey = levelEconomyRewardKey(snapshot.botId, snapshot.guildId, snapshot.userId, reward.level);
    const result = await postLedgerTransaction(store, {
      botId: snapshot.botId,
      guildId: snapshot.guildId,
      type: 'level_reward',
      idempotencyKey,
      actorId: null,
      reason: 'Palier niveau ' + reward.level,
      lines: [
        { account: { botId: snapshot.botId, guildId: snapshot.guildId, kind: 'wallet', ownerId: snapshot.userId }, delta: reward.coins },
        { account: { botId: snapshot.botId, guildId: snapshot.guildId, kind: 'mint', ownerId: 'mint' }, delta: -reward.coins },
      ],
    });
    if (result.status === 'posted') {
      grants.push({ level: reward.level, coins: reward.coins, idempotencyKey, status: 'granted', transactionId: result.transactionId });
    } else if (result.status === 'duplicate') {
      grants.push({ level: reward.level, coins: reward.coins, idempotencyKey, status: 'duplicate', transactionId: result.transactionId ?? null });
    } else {
      grants.push({ level: reward.level, coins: reward.coins, idempotencyKey, status: 'rejected', transactionId: null, errors: result.errors });
    }
  }
  return { level, grants, skipped };
}
