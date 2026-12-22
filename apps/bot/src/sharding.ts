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


export interface ShardStateSnapshot {
  name: string;
  maxEntries: number;
  keys: Iterable<string>;
}

export interface ShardStateAuditEntry {
  name: string;
  count: number;
  maxEntries: number;
  invalidKeys: number;
  foreignKeys: number;
  secretLikeKeys: number;
  overflow: boolean;
  ok: boolean;
}

export interface ShardStateCoherenceReport {
  ok: boolean;
  states: ShardStateAuditEntry[];
  totalEntries: number;
  totalOverflow: number;
  totalInvalidKeys: number;
  totalForeignKeys: number;
  totalSecretLikeKeys: number;
}

export interface ParsedShardPartitionKey {
  shardId: number;
  guildId: string;
  namespace: string;
  suffix: string | null;
}

const SHARD_STATE_NAMESPACE_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const SHARD_STATE_SUFFIX_RE = /^[A-Za-z0-9_-]{1,80}$/;
const SHARD_STATE_KEY_RE = /^s(\d+):g(\d+):([a-z0-9][a-z0-9_-]{0,39})(?::([A-Za-z0-9_-]{1,80}))?$/;
const SECRET_LIKE_RE = /(vhp_|bearer|token|secret|password|api[_-]?key|mfa\.)/i;

function safeStateNamespace(namespace: string): string | null {
  const ns = String(namespace ?? '').trim().toLowerCase();
  return SHARD_STATE_NAMESPACE_RE.test(ns) ? ns : null;
}

function safeStateSuffix(suffix?: string): string | null {
  if (suffix === undefined || suffix === null || suffix === '') return '';
  const value = String(suffix);
  return SHARD_STATE_SUFFIX_RE.test(value) ? value : null;
}

/** Cle de partition stable : shardId + guildId + namespace, jamais de valeur metier sensible. */
export function buildShardPartitionKey(guildId: string, plan: ShardPlan, namespace: string, suffix?: string): string | null {
  const decision = shardOwnershipForGuild(guildId, plan);
  if (!decision.owned || decision.shardId === null) return null;
  const ns = safeStateNamespace(namespace);
  if (!ns) return null;
  const cleanSuffix = safeStateSuffix(suffix);
  if (cleanSuffix === null) return null;
  const base = 's' + decision.shardId + ':g' + decision.guildId + ':' + ns;
  return cleanSuffix ? base + ':' + cleanSuffix : base;
}

export function parseShardPartitionKey(key: string): ParsedShardPartitionKey | null {
  const match = SHARD_STATE_KEY_RE.exec(String(key ?? ''));
  if (!match) return null;
  const shardId = Number(match[1]);
  const guildId = match[2] ?? '';
  const namespace = match[3] ?? '';
  if (!Number.isInteger(shardId) || shardId < 0 || !guildId || !namespace) return null;
  return { shardId, guildId, namespace, suffix: match[4] ?? null };
}

/** En multi-shard, seul le processus possedant le shard 0 execute les balayages globaux uniques. */
export function isShardCoordinator(plan: ShardPlan): boolean {
  if (plan.mode === 'single' || normalizedShardCount(plan) === 1) return true;
  return Array.isArray(plan.shardIds) && plan.shardIds.includes(0);
}

export function filterOwnedGuildItems<T>(items: readonly T[], plan: ShardPlan, guildOf: (item: T) => string): T[] {
  const guard = new ShardIsolationGuard(plan);
  const owned: T[] = [];
  for (const item of items) if (guard.shouldHandleGuild(guildOf(item))) owned.push(item);
  return owned;
}

/** Petite carte bornee et partitionnee par shard et guild, pour les etats memoires P0. */
export class ShardedStateMap<V> {
  private readonly entries = new Map<string, { guildId: string; shardId: number; value: V }>();
  private readonly plan: ShardPlan;
  private readonly namespace: string;
  private readonly maxEntries: number;

