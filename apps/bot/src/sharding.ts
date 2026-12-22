/** Socle de sharding : calculs purs, sans etat, compatibles avec un futur ShardingManager. */
export interface ShardPlan {
  shardCount: number;
  shardIds: number[];
  totalShards: number;
  mode: 'single' | 'sharded';
}

export interface ShardEnv {
  SHARD_COUNT?: string;
  SHARD_IDS?: string;
}

/** Recommandation Discord : un shard unique sous 2 500 serveurs, sinon environ 1 000 serveurs par shard. */
export function recommendedShardCount(guildCount: number): number {
  const n = Math.max(0, Math.floor(guildCount));
  if (n < 2500) return 1;
  return Math.max(2, Math.ceil(n / 1000));
}

/** Identifiant de shard d une guild : (snowflake >> 22) modulo le nombre de shards. */
export function shardIdForGuild(guildId: string, shardCount: number): number {
  const count = Math.max(1, Math.floor(shardCount));
  if (count === 1) return 0;
  let snowflake: bigint;
  try { snowflake = BigInt(guildId); } catch { return 0; }
  return Number((snowflake >> 22n) % BigInt(count));
}

/** Construit le plan de lancement depuis l environnement, avec repli en mode shard unique. */
export function buildShardPlan(env: ShardEnv = process.env as ShardEnv): ShardPlan {
  const rawCount = Number.parseInt(String(env.SHARD_COUNT ?? '').trim(), 10);
  const shardCount = Number.isFinite(rawCount) && rawCount > 0 ? Math.floor(rawCount) : 1;
  let shardIds = [0];
  if (shardCount > 1 && env.SHARD_IDS) {
    const parsed = String(env.SHARD_IDS).split(',')
      .map((s) => Number.parseInt(s.trim(), 10))
      .filter((n) => Number.isInteger(n) && n >= 0 && n < shardCount);
    if (parsed.length) shardIds = [...new Set(parsed)].sort((a, b) => a - b);
  }
  return { shardCount, shardIds, totalShards: shardCount, mode: shardCount > 1 ? 'sharded' : 'single' };
}

export function shardIdForGuildInPlan(guildId: string, plan: ShardPlan): number {
  return shardIdForGuild(guildId, plan.totalShards);
}

export type ShardOwnershipReason = 'single' | 'owned' | 'foreign-shard' | 'invalid-guild';

export interface ShardOwnershipDecision {
  guildId: string;
  shardId: number | null;
  owned: boolean;
  reason: ShardOwnershipReason;
}

function parseGuildSnowflake(guildId: string): bigint | null {
  if (typeof guildId !== 'string' || !/^\d+$/.test(guildId)) return null;
  try { return BigInt(guildId); } catch { return null; }
}

function normalizedShardCount(plan: ShardPlan): number {
  return Number.isFinite(plan.totalShards) ? Math.max(1, Math.floor(plan.totalShards)) : 1;
}

/** Decide si ce processus doit traiter une guild ; ne leve jamais pour une entree invalide. */
export function shardOwnershipForGuild(guildId: string, plan: ShardPlan): ShardOwnershipDecision {
  const snowflake = parseGuildSnowflake(guildId);
  if (snowflake === null) return { guildId, shardId: null, owned: false, reason: 'invalid-guild' };
  const totalShards = normalizedShardCount(plan);
  if (plan.mode === 'single' || totalShards === 1) return { guildId, shardId: 0, owned: true, reason: 'single' };
  const shardId = Number((snowflake >> 22n) % BigInt(totalShards));
  const allowed = new Set((Array.isArray(plan.shardIds) ? plan.shardIds : [])
    .filter((id) => Number.isInteger(id) && id >= 0 && id < totalShards));
  if (allowed.has(shardId)) return { guildId, shardId, owned: true, reason: 'owned' };
  return { guildId, shardId, owned: false, reason: 'foreign-shard' };
}

/** Garde-fou d isolation : un gestionnaire d evenement ne doit s executer que pour une guild du shard local. */
export class ShardIsolationGuard {
  private readonly plan: ShardPlan;

  constructor(plan: ShardPlan) {
    this.plan = plan;
  }

  ownership(guildId: string): ShardOwnershipDecision {
    return shardOwnershipForGuild(guildId, this.plan);
  }

  shouldHandleGuild(guildId: string): boolean {
    return this.ownership(guildId).owned;
  }

  runIfOwned(guildId: string, handler: () => void): boolean {
    if (!this.shouldHandleGuild(guildId)) return false;
    handler();
    return true;
  }

  filterOwnedGuilds(guildIds: Iterable<string>): string[] {
    const owned: string[] = [];
    for (const guildId of guildIds) if (this.shouldHandleGuild(guildId)) owned.push(guildId);
    return owned;
  }
}

export function createShardIsolationGuard(env: ShardEnv = process.env as ShardEnv): ShardIsolationGuard {
  return new ShardIsolationGuard(buildShardPlan(env));
}
