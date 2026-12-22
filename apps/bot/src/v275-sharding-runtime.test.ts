import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHANGELOG, VERSION } from './changelog';
import {
  buildShardPartitionKey,
  buildShardPlan,
  checkShardStateCoherence,
  filterOwnedGuildItems,
  isShardCoordinator,
  parseShardPartitionKey,
  ShardedStateMap,
  ShardIsolationGuard,
} from './sharding';
import { createVictorHugoPartnersRuntime, type PartnersClientLike } from './partners-vh-runtime';
import { MemoryPartnerChannelSettingsStore, processPartnerEvent, type PartnerEventTransport } from './partners-channels';
import { sweepExpiredTempRoles } from './moderation-expiry';
import { RaidState, SlidingCounter } from '../../../modules/antiraid/src/detector';
import type { PartnerEvent } from '../../../packages/victor-hugo-partners/src/index';

const ROOT = process.cwd();
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');
const guildForShard = (n: number) => String(BigInt(n) << 22n);
const g1 = guildForShard(1);
const g2 = guildForShard(2);
const g3 = guildForShard(3);
const sharded = buildShardPlan({ SHARD_COUNT: '4', SHARD_IDS: '1,3' });

function partnerEvent(id: number, type: PartnerEvent['type'], guildId: string): PartnerEvent {
  return { id, type, guild_id: guildId, ts: 1797700100 + id, link: { id, status: type === 'accepted' ? 'active' : 'pending', peer: { name: 'Partenaire' } } };
}

function fakeClient(overrides: Partial<PartnersClientLike> = {}): PartnersClientLike {
  return {
    putServer: vi.fn(async () => ({ ok: true })),
    getServer: vi.fn(async () => ({ ok: true })),
    deleteServer: vi.fn(async () => ({ ok: true })),
    lookup: vi.fn(async () => ({ ok: true })),
    createRequest: vi.fn(async () => ({ ok: true })),
    acceptRequest: vi.fn(async () => ({ ok: true })),
    refuseRequest: vi.fn(async () => ({ ok: true })),
    cancelRequest: vi.fn(async () => ({ ok: true })),
    endLink: vi.fn(async () => ({ ok: true })),
    listLinks: vi.fn(async () => ({ ok: true, links: [] })),
    getLink: vi.fn(async () => ({ ok: true })),
    getEvents: vi.fn(async () => ({ ok: true, last_id: 0, events: [] })),
    ...overrides,
  };
}

