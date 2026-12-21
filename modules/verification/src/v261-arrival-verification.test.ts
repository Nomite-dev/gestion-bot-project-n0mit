import { describe, expect, it } from 'vitest';
import {
  buildArrivalCustomId,
  VERIFICATION_COMMAND_NAME,
  clampVerificationTimeoutMinutes,
  createArrivalVerification,
  parseArrivalCustomId,
  sweepArrivalVerifications,
  verifyArrival,
  type ArrivalVerificationDb,
  type ArrivalVerificationRow,
  type ArrivalVerificationSettings,
} from './core';

function fakeDb(rows: ArrivalVerificationRow[] = []) {
  let seq = rows.length;
  const db: ArrivalVerificationDb = {
    arrivalVerification: {
      upsert: async ({ where, update, create }: any) => {
        const key = where.botId_guildId_userId;
        const existing = rows.find((r) => r.botId === key.botId && r.guildId === key.guildId && r.userId === key.userId);
        if (existing) {
          Object.assign(existing, update);
          return existing;
        }
        const row: ArrivalVerificationRow = { id: 'v' + (++seq), messageId: null, verifiedAt: null, createdAt: new Date(), updatedAt: new Date(), ...create };
        rows.push(row);
        return row;
      },
      findUnique: async ({ where }: any) => rows.find((r) => r.id === where.id) ?? null,
      findMany: async ({ where }: any) => rows.filter((r) => r.botId === where.botId && r.status === where.status && r.expiresAt.getTime() <= where.expiresAt.lte.getTime()),
      update: async ({ where, data }: any) => {
        const row = rows.find((r) => r.id === where.id)!;
        Object.assign(row, data);
        return row;
      },
    },
  };
  return { db, rows };
}

const settings: ArrivalVerificationSettings = {
  enabled: true,
  mode: 'temp_role',
  channelId: 'c1',
  tempRoleId: 'r-temp',
  verifiedRoleId: 'r-ok',
  timeoutMinutes: 30,
  kickOnTimeout: false,
};

