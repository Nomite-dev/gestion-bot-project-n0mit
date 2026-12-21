import { describe, expect, it } from 'vitest';
import { deleteMemberData, exportMemberData, parseGdprScope, purgeGuildData, runRetentionSweep, type GdprStore } from './gdpr';
import { RETENTION_INTERVAL_MS, RETENTION_POLICY_DAYS } from './data-retention';

const scope = { botId: 'bot-1', guildId: '123456789012345678', userId: '223456789012345678' };
const other = '323456789012345678';

describe('RGPD V2-56', () => {
  it('valide les identifiants de portee', () => {
    expect(parseGdprScope(scope)).toEqual(scope);
    expect(parseGdprScope({ ...scope, guildId: 'abc' })).toBeNull();
    expect(parseGdprScope({ ...scope, userId: '123' })).toBeNull();
    expect(parseGdprScope(null)).toBeNull();
    expect(parseGdprScope({ ...scope, botId: '' })).toBeNull();
  });

  it('exporte les donnees du membre et filtre tirages et sondages', async () => {
    const store: Record<string, any> = {
      sanction: { findMany: async () => [{ id: 's1', userId: scope.userId }] },
      sanctionNote: { findMany: async () => [{ id: 'n1' }] },
      sanctionAppeal: { findMany: async () => [{ id: 'ap1' }] },
      ticket: { findMany: async () => [{ id: 't1' }] },
      ticketEvent: { findMany: async () => [{ id: 'e1' }] },
      ticketTranscript: { findMany: async () => [{ id: 'tr1' }] },
      antiRaidIncident: { findMany: async () => [{ id: 'i1' }] },
      antiRaidAction: { findMany: async () => [{ id: 'a1' }] },
      xpGrant: { findMany: async () => [{ id: 'x1' }] },
      levelReward: { findMany: async () => [] },
      level: { findMany: async () => [{ id: 'l1' }] },
      economyInventoryItem: { findMany: async () => [] },
      economyAccount: { findMany: async () => [{ id: 'acc1' }] },
      economyLedgerEntry: { findMany: async () => [{ id: 'led1' }] },
      economyTransaction: { findMany: async () => [{ id: 'tx1' }] },
      giveaway: { findMany: async () => [
        { id: 'g1', hostId: scope.userId, entries: [scope.userId, other], winnerIds: [other] },
        { id: 'g2', hostId: other, entries: [other], winnerIds: [] },
      ] },
      pollRecord: { findMany: async () => [
        { id: 'p1', authorId: other, votes: { [scope.userId]: 1, [other]: 2 } },
        { id: 'p2', authorId: other, votes: { [other]: 2 } },
      ] },
      suggestion: { findMany: async () => [{ id: 'sg1' }] },
      tag: { findMany: async () => [] },
      automationDefinitionRecord: { findMany: async () => [] },
      auditLog: { findMany: async () => [{ id: 'al1' }] },
    };
    const out = await exportMemberData(store as unknown as GdprStore, scope, Date.UTC(2026, 11, 21));
    expect(out.generatedAt).toBe('2026-12-21T00:00:00.000Z');
    expect(out.scope).toEqual(scope);
    expect(out.counts.sanctions).toBe(1);
    expect(out.counts.sanctionAppeals).toBe(1);
    expect(out.counts.tickets).toBe(1);
    expect(out.counts.ticketTranscripts).toBe(1);
    expect(out.counts.giveaways).toBe(1);
    expect(out.counts.polls).toBe(1);
    expect(out.data.giveaways[0]!.id).toBe('g1');
    expect(out.data.polls[0]!.votes[scope.userId]).toBe(1);
  });

  it('supprime les donnees individuelles et anonymise les references', async () => {
    const updates: Array<[string, any]> = [];
    const store: Record<string, any> = {
      sanction: { findMany: async () => [{ id: 's1' }], deleteMany: async () => ({ count: 1 }), updateMany: async () => ({ count: 0 }) },
      sanctionNote: { deleteMany: async () => ({ count: 1 }) },
      sanctionAppeal: { deleteMany: async () => ({ count: 1 }), updateMany: async () => ({ count: 1 }) },
      ticket: { findMany: async () => [{ id: 't1' }], deleteMany: async () => ({ count: 1 }), updateMany: async () => ({ count: 1 }) },
      ticketEvent: { deleteMany: async () => ({ count: 2 }), updateMany: async () => ({ count: 1 }) },
      ticketTranscript: { deleteMany: async () => ({ count: 1 }) },
      antiRaidIncident: { findMany: async () => [{ id: 'i1' }] },
      antiRaidAction: { updateMany: async () => ({ count: 1 }) },
      giveaway: {
        findMany: async () => [
          { id: 'g1', hostId: scope.userId, entries: [scope.userId, other], winnerIds: [scope.userId] },
          { id: 'g2', hostId: other, entries: [other], winnerIds: [] },
        ],
        update: async (args: any) => { updates.push(['giveaway', args]); return {}; },
      },
      pollRecord: {
        findMany: async () => [
          { id: 'p1', authorId: scope.userId, votes: { [scope.userId]: 1, [other]: 2 } },
          { id: 'p2', authorId: other, votes: { [scope.userId]: 1, [other]: 2 } },
          { id: 'p3', authorId: other, votes: { [other]: 2 } },
        ],
        update: async (args: any) => { updates.push(['poll', args]); return {}; },
      },
      economyAccount: {
        findMany: async () => [{ id: 'acc1' }],
        update: async (args: any) => { updates.push(['account', args]); return {}; },
      },
      economyTransaction: { updateMany: async () => ({ count: 2 }) },
      suggestion: { deleteMany: async () => ({ count: 1 }), updateMany: async () => ({ count: 1 }) },
      tag: { deleteMany: async () => ({ count: 1 }) },
      automationDefinitionRecord: { updateMany: async () => ({ count: 1 }) },
      auditLog: { updateMany: async () => ({ count: 3 }) },
    };
    const out = await deleteMemberData(store as unknown as GdprStore, scope);
    expect(out.anonymizedLabel).toBe('membre-supprime');
    expect(out.counts.sanctionsDeleted).toBe(1);
    expect(out.counts.sanctionAppealsDeleted).toBe(1);
    expect(out.counts.sanctionAppealsAnonymized).toBe(1);
    expect(out.counts.ticketsClaimedAnonymized).toBe(1);
    expect(out.counts.ticketsDeleted).toBe(1);
    expect(out.counts.ticketTranscriptsDeleted).toBe(1);
    expect(out.counts.giveawaysAnonymized).toBe(1);
    expect(out.counts.pollsAnonymized).toBe(2);
    expect(out.counts.economyAccountsAnonymized).toBe(1);
    expect(out.counts.auditLogsAnonymized).toBe(3);
    const gUpdate = updates.find((u) => u[0] === 'giveaway')![1];
    expect(gUpdate.where.id).toBe('g1');
    expect(gUpdate.data.hostId).toBe('membre-supprime');
    expect(gUpdate.data.entries).toEqual([other]);
    expect(gUpdate.data.winnerIds).toEqual([]);
    const pollUpdates = updates.filter((u) => u[0] === 'poll').map((u) => u[1]);
    expect(pollUpdates).toHaveLength(2);
    expect(pollUpdates[0]!.data.authorId).toBe('membre-supprime');
    expect(pollUpdates[0]!.data.votes[scope.userId]).toBeUndefined();
    expect(pollUpdates[1]!.data.votes[scope.userId]).toBeUndefined();
    expect(updates.find((u) => u[0] === 'account')![1].data.ownerId).toBe('supprime:acc1');
    expect(JSON.stringify(updates)).not.toContain(scope.userId);
  });

  it('purge toutes les tables rattachees au serveur sur guildDelete', async () => {
    const tables = ['ticketTranscript','ticketEvent','ticket','ticketForm','sanctionNote','sanctionAppeal','sanction','guildCaseCounter','antiRaidAction','antiRaidIncident','xpGrant','levelReward','level','giveaway','pollRecord','reactionRole','suggestion','tag','economyLedgerEntry','economyTransaction','economyAccount','economyShopItem','economyInventoryItem','automationDefinitionRecord','arrivalVerification','guildExtensionState','guildConfig','guildSettings','moduleSettings','onboardingNotice'];
    const calls: Record<string, any> = {};
    const store: Record<string, any> = {};
    for (const table of tables) {
      store[table] = { deleteMany: async (args: any) => { calls[table] = args; return { count: 1 }; } };
    }
    const out = await purgeGuildData(store as unknown as GdprStore, { botId: scope.botId, guildId: scope.guildId });
    expect(Object.keys(out.counts)).toHaveLength(tables.length);
    expect(Object.values(out.counts).every((n) => n === 1)).toBe(true);
    expect(calls.ticket.where).toEqual({ botId: scope.botId, guildId: scope.guildId });
    expect(calls.ticketEvent.where.ticket).toEqual({ botId: scope.botId, guildId: scope.guildId });
    expect(calls.sanctionNote.where.sanction).toEqual({ botId: scope.botId, guildId: scope.guildId });
    expect(calls.sanctionAppeal.where).toEqual({ botId: scope.botId, guildId: scope.guildId });
    expect(calls.guildCaseCounter.where).toEqual({ botId: scope.botId, guildId: scope.guildId });
    expect(calls.antiRaidAction.where.incident).toEqual({ botId: scope.botId, guildId: scope.guildId });
    expect(calls.economyLedgerEntry.where.transaction).toEqual({ botId: scope.botId, guildId: scope.guildId });
    expect(calls.guildSettings.where).toEqual({ guildId: scope.guildId });
    expect(calls.moduleSettings.where).toEqual({ guildId: scope.guildId });
    expect(calls.onboardingNotice.where).toEqual({ guildId: scope.guildId });
  });

  it('applique les coupures de retention planifiees', async () => {
    const tables = ['botEvent','automationActionReceipt','xpGrant','antiRaidIncident','auditLog','giveaway','pollRecord','ticketEvent','ticketTranscript','economyTransaction','sanction','arrivalVerification'];
    const calls: Record<string, any> = {};
    const store: Record<string, any> = {};
    tables.forEach((table, i) => {
      store[table] = { deleteMany: async (args: any) => { calls[table] = args; return { count: i + 1 }; } };
    });
    const now = Date.UTC(2026, 11, 21);
    const out = await runRetentionSweep(store as unknown as GdprStore, now);
    expect(out.ranAt).toBe('2026-12-21T00:00:00.000Z');
    expect(RETENTION_INTERVAL_MS).toBe(6 * 60 * 60 * 1000);
    expect(Object.keys(out.counts).sort()).toEqual(Object.keys(RETENTION_POLICY_DAYS).sort());
    expect(Object.values(out.counts).reduce((a, b) => a + b, 0)).toBe(78);
    const day = 86400000;
    expect(calls.botEvent.where.createdAt.lt.getTime()).toBe(now - RETENTION_POLICY_DAYS.botEvents * day);
    expect(calls.auditLog.where.createdAt.lt.getTime()).toBe(now - RETENTION_POLICY_DAYS.auditLogs * day);
    expect(calls.antiRaidIncident.where.resolvedAt.lt.getTime()).toBe(now - RETENTION_POLICY_DAYS.antiRaidIncidents * day);
    expect(calls.giveaway.where.status.in).toEqual(['ended', 'cancelled']);
    expect(calls.giveaway.where.updatedAt.lt.getTime()).toBe(now - RETENTION_POLICY_DAYS.giveaways * day);
    expect(calls.ticketTranscript.where.expiresAt.lt.getTime()).toBe(now);
  });
});
