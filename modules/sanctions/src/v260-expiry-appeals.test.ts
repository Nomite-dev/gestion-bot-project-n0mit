import { describe, expect, it, vi } from 'vitest';
import { formatCaseNumber } from './casier';
import { reconcileExpiredSanctions } from './expiry';
import { canTransitionAppeal, normalizeCaseNumber, openAppeal, reviewAppeal, type AppealDbLike } from './appeals';

describe('V2-60 — numérotation de cas et rattrapage des expirations', () => {
  it('formate et normalise les numéros de cas par serveur', () => {
    expect(formatCaseNumber(1)).toBe('#1');
    expect(formatCaseNumber(42)).toBe('#42');
    expect(formatCaseNumber(null)).toBe('#?');
    expect(normalizeCaseNumber('#12')).toBe(12);
    expect(normalizeCaseNumber(' 7 ')).toBe(7);
    expect(normalizeCaseNumber('0')).toBe(0);
    expect(normalizeCaseNumber('abc')).toBe(0);
  });

  it('lève le bannissement temporaire échu avant de marquer le cas EXPIRED', async () => {
    const updates: any[] = [];
    const removed: string[] = [];
    const prisma = {
      sanction: {
        findMany: async () => [{ id: 's1', botId: 'b1', guildId: 'g1', userId: 'u1', type: 'ban', status: 'APPLIED', expiresAt: new Date(1000) }],
        updateMany: async (args: any) => { updates.push(args); return { count: 1 }; },
      },
    };
    const client = {
      guilds: { cache: { get: (id: string) => id === 'g1' ? { bans: { fetch: async () => ({ user: { id: 'u1' } }), remove: async (uid: string) => { removed.push(uid); } } } : undefined } },
    };
    const result = await reconcileExpiredSanctions({ prisma: prisma as any, client: client as any, botId: 'b1', now: 5000 });
    expect(removed).toEqual(['u1']);
    expect(result.unbanned).toBe(1);
    expect(result.expired).toBe(2);
    expect(updates[0].data).toEqual({ status: 'EXPIRED' });
    expect(updates[1].where.type).toEqual({ not: 'ban' });
  });

  it('diffère un bannissement si le serveur n’est pas encore en cache au démarrage', async () => {
    const updateMany = vi.fn(async (_args?: any) => ({ count: 0 }));
    const prisma = { sanction: { findMany: async () => [{ id: 's1', botId: 'b1', guildId: 'g1', userId: 'u1', type: 'ban', status: 'APPLIED', expiresAt: new Date(1000) }], updateMany } };
    const client = { guilds: { cache: { get: () => undefined } } };
    const result = await reconcileExpiredSanctions({ prisma: prisma as any, client: client as any, botId: 'b1', now: 5000 });
    expect(result.deferred).toBe(1);
    expect(result.unbanned).toBe(0);
    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(updateMany.mock.calls[0]?.[0]).toMatchObject({ where: { type: { not: 'ban' } } });
  });
});

describe('V2-60 — socle de recours lié au numéro de cas', () => {
  function fakeDb() {
    const sanctions: any[] = [{ id: 's1', botId: 'b1', guildId: 'g1', caseNumber: 7, userId: 'u1', type: 'ban', status: 'APPLIED' }];
    const appeals: any[] = [];
    const db: AppealDbLike = {
      sanction: {
        findFirst: async (args: any) => {
          const w = args.where ?? {};
          return sanctions.find((s) => (w.id ? s.id === w.id : s.botId === w.botId && s.guildId === w.guildId && s.caseNumber === w.caseNumber)) ?? null;
        },
        update: async (args: any) => { const s = sanctions.find((x) => x.id === args.where.id)!; Object.assign(s, args.data); return s; },
      },
      sanctionAppeal: {
        findFirst: async (args: any) => {
          const w = args.where ?? {};
          return appeals.find((a) => Object.entries(w).every(([k, v]) => (a as any)[k] === v)) ?? null;
        },
        findMany: async () => appeals.slice(),
        create: async (args: any) => { const row = { id: 'a' + (appeals.length + 1), createdAt: new Date(), reviewedAt: null, ...args.data }; appeals.push(row); return row; },
        update: async (args: any) => { const a = appeals.find((x) => x.id === args.where.id)!; Object.assign(a, args.data); return a; },
      },
    };
    return { db, sanctions, appeals };
  }

  it('ouvre un recours pour le bon membre sur le cas #7 et bloque doublon ou tiers', async () => {
    const { db } = fakeDb();
    const ok = await openAppeal({ botId: 'b1', guildId: 'g1', caseNumber: '#7', userId: 'u1', reason: 'Erreur de preuve' }, db);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.appeal).toMatchObject({ caseNumber: 7, sanctionId: 's1', status: 'OPEN', userId: 'u1' });
    const dup = await openAppeal({ botId: 'b1', guildId: 'g1', caseNumber: 7, userId: 'u1', reason: 'Encore' }, db);
    expect(dup).toMatchObject({ ok: false, code: 'already_open' });
    const other = await openAppeal({ botId: 'b1', guildId: 'g1', caseNumber: 7, userId: 'u2', reason: 'Pas moi' }, db);
    expect(other).toMatchObject({ ok: false, code: 'not_owner' });
    const missing = await openAppeal({ botId: 'b1', guildId: 'g1', caseNumber: 99, userId: 'u1', reason: 'X' }, db);
    expect(missing).toMatchObject({ ok: false, code: 'not_found' });
  });

  it('accepte un recours et révoque la sanction, puis interdit une seconde transition', async () => {
    const { db, sanctions } = fakeDb();
    await openAppeal({ botId: 'b1', guildId: 'g1', caseNumber: 7, userId: 'u1', reason: 'Erreur' }, db);
    expect(canTransitionAppeal('OPEN', 'ACCEPTED')).toBe(true);
    expect(canTransitionAppeal('ACCEPTED', 'REFUSED')).toBe(false);
    const reviewed = await reviewAppeal({ botId: 'b1', guildId: 'g1', caseNumber: 7, reviewerId: 'mod1', decision: 'ACCEPTED', note: 'Preuve insuffisante' }, db);
    expect(reviewed.ok).toBe(true);
    if (reviewed.ok) {
      expect(reviewed.appeal).toMatchObject({ status: 'ACCEPTED', reviewerId: 'mod1' });
      expect(reviewed.sanction.status).toBe('REVOKED');
    }
    expect(sanctions[0]!.status).toBe('REVOKED');
    expect(sanctions[0]!.revokedAt).toBeInstanceOf(Date);
    const again = await reviewAppeal({ botId: 'b1', guildId: 'g1', caseNumber: 7, reviewerId: 'mod1', decision: 'REFUSED' }, db);
    expect(again).toMatchObject({ ok: false, code: 'not_found' });
  });
});
