import { describe, expect, it } from 'vitest';
import { buildShardPlan, recommendedShardCount, shardIdForGuild, shardIdForGuildInPlan } from './sharding';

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
});
