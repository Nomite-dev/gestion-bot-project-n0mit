import { describe, expect, it } from 'vitest';
import {
  MANAGER_HTTP_RATE_LIMIT,
  MANAGER_LIVE_PROTOCOL,
  ManagerLiveSession,
  ManagerRateLimiter,
} from './manager-live';

describe('web — manager live (rate-limit, hello, heartbeat, ack, reconnexion)', () => {
  it('applique le rate-limit par clé et libère la fenêtre', () => {
    const limiter = new ManagerRateLimiter();
    const rule = { limit: 2, windowMs: 1000 };
    expect(limiter.check('ip-a', rule, 100).allowed).toBe(true);
    expect(limiter.check('ip-a', rule, 150).allowed).toBe(true);
    const blocked = limiter.check('ip-a', rule, 200);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBe(900);
    expect(limiter.check('ip-b', rule, 200).allowed).toBe(true);
    expect(limiter.check('ip-a', rule, 1100).allowed).toBe(true);
    expect(MANAGER_HTTP_RATE_LIMIT.limit).toBe(120);
  });

  it('ouvre une session avec hello puis acquitte les heartbeats', () => {
    const session = new ManagerLiveSession('bot', { now: () => 1000, intervalMs: 1000, graceMs: 0 });
    const opened = session.open(12, 1000);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.message).toMatchObject({ type: 'hello', protocol: MANAGER_LIVE_PROTOCOL, role: 'bot', lastSeq: 12 });
    const ack = session.handle({ type: 'heartbeat', protocol: 1, seq: 13, sentAt: '1970-01-01T00:00:01.000Z' }, 2000);
    expect(ack.ok).toBe(true);
    if (!ack.ok) return;
    expect(ack.message).toMatchObject({ type: 'heartbeat_ack', protocol: 1, seq: 13, receivedAt: '1970-01-01T00:00:02.000Z' });
    const confirmed = session.handle({ type: 'heartbeat_ack', protocol: 1, seq: 14 }, 2100);
    expect(confirmed.ok).toBe(true);
    expect(session.snapshot(2100)).toMatchObject({ connected: true, lastSeq: 14, heartbeatDue: false });
  });

  it('planifie un heartbeat dû et rejette les messages invalides', () => {
    const session = new ManagerLiveSession('dashboard', { now: () => 0, intervalMs: 1000, graceMs: 0 });
    expect(session.handle({ type: 'heartbeat', protocol: 1, seq: 1 }, 0)).toMatchObject({ ok: false, status: 409 });
    session.open(0, 0);
    expect(session.tick(500)).toEqual({ ok: true, message: null });
    const due = session.tick(1000);
    expect(due.ok).toBe(true);
    if (due.ok) expect(due.message).toMatchObject({ type: 'heartbeat', protocol: 1, seq: 1 });
    expect(session.handle({ type: 'heartbeat', protocol: 99, seq: 1 }, 1100)).toMatchObject({ ok: false, status: 400 });
    expect(session.handle('{oops', 1200)).toMatchObject({ ok: false, status: 400 });
    expect(session.handle({ type: 'inconnu', protocol: 1 }, 1300)).toMatchObject({ ok: false, status: 400 });
  });

  it('calcule la reconnexion et stoppe sur jeton révoqué ou 4401', () => {
    const session = new ManagerLiveSession('bot', { now: () => 0, random: () => 0.5 });
    session.open(0, 0);
    const first = session.disconnect({ closeCode: 1006 });
    expect(first.ok).toBe(true);
    if (first.ok) expect(first.message).toMatchObject({ canRetry: true, attempt: 1, delayMs: 1000, reason: 'reconnexion programmée' });
    session.open(0, 0);
    const second = session.disconnect({ closeCode: 1006 });
    if (second.ok) expect(second.message).toMatchObject({ canRetry: true, attempt: 2, delayMs: 2000 });
    const revoked = session.disconnect({ tokenRevoked: true });
    if (revoked.ok) expect(revoked.message).toMatchObject({ canRetry: false, reason: 'jeton révoqué' });
    const auth = session.disconnect({ closeCode: 4401 });
    if (auth.ok) expect(auth.message).toMatchObject({ canRetry: false, reason: 'fermeture d’authentification' });
  });

  it('bloque la session au-delà du quota de messages', () => {
    const limiter = new ManagerRateLimiter();
    const session = new ManagerLiveSession('bot', { limiter, rateKey: 's1', rule: { limit: 2, windowMs: 1000 }, now: () => 0 });
    expect(session.open(0, 0).ok).toBe(true);
    expect(session.handle({ type: 'heartbeat', protocol: 1, seq: 1 }, 10).ok).toBe(true);
    const blocked = session.handle({ type: 'heartbeat', protocol: 1, seq: 2 }, 20);
    expect(blocked).toMatchObject({ ok: false, status: 429 });
    if (!blocked.ok) expect(blocked.retryAfterMs).toBe(980);
  });
});
