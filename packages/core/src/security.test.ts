import { describe, expect, it } from 'vitest';
import {
  PermissionDeniedError,
  assertPermissions,
  canAttemptReconnect,
  fingerprintAccessKey,
  hasPermission,
  managerHealthPayload,
  managerState,
  missingPermissions,
  nextReconnectDelayMs,
  permissionMatches,
  revokeAccessKey,
  verifyAccessKey,
  type AccessKeyRecord,
} from './security';

const record = (): AccessKeyRecord => ({
  id: 'key-1',
  fingerprint: fingerprintAccessKey('nomite-secret-key'),
  scopes: ['manager.read', 'tickets.*'],
  createdAt: '2026-12-19T00:00:00.000Z',
  expiresAt: '2027-01-01T00:00:00.000Z',
});

describe('sécurité — permissions', () => {
  it('gère les scopes exacts, préfixes et joker global', () => {
    expect(permissionMatches('tickets.manage', 'tickets.manage')).toBe(true);
    expect(permissionMatches('tickets.*', 'tickets.manage')).toBe(true);
    expect(permissionMatches('tickets.*', 'logs.read')).toBe(false);
    expect(permissionMatches('*', 'anything')).toBe(true);
    expect(permissionMatches('', 'x')).toBe(false);
  });
  it('liste les permissions manquantes et lève une erreur typée', () => {
    expect(hasPermission(['logs.read'], 'logs.read')).toBe(true);
    expect(missingPermissions(['logs.read'], ['logs.read', 'tickets.open'])).toEqual(['tickets.open']);
    expect(() => assertPermissions(['logs.read'], ['tickets.open'])).toThrow(PermissionDeniedError);
    try {
      assertPermissions(['logs.read'], ['tickets.open']);
    } catch (err) {
      expect((err as PermissionDeniedError).missing).toEqual(['tickets.open']);
    }
  });
});

describe('sécurité — clés révocables', () => {
  it('vérifie l’empreinte sans jamais stocker la clé brute', () => {
    const r = record();
    expect(r.fingerprint).toHaveLength(64);
    expect(r.fingerprint).not.toContain('nomite-secret-key');
    expect(verifyAccessKey(r, 'nomite-secret-key', ['manager.read'])).toEqual({ ok: true, keyId: 'key-1' });
    expect(verifyAccessKey(r, 'mauvaise-cle')).toEqual({ ok: false, reason: 'empreinte invalide' });
    expect(verifyAccessKey(null, 'nomite-secret-key')).toEqual({ ok: false, reason: 'empreinte invalide' });
  });
  it('refuse une clé sans le scope demandé', () => {
    const out = verifyAccessKey(record(), 'nomite-secret-key', ['logs.write']);
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.missing).toEqual(['logs.write']);
  });
  it('refuse une clé expirée ou révoquée', () => {
    expect(verifyAccessKey(record(), 'nomite-secret-key', [], Date.parse('2028-01-01T00:00:00Z'))).toEqual({ ok: false, reason: 'clé expirée' });
    const revoked = revokeAccessKey(record(), 'fuite signalée', new Date('2026-12-19T12:00:00Z'));
    expect(revoked.revokedAt).toBe('2026-12-19T12:00:00.000Z');
    expect(revoked.revokedReason).toBe('fuite signalée');
    expect(verifyAccessKey(revoked, 'nomite-secret-key')).toEqual({ ok: false, reason: 'clé révoquée' });
  });
});

describe('manager — santé et reconnexion', () => {
  it('classe les états du manager', () => {
    expect(managerState({ connected: true, guilds: 2, pingMs: 100 })).toBe('ok');
    expect(managerState({ connected: true, guilds: 2, pingMs: 100, cutModules: 1 })).toBe('degraded');
    expect(managerState({ connected: false, guilds: 0, pingMs: -1, attempts: 2 })).toBe('reconnecting');
    expect(managerState({ connected: false, guilds: 0, pingMs: -1, tokenRevoked: true })).toBe('revoked');
  });
  it('produit un payload de health exploitable par l’app web', () => {
    const p = managerHealthPayload({ connected: true, guilds: 2, pingMs: 80 }, 0);
    expect(p.ok).toBe(true);
    expect(p.state).toBe('ok');
    expect(p.reconnectRequired).toBe(false);
    const down = managerHealthPayload({ connected: false, guilds: 0, pingMs: -1, attempts: 3 }, 0);
    expect(down.ok).toBe(false);
    expect(down.reconnectRequired).toBe(true);
  });
  it('borne les tentatives et applique un backoff exponentiel avec jitter', () => {
    expect(canAttemptReconnect({ attempts: 2 })).toBe(true);
    expect(canAttemptReconnect({ attempts: 10 })).toBe(false);
    expect(canAttemptReconnect({ attempts: 0, tokenRevoked: true })).toBe(false);
    expect(nextReconnectDelayMs(1, { random: () => 0.5, jitterRatio: 0.2 })).toBe(1000);
    expect(nextReconnectDelayMs(3, { random: () => 0.5, jitterRatio: 0.2 })).toBe(4000);
    expect(nextReconnectDelayMs(20, { random: () => 0.5 })).toBe(60000);
  });
});