describe('V2-61 — vérification à l’arrivée persistante', () => {
  it('utilise une commande dédiée sans collision avec /verification du bot', () => {
    expect(VERIFICATION_COMMAND_NAME).toBe('verification-arrivee');
    expect(VERIFICATION_COMMAND_NAME).not.toBe('verification');
    expect(VERIFICATION_COMMAND_NAME).toMatch(/^[a-z0-9-]{1,32}$/);
  });
  it('borne le délai et construit un customId persistant analysable', () => {
    expect(clampVerificationTimeoutMinutes(1)).toBe(5);
    expect(clampVerificationTimeoutMinutes(99999)).toBe(10080);
    expect(clampVerificationTimeoutMinutes('x')).toBe(60);
    const id = buildArrivalCustomId('abc');
    expect(id).toBe('verify:arrival:abc');
    expect(parseArrivalCustomId(id)).toBe('abc');
    expect(parseArrivalCustomId('verify:arrival:')).toBeNull();
    expect(parseArrivalCustomId('autre')).toBeNull();
  });

  it('persiste une vérification PENDING et remplace une ancienne entrée du même membre', async () => {
    const { db, rows } = fakeDb();
    const now = 1_000_000;
    const first = await createArrivalVerification({ db, botId: 'b1', guildId: 'g1', userId: 'u1', settings, now });
    expect(first).toMatchObject({ status: 'PENDING', mode: 'temp_role', tempRoleId: 'r-temp', verifiedRoleId: 'r-ok' });
    expect(first.expiresAt.getTime()).toBe(now + 30 * 60_000);
    const second = await createArrivalVerification({ db, botId: 'b1', guildId: 'g1', userId: 'u1', settings: { ...settings, mode: 'button' }, now: now + 10 });
    expect(rows).toHaveLength(1);
    expect(second.id).toBe(first.id);
    expect(second.mode).toBe('button');
    expect(second.expiresAt.getTime()).toBe(now + 10 + 30 * 60_000);
  });

  it('valide le bon membre, retire le rôle temporaire et attribue le rôle vérifié', async () => {
    const { db, rows } = fakeDb();
    const now = 1_000_000;
    const row = await createArrivalVerification({ db, botId: 'b1', guildId: 'g1', userId: 'u1', settings, now });
    const calls: string[] = [];
    const badUser = await verifyArrival({ db, verificationId: row.id, userId: 'u2', now: now + 1000 });
    expect(badUser).toMatchObject({ ok: false, code: 'not_owner' });
    const ok = await verifyArrival({
      db, verificationId: row.id, userId: 'u1', now: now + 1000,
      effects: {
        removeTempRole: (roleId) => { calls.push('remove:' + roleId); },
        addVerifiedRole: (roleId) => { calls.push('add:' + roleId); },
      },
    });
    expect(ok.ok).toBe(true);
    expect(calls).toEqual(['remove:r-temp', 'add:r-ok']);
    expect(rows[0]!.status).toBe('VERIFIED');
    expect(rows[0]!.verifiedAt).toBeInstanceOf(Date);
    expect(await verifyArrival({ db, verificationId: row.id, userId: 'u1', now: now + 2000 })).toMatchObject({ ok: false, code: 'already_processed' });
  });

  it('refuse un bouton expiré sans appliquer de rôle', async () => {
    const { db, rows } = fakeDb();
    const now = 1_000_000;
    const row = await createArrivalVerification({ db, botId: 'b1', guildId: 'g1', userId: 'u1', settings, now });
    let touched = false;
    const out = await verifyArrival({ db, verificationId: row.id, userId: 'u1', now: now + 31 * 60_000, effects: { addVerifiedRole: () => { touched = true; } } });
    expect(out).toMatchObject({ ok: false, code: 'expired' });
    expect(touched).toBe(false);
    expect(rows[0]!.status).toBe('EXPIRED');
  });

  it('rattrape les expirations : retire le rôle, expulse si demandé, diffère si serveur absent et conserve un échec', async () => {
    const now = 1_000_000;
    const base: ArrivalVerificationRow = {
      id: 'v1', botId: 'b1', guildId: 'g1', userId: 'u1', mode: 'temp_role', status: 'PENDING',
      channelId: 'c1', messageId: null, tempRoleId: 'r-temp', verifiedRoleId: 'r-ok', kickOnTimeout: false,
      expiresAt: new Date(now - 1000), verifiedAt: null,
    };
    const rows: ArrivalVerificationRow[] = [
      { ...base, id: 'v1', userId: 'u1' },
      { ...base, id: 'v2', userId: 'u2', kickOnTimeout: true },
      { ...base, id: 'v3', userId: 'u3', guildId: 'missing' },
      { ...base, id: 'v4', userId: 'u4' },
    ];
    const { db } = fakeDb(rows);
    const removed: string[] = [];
    const kicked: string[] = [];
    const member = (uid: string) => ({
      roles: { remove: async (rid: string) => { if (uid === 'u4') throw new Error('hiérarchie'); removed.push(uid + ':' + rid); } },
      kick: async () => { kicked.push(uid); },
    });
    const guilds = { cache: { get: (id: string) => id === 'g1' ? { members: { fetch: async (uid: string) => member(uid) } } : undefined } };
    const result = await sweepArrivalVerifications({ db, guilds, botId: 'b1', now });
    expect(result).toEqual({ expired: 1, kicked: 1, deferred: 1, failed: 1 });
    expect(removed).toContain('u1:r-temp');
    expect(kicked).toEqual(['u2']);
    expect(rows.find((r) => r.id === 'v1')!.status).toBe('EXPIRED');
    expect(rows.find((r) => r.id === 'v2')!.status).toBe('KICKED');
    expect(rows.find((r) => r.id === 'v3')!.status).toBe('PENDING');
    expect(rows.find((r) => r.id === 'v4')!.status).toBe('PENDING');
  });
});
