import { describe, expect, it } from 'vitest';
import { buildShardPlan, createShardIsolationGuard, recommendedShardCount, shardIdForGuild, shardIdForGuildInPlan, shardOwnershipForGuild, ShardIsolationGuard } from './sharding';

describe('socle sharding V2-56', () => {
  it('recommande un shard sous 2500 serveurs puis environ 1000 par shard', () => {
    expect(recommendedShardCount(0)).toBe(1);
    expect(recommendedShardCount(2499)).toBe(1);
    expect(recommendedShardCount(2500)).toBe(3);
    expect(recommendedShardCount(5000)).toBe(5);
    expect(recommendedShardCount(-10)).toBe(1);
  });

  it('route une guild de facon stable vers un shard', () => {
    const guildId = '123456789012345678';
    expect(shardIdForGuild(guildId, 1)).toBe(0);
    const id = shardIdForGuild(guildId, 4);
    expect(id).toBeGreaterThanOrEqual(0);
    expect(id).toBeLessThan(4);
    expect(shardIdForGuild(guildId, 4)).toBe(id);
    expect(shardIdForGuild('invalid', 4)).toBe(0);
  });

  it('construit un plan single par defaut et lit les variables optionnelles', () => {
    expect(buildShardPlan({})).toEqual({ shardCount: 1, shardIds: [0], totalShards: 1, mode: 'single' });
    expect(buildShardPlan({ SHARD_COUNT: '4', SHARD_IDS: '3,1,1,9' })).toEqual({ shardCount: 4, shardIds: [1, 3], totalShards: 4, mode: 'sharded' });
    expect(buildShardPlan({ SHARD_COUNT: 'abc' }).mode).toBe('single');
  });

  it('routage dans un plan', () => {
    const plan = buildShardPlan({ SHARD_COUNT: '2', SHARD_IDS: '0,1' });
    expect(shardIdForGuildInPlan('123456789012345678', plan)).toBeLessThan(2);
  });
  it('isole les guildes par shard avec un garde-fou pur et sans exception', () => {
    const guildForShard = (n: number) => String(BigInt(n) << 22n);
    const plan = buildShardPlan({ SHARD_COUNT: '4', SHARD_IDS: '1,3' });
    const guard = new ShardIsolationGuard(plan);
    expect(shardOwnershipForGuild(guildForShard(1), plan)).toMatchObject({ shardId: 1, owned: true, reason: 'owned' });
    expect(shardOwnershipForGuild(guildForShard(2), plan)).toMatchObject({ shardId: 2, owned: false, reason: 'foreign-shard' });
    expect(shardOwnershipForGuild('pas-un-snowflake', plan)).toMatchObject({ shardId: null, owned: false, reason: 'invalid-guild' });
    expect(shardOwnershipForGuild('', plan).owned).toBe(false);
    expect(guard.shouldHandleGuild(guildForShard(1))).toBe(true);
    expect(guard.shouldHandleGuild(guildForShard(2))).toBe(false);
    expect(guard.filterOwnedGuilds([guildForShard(1), guildForShard(2), guildForShard(3)])).toEqual([guildForShard(1), guildForShard(3)]);
    let calls = 0;
    expect(guard.runIfOwned(guildForShard(2), () => { calls += 1; })).toBe(false);
    expect(guard.runIfOwned(guildForShard(1), () => { calls += 1; })).toBe(true);
    expect(calls).toBe(1);
  });

  it('laisse le mode single traiter toutes les guildes valides et construit le garde-fou depuis l environnement', () => {
    const single = new ShardIsolationGuard(buildShardPlan({}));
    const valid = '123456789012345678';
    expect(single.ownership(valid)).toEqual({ guildId: valid, shardId: 0, owned: true, reason: 'single' });
    expect(single.shouldHandleGuild('0')).toBe(true);
    expect(single.shouldHandleGuild('invalid')).toBe(false);
    const guard = createShardIsolationGuard({ SHARD_COUNT: '2', SHARD_IDS: '1' });
    expect(guard.ownership('0').owned).toBe(false);
    expect(guard.ownership(String(1n << 22n)).owned).toBe(true);
    const sansIds = buildShardPlan({ SHARD_COUNT: '3' });
    expect(new ShardIsolationGuard(sansIds).shouldHandleGuild('0')).toBe(true);
    expect(new ShardIsolationGuard(sansIds).shouldHandleGuild(String(1n << 22n))).toBe(false);
  });

});
