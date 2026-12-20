import { levelFromXp } from './level';
import {
  eligibleRewardsForLevel,
  planXpGrant,
  xpGrantIdempotencyKey,
  type LevelRewardMapping,
  type XpGrantInput,
  type XpGrantRecord,
  type XpRules,
} from './rewards';

export interface LevelLedgerStore {
  hasXpGrant(idempotencyKey: string): Promise<boolean>;
  lastXpGrantAt(botId: string, guildId: string, userId: string): Promise<Date | null>;
  dailyXp(botId: string, guildId: string, userId: string, dayKey: string): Promise<number>;
  commitXpGrant(record: XpGrantRecord): Promise<{ xp: number; level: number } | null>;
  getXp(botId: string, guildId: string, userId: string): Promise<number>;
  hasRewardGrant(idempotencyKey: string): Promise<boolean>;
  commitRewardGrant(record: { botId: string; guildId: string; userId: string; roleId: string; level: number; idempotencyKey: string; grantedAt: Date }): Promise<boolean>;
}

export interface RewardGrantResult {
  roleId: string;
  level: number;
  idempotencyKey: string;
  granted: boolean;
  reason: 'granted' | 'already_granted' | 'discord_error' | 'blocked';
}

export interface ProcessMessageXpOptions {
  now?: Date;
  rules?: Partial<XpRules>;
  applyRole?: (roleId: string) => Promise<boolean> | boolean;
}

export interface ProcessMessageXpResult {
  status: 'granted' | 'skipped' | 'duplicate';
  reason: string | null;
  amount: number;
  xp: number;
  level: number;
  rewards: RewardGrantResult[];
}

export async function grantEligibleRewards(
  store: LevelLedgerStore,
  scope: { botId: string; guildId: string; userId: string },
  xp: number,
  mappings: readonly LevelRewardMapping[],
  applyRole?: (roleId: string) => Promise<boolean> | boolean,
  now: Date = new Date(),
): Promise<RewardGrantResult[]> {
  const level = levelFromXp(xp);
  const eligible = eligibleRewardsForLevel(level, mappings, scope);
  const results: RewardGrantResult[] = [];
  for (const reward of eligible) {
    if (await store.hasRewardGrant(reward.idempotencyKey)) {
      results.push({ roleId: reward.roleId, level: reward.level, idempotencyKey: reward.idempotencyKey, granted: false, reason: 'already_granted' });
      continue;
    }
    let allowed = true;
    if (applyRole) {
      try {
        allowed = Boolean(await applyRole(reward.roleId));
      } catch {
        allowed = false;
      }
    }
    if (!allowed) {
      results.push({ roleId: reward.roleId, level: reward.level, idempotencyKey: reward.idempotencyKey, granted: false, reason: 'discord_error' });
      continue;
    }
    const inserted = await store.commitRewardGrant({ ...scope, roleId: reward.roleId, level: reward.level, idempotencyKey: reward.idempotencyKey, grantedAt: now });
    results.push({
      roleId: reward.roleId,
      level: reward.level,
      idempotencyKey: reward.idempotencyKey,
      granted: inserted,
      reason: inserted ? 'granted' : 'already_granted',
    });
  }
  return results;
}

export async function processMessageXp(
  store: LevelLedgerStore,
  input: XpGrantInput,
  mappings: readonly LevelRewardMapping[] = [],
  options: ProcessMessageXpOptions = {},
): Promise<ProcessMessageXpResult> {
  const now = options.now ?? new Date();
  const key = xpGrantIdempotencyKey(input);
  const scope = { botId: input.botId, guildId: input.guildId, userId: input.userId };
  if (await store.hasXpGrant(key)) {
    const xp = await store.getXp(scope.botId, scope.guildId, scope.userId);
    const rewards = await grantEligibleRewards(store, scope, xp, mappings, options.applyRole, now);
    return { status: 'duplicate', reason: 'duplicate', amount: 0, xp, level: levelFromXp(xp), rewards };
  }

  const [lastGrantAt, dailyXp] = await Promise.all([
    store.lastXpGrantAt(scope.botId, scope.guildId, scope.userId),
    store.dailyXp(scope.botId, scope.guildId, scope.userId, new Date(Number.isFinite(now.getTime()) ? now.getTime() : Date.now()).toISOString().slice(0, 10)),
  ]);
  const plan = planXpGrant(input, { now, lastGrantAt, dailyXp, alreadyGranted: false, rules: options.rules });
  if (!plan.allowed || !plan.record) {
    const xp = await store.getXp(scope.botId, scope.guildId, scope.userId);
    return { status: 'skipped', reason: plan.reason, amount: 0, xp, level: levelFromXp(xp), rewards: [] };
  }

  const committed = await store.commitXpGrant(plan.record);
  if (!committed) {
    const xp = await store.getXp(scope.botId, scope.guildId, scope.userId);
    const rewards = await grantEligibleRewards(store, scope, xp, mappings, options.applyRole, now);
    return { status: 'duplicate', reason: 'duplicate', amount: 0, xp, level: levelFromXp(xp), rewards };
  }

  const rewards = await grantEligibleRewards(store, scope, committed.xp, mappings, options.applyRole, now);
  return { status: 'granted', reason: null, amount: plan.amount, xp: committed.xp, level: committed.level, rewards };
}