  constructor(plan: ShardPlan, namespace: string, maxEntries = 5000) {
    this.plan = plan;
    const ns = safeStateNamespace(namespace);
    if (!ns) throw new Error('Namespace de state sharding invalide');
    this.namespace = ns;
    const max = Math.floor(Number(maxEntries));
    this.maxEntries = Number.isFinite(max) && max > 0 ? Math.min(max, 100_000) : 1;
  }

  get size(): number {
    return this.entries.size;
  }

  get limit(): number {
    return this.maxEntries;
  }

  private keyFor(guildId: string, suffix?: string): string | null {
    return buildShardPartitionKey(guildId, this.plan, this.namespace, suffix);
  }

  set(guildId: string, value: V, suffix?: string): boolean {
    const decision = shardOwnershipForGuild(guildId, this.plan);
    const key = this.keyFor(guildId, suffix);
    if (!decision.owned || decision.shardId === null || !key) return false;
    if (this.entries.has(key)) this.entries.delete(key);
    while (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
    this.entries.set(key, { guildId: decision.guildId, shardId: decision.shardId, value });
    return true;
  }

  get(guildId: string, suffix?: string): V | undefined {
    const key = this.keyFor(guildId, suffix);
    if (!key) return undefined;
    return this.entries.get(key)?.value;
  }

  has(guildId: string, suffix?: string): boolean {
    const key = this.keyFor(guildId, suffix);
    return key ? this.entries.has(key) : false;
  }

  delete(guildId: string, suffix?: string): boolean {
    const key = this.keyFor(guildId, suffix);
    return key ? this.entries.delete(key) : false;
  }

  clear(): void {
    this.entries.clear();
  }

  snapshot(): ShardStateSnapshot {
    return { name: this.namespace, maxEntries: this.maxEntries, keys: [...this.entries.keys()] };
  }
}

export function checkShardStateCoherence(plan: ShardPlan, snapshots: readonly ShardStateSnapshot[]): ShardStateCoherenceReport {
  const states: ShardStateAuditEntry[] = [];
  let totalEntries = 0;
  let totalOverflow = 0;
  let totalInvalidKeys = 0;
  let totalForeignKeys = 0;
  let totalSecretLikeKeys = 0;
  for (const snapshot of snapshots) {
    const maxEntries = Math.max(1, Math.floor(Number(snapshot.maxEntries) || 1));
    let seen = 0;
    let invalidKeys = 0;
    let foreignKeys = 0;
    let secretLikeKeys = 0;
    for (const key of snapshot.keys) {
      if (seen > maxEntries) break;
      seen += 1;
      const raw = String(key ?? '');
      if (SECRET_LIKE_RE.test(raw)) secretLikeKeys += 1;
      const parsed = parseShardPartitionKey(raw);
      if (!parsed) {
        invalidKeys += 1;
        continue;
      }
      const decision = shardOwnershipForGuild(parsed.guildId, plan);
      if (!decision.owned || decision.shardId === null || decision.shardId !== parsed.shardId) foreignKeys += 1;
    }
    const overflow = seen > maxEntries;
    const ok = !overflow && invalidKeys === 0 && foreignKeys === 0 && secretLikeKeys === 0;
    const name = safeStateNamespace(snapshot.name) ?? 'state';
    states.push({ name, count: seen, maxEntries, invalidKeys, foreignKeys, secretLikeKeys, overflow, ok });
    totalEntries += seen;
    if (overflow) totalOverflow += 1;
    totalInvalidKeys += invalidKeys;
    totalForeignKeys += foreignKeys;
    totalSecretLikeKeys += secretLikeKeys;
  }
  return {
    ok: states.every((s) => s.ok),
    states,
    totalEntries,
    totalOverflow,
    totalInvalidKeys,
    totalForeignKeys,
    totalSecretLikeKeys,
  };
}
