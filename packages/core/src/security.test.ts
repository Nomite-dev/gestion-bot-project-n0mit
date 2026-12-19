import { describe, expect, it } from 'vitest';
import {
  PermissionDeniedError,
  applyRateLimit,
  assertPermissions,
  canAttemptReconnect,
  fingerprintAccessKey,
  hasPermission,
  isHeartbeatDue,
  managerHealthPayload,
  managerState,
  managerWsHeartbeat,
  managerWsHeartbeatAck,
  managerWsHello,
  missingPermissions,
  nextReconnectDelayMs,
  permissionMatches,
  planManagerWsReconnect,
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

describe('sécurité — rate-limit', () => {
  it('autorise une rafale puis bloque avec retryAfter', () => {
    const rule = { limit: 2, windowMs: 1000 };
    const first = applyRateLimit(null, rule, 0);
    expect(first.allowed).toBe(true);
    expect(first.remaining).toBe(1);
    const second = applyRateLimit(first.bucket, rule, 100);
    expect(second.allowed).toBe(true);
    expect(second.remaining).toBe(0);
    const blocked = applyRateLimit(second.bucket, rule, 200);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBe(800);
  });
  it('réinitialise le compteur à la fin de la fenêtre', () => {
    const rule = { limit: 1, windowMs: 500 };
    const first = applyRateLimit(null, rule, 0);
    expect(applyRateLimit(first.bucket, rule, 499).allowed).toBe(false);
    const reset = applyRateLimit(first.bucket, rule, 500);
    expect(reset.allowed).toBe(true);
    expect(reset.bucket.count).toBe(1);
  });
});

describe('manager — contrat WebSocket et heartbeat', () => {
  it('détecte un heartbeat manquant ou trop ancien', () => {
    const now = Date.parse('2026-12-20T00:00:00Z');
    expect(isHeartbeatDue(null, now)).toBe(true);
    expect(isHeartbeatDue('2026-12-19T23:59:50Z', now)).toBe(false);
    expect(isHeartbeatDue('2026-12-19T23:59:15Z', now)).toBe(true);
  });
  it('construit hello, heartbeat et accusé de réception', () => {
    const hello = managerWsHello('bot', 4, 0);
    expect(hello).toEqual({ type: 'hello', protocol: 1, role: 'bot', lastSeq: 4, sentAt: '1970-01-01T00:00:00.000Z' });
    const beat = managerWsHeartbeat(7, 1000);
    expect(beat.type).toBe('heartbeat');
    expect(beat.seq).toBe(7);
    expect(managerWsHeartbeatAck(beat, 2000)).toEqual({ type: 'heartbeat_ack', protocol: 1, seq: 7, receivedAt: '1970-01-01T00:00:02.000Z' });
  });
  it('planifie une reconnexion sauf jeton révoqué ou épuisement', () => {
    const plan = planManagerWsReconnect({ attempt: 2, random: () => 0.5, jitterRatio: 0 });
    expect(plan.canRetry).toBe(true);
    expect(plan.delayMs).toBe(2000);
    expect(planManagerWsReconnect({ attempt: 1, tokenRevoked: true }).canRetry).toBe(false);
    expect(planManagerWsReconnect({ attempt: 1, closeCode: 4403 }).canRetry).toBe(false);
    expect(planManagerWsReconnect({ attempt: 10, maxAttempts: 10 }).canRetry).toBe(false);
  });
});
