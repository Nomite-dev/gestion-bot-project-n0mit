import { describe, expect, it } from 'vitest';
import { LogLoopGuard } from './guard';
import { decideLog } from './policy';
import { clampLogRetentionDays, LOG_PURGE_MAX_DELETE, planLogPurge, purgeOldLogMessages, type PurgeableLogMessage } from './retention';
import type { LogGate } from './types';

const gate = (over: Partial<LogGate> = {}): LogGate => ({
  on: true,
  flags: { messages: true, members: true, salons: true, moderation: true },
  logChannelId: '100',
  channels: { moderation: '201', messages: '202', members: '203', vocal: '204' },
  ...over,
});

describe('V2-61 — journaux multi-salons par catégorie', () => {
  it('route chaque catégorie vers son salon dédié puis vers le salon général', () => {
    expect(decideLog(gate(), 'moderation')).toEqual({ log: true, channelId: '201' });
    expect(decideLog(gate(), 'messages')).toEqual({ log: true, channelId: '202' });
    expect(decideLog(gate(), 'members')).toEqual({ log: true, channelId: '203' });
    expect(decideLog(gate(), 'members', { category: 'vocal' })).toEqual({ log: true, channelId: '204' });
    expect(decideLog(gate({ channels: { moderation: '201' } }), 'members')).toEqual({ log: true, channelId: '100' });
    expect(decideLog(gate({ logChannelId: null, channels: { vocal: '204' } }), 'moderation')).toEqual({ log: false, reason: 'no-log-channel' });
  });

  it('bloque toute boucle lorsqu’un événement de message provient d’un salon de journal', () => {
    expect(decideLog(gate(), 'messages', { channels: ['202'] })).toEqual({ log: false, reason: 'log-channel-loop' });
    expect(decideLog(gate(), 'messages', { channels: ['100'] })).toEqual({ log: false, reason: 'log-channel-loop' });
    expect(decideLog(gate(), 'messages', { channels: ['555'] })).toEqual({ log: true, channelId: '202' });
  });

  it('mémorise les messages de journal et oublie les entrées expirées', () => {
    const guard = new LogLoopGuard(1_000);
    guard.record('g1', 'm1', 'logs', 100);
    expect(guard.isJournalMessage('g1', 'm1', 200)).toBe(true);
    expect(guard.isJournalChannel('g1', 'logs')).toBe(true);
    expect(guard.isJournalMessage('g1', 'm1', 2_000)).toBe(false);
    guard.record('g1', 'm2', 'logs', 100);
    guard.prune(5_000);
    expect(guard.isJournalMessage('g1', 'm2', 5_001)).toBe(false);
  });

  it('borne la rétention entre 7 et 365 jours', () => {
    expect(clampLogRetentionDays(1)).toBe(7);
    expect(clampLogRetentionDays(90)).toBe(90);
    expect(clampLogRetentionDays(9999)).toBe(365);
    expect(clampLogRetentionDays('abc')).toBe(90);
  });

  it('planifie une purge bornée en excluant les messages épinglés ou récents', () => {
    const now = 100 * 24 * 60 * 60 * 1000;
    const day = 24 * 60 * 60 * 1000;
    const make = (id: string, ageDays: number, pinned = false): PurgeableLogMessage => ({ id, createdTimestamp: now - ageDays * day, pinned, delete: async () => {} });
    const messages = [make('old1', 120), make('old2', 110), make('new', 10), make('pin', 200, true)];
    const plan = planLogPurge(messages, { now, retentionDays: 90, maxDelete: 1 });
    expect(plan.retentionDays).toBe(90);
    expect(plan.pinned).toBe(1);
    expect(plan.messages.map((m) => m.id)).toEqual(['old1']);
    expect(plan.truncated).toBe(true);
    expect(plan.kept).toBe(3);
    expect(LOG_PURGE_MAX_DELETE).toBe(100);
  });

  it('supprime réellement les messages sélectionnés et compte les échecs sans dépasser la borne', async () => {
    const now = 100 * 24 * 60 * 60 * 1000;
    const day = 24 * 60 * 60 * 1000;
    const deleted: string[] = [];
    const items: PurgeableLogMessage[] = [
      { id: 'a', createdTimestamp: now - 100 * day, delete: async () => { deleted.push('a'); } },
      { id: 'b', createdTimestamp: now - 99 * day, delete: async () => { throw new Error('refus'); } },
      { id: 'c', createdTimestamp: now - 1 * day, delete: async () => { deleted.push('c'); } },
    ];
    const channel = { messages: { fetch: async ({ limit }: { limit: number }) => { expect(limit).toBeLessThanOrEqual(200); return new Map(items.map((m) => [m.id, m])); } } };
    const result = await purgeOldLogMessages({ channel, channelId: '202', now, retentionDays: 90, maxDelete: 5 });
    expect(result).toMatchObject({ channelId: '202', scanned: 3, deleted: 1, failed: 1, kept: 1, retentionDays: 90 });
    expect(deleted).toEqual(['a']);
  });
});