describe('V2-75 — sharding : branchements P0 et garde-fous d etat', () => {
  it('publie la version 0.3.11 dans l historique, la documentation et les branchements cibles', () => {
    expect(CHANGELOG.some((note) => note.version === '0.3.11')).toBe(true);
    expect(VERSION).toBe(CHANGELOG[0]?.version);
    expect(read('apps/bot/src/changelog.ts')).toContain("version: '0.3.11'");
    const note = read('docs/v2-75-sharding-branchements.md');
    expect(note).toContain('V2-75');
    expect(note).toContain('435 / 223 / 23');
    expect(note).toContain('aucune migration');
    expect(note).toContain('Écarts non testés en multi-process');
    const doc = read('docs/sharding.md');
    expect(doc).toContain('Branchements runtime livrés en V2-75');
    expect(doc).toContain('shardSkippedEvents');
    expect(doc).toContain('checkShardStateCoherence');
    expect(doc).toContain('ShardedStateMap');
    expect(doc).toContain('shard coordinateur');
    const bots = read('apps/bot/src/bots.ts');
    expect(bots).toContain('ShardedStateMap<number[]>');
    expect(bots).toContain('isShardCoordinator(self.shardPlan)');
    expect(bots).toContain('guard: self.shardGuard');
    expect(bots).toContain('guard: this.shardGuard');
    expect(bots).not.toContain('const spamCache = new Map');
  });

  it('partitionne les cles par shardId et guildId et filtre les guildes etrangeres', () => {
    const key = buildShardPartitionKey(g1, sharded, 'automod-spam', 'auteur1');
    expect(key).toBe('s1:g' + g1 + ':automod-spam:auteur1');
    expect(parseShardPartitionKey(key ?? '')).toEqual({ shardId: 1, guildId: g1, namespace: 'automod-spam', suffix: 'auteur1' });
    expect(buildShardPartitionKey(g2, sharded, 'automod-spam')).toBeNull();
    expect(buildShardPartitionKey('invalid', sharded, 'automod-spam')).toBeNull();
    expect(buildShardPartitionKey(g1, buildShardPlan({}), 'automod-spam', 'x')).toBe('s0:g' + g1 + ':automod-spam:x');
    expect(isShardCoordinator(buildShardPlan({}))).toBe(true);
    expect(isShardCoordinator(sharded)).toBe(false);
    expect(isShardCoordinator(buildShardPlan({ SHARD_COUNT: '4', SHARD_IDS: '0,2' }))).toBe(true);
    const items = [{ id: 'a', guildId: g1 }, { id: 'b', guildId: g2 }, { id: 'c', guildId: g3 }];
    expect(filterOwnedGuildItems(items, sharded, (item) => item.guildId).map((item) => item.id)).toEqual(['a', 'c']);
  });

  it('borne une ShardedStateMap, evite les fuites et refuse les guildes etrangeres', () => {
    const map = new ShardedStateMap<string[]>(sharded, 'automod-spam', 2);
    expect(map.set(g1, ['a'], 'u1')).toBe(true);
    expect(map.set(g3, ['b'], 'u1')).toBe(true);
    expect(map.set(g2, ['interdit'], 'u1')).toBe(false);
    expect(map.get(g2, 'u1')).toBeUndefined();
    expect(map.set(g3, ['c'], 'u2')).toBe(true);
    expect(map.size).toBe(2);
    expect(map.limit).toBe(2);
    expect(map.get(g1, 'u1')).toBeUndefined();
    expect(map.get(g3, 'u1')).toEqual(['b']);
    expect(map.get(g3, 'u2')).toEqual(['c']);
    const snapshot = map.snapshot();
    expect(snapshot.keys).toHaveLength(2);
    expect(Object.keys(snapshot).sort()).toEqual(['keys', 'maxEntries', 'name']);
    const report = checkShardStateCoherence(sharded, [snapshot]);
    expect(report.ok).toBe(true);
    expect(report.totalEntries).toBe(2);
  });

  it('verifie la coherence sans exposer de cle brute ni boucler sur une enumeration infinie', () => {
    const validA = 's1:g' + g1 + ':cache:a';
    const validB = 's1:g' + g1 + ':cache:b';
    const foreignWrongShard = 's2:g' + g1 + ':cache:x';
    const foreignNotOwned = 's2:g' + g2 + ':cache:y';
    const invalidSecret = 'pas-une-cle vhp_secret_test';
    const report = checkShardStateCoherence(sharded, [
      { name: 'cache', maxEntries: 1, keys: [validA, validB] },
      { name: 'bad', maxEntries: 3, keys: [foreignWrongShard, foreignNotOwned, invalidSecret] },
    ]);
    expect(report.ok).toBe(false);
    expect(report.totalOverflow).toBe(1);
    expect(report.totalInvalidKeys).toBe(1);
    expect(report.totalForeignKeys).toBe(2);
    expect(report.totalSecretLikeKeys).toBe(1);
    const json = JSON.stringify(report);
    expect(json).not.toContain('vhp_secret_test');
    expect(json).not.toContain(validA);
    expect(json).not.toContain(g1);
    let produced = 0;
    const infinite = {
      [Symbol.iterator]() {
        return { next() { produced += 1; return { value: 's1:g' + g1 + ':cache:k' + produced, done: false }; } };
      },
    };
    const bounded = checkShardStateCoherence(sharded, [{ name: 'infini', maxEntries: 3, keys: infinite }]);
    expect(bounded.ok).toBe(false);
    expect(bounded.states[0]?.overflow).toBe(true);
    expect(bounded.states[0]?.count).toBeLessThanOrEqual(4);
  });

  it('ignore les evenements partenariats d un shard etranger et compte les skips', async () => {
    const onEvent = vi.fn();
    const getEvents = vi.fn(async () => ({ ok: true, last_id: 2, events: [partnerEvent(1, 'request', g1), partnerEvent(2, 'accepted', g2)] }));
    const runtime = createVictorHugoPartnersRuntime({
      client: fakeClient({ getEvents }),
      store: { load: async () => 0, save: async () => {} },
      onEvent,
      pollWait: 0,
      shardGuard: new ShardIsolationGuard(sharded),
    });
    const summary = await runtime.pollOnce();
    expect(summary.processed).toBe(2);
    expect(onEvent).toHaveBeenCalledTimes(1);
    expect((onEvent.mock.calls[0]?.[0] as PartnerEvent | undefined)?.id).toBe(1);
    const status = runtime.status();
    expect(status.shardSkippedEvents).toBe(1);
    expect(status.byType).toEqual({ request: 1 });
    expect(status.pendingRequests).toBe(1);
    expect(status.activeLinks).toBe(0);
  });

  it('refuse processPartnerEvent et le balayage des roles temporaires sur une guilde etrangere', async () => {
    const transport: PartnerEventTransport = { send: vi.fn(async () => ({ id: '1' })), delete: vi.fn(async () => true) };
    const guard = new ShardIsolationGuard(sharded);
    const denied = await processPartnerEvent(partnerEvent(3, 'request', g2), {
      transport,
      store: new MemoryPartnerChannelSettingsStore({}),
      guard,
    });
    expect(denied).toEqual({ handled: false, action: 'ignored', reason: 'foreign-shard' });
    expect(transport.send).not.toHaveBeenCalled();

    const removed: string[] = [];
    const fakeGuild = {
      roles: { cache: { get: (roleId: string) => ({ id: roleId }) } },
      members: { fetch: async () => ({ roles: { remove: async (role: unknown) => { removed.push((role as { id: string }).id); } } }) },
    };
    const result = await sweepExpiredTempRoles({
      botId: 'b1',
      now: 5000,
      guilds: { cache: { get: () => fakeGuild } } as never,
      read: async () => [
        { guildId: g1, userId: '111111111111111111', roleId: 'r1', expiresAt: 1000 },
        { guildId: g2, userId: '222222222222222222', roleId: 'r2', expiresAt: 1000 },
      ],
      write: async () => {},
      guard,
    });
    expect(result).toEqual({ removed: 1, kept: 1, deferred: 0, failed: 0 });
    expect(removed).toEqual(['r1']);
  });

  it('borne les compteurs et modes raid anti-raid', () => {
    const counter = new SlidingCounter(60_000, 2);
    expect(counter.hit('a', 0)).toBe(1);
    expect(counter.hit('b', 1)).toBe(1);
    expect(counter.hit('c', 2)).toBe(1);
    expect(counter.hit('a', 3)).toBe(1);
    const raid = new RaidState(2);
    raid.start('a', 10_000, 0);
    raid.start('b', 10_000, 0);
    raid.start('c', 10_000, 0);
    expect(raid.active('a', 1)).toBe(false);
    expect(raid.active('c', 1)).toBe(true);
  });
});
