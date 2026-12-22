import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import type { BotRunner } from './bots';
import { buildCsrfCookie, csrfTokenValid, PanelPostRateLimiter } from './http-security';
import { startServer } from './http';

vi.mock('@nomite/database', () => {
  const table = {
    findMany: async () => [],
    findUnique: async () => null,
    findFirst: async () => null,
    create: async () => ({}),
    upsert: async () => ({}),
    update: async () => ({}),
    delete: async () => ({}),
    count: async () => 0,
  };
  return { prisma: { botEvent: table, bot: table, moduleSettings: table, botModule: table, licence: table } };
});

const ADMIN = 'admin-token-v255-test';
const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise<void>((resolve) => s.close(() => resolve()))));
});

async function launch() {
  const server = startServer({
    port: 0,
    adminToken: ADMIN,
    bots: {} as unknown as BotRunner,
    health: () => ({ ok: true, guilds: 0, pingMs: 0, modules: [] }),
  });
  servers.push(server);
  await new Promise<void>((resolve, reject) => {
    if (server.listening) { resolve(); return; }
    server.once('listening', () => resolve());
    server.once('error', reject);
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('adresse serveur indisponible');
  return 'http://127.0.0.1:' + addr.port;
}

describe('securite HTTP panneau V2-55', () => {
  it('valide le jeton CSRF en temps constant et construit le cookie', () => {
    expect(csrfTokenValid('abc123', 'abc123')).toBe(true);
    expect(csrfTokenValid('abc123', 'abc124')).toBe(false);
    expect(csrfTokenValid('abc123', undefined)).toBe(false);
    expect(csrfTokenValid(undefined, 'abc123')).toBe(false);
    expect(csrfTokenValid('abc123', ['abc123'])).toBe(false);
    expect(buildCsrfCookie('tok', 60, true)).toBe('nt_csrf=tok; Path=/; SameSite=Strict; Max-Age=60; Secure');
    expect(buildCsrfCookie('tok', 0, false)).not.toContain('Secure');
    expect(buildCsrfCookie('a;b', -5, true)).toBe('nt_csrf=a%3Bb; Path=/; SameSite=Strict; Max-Age=0; Secure');
    expect(buildCsrfCookie('tok', Number.NaN, false)).toContain('Max-Age=0');
  });

  it('borne la memoire du limiteur POST et evince le plus ancien bucket', () => {
    const limiter = new PanelPostRateLimiter({ limit: 1, windowMs: 1000 }, 2);
    expect(limiter.check('1.1.1.1', 0).allowed).toBe(true);
    expect(limiter.check('2.2.2.2', 0).allowed).toBe(true);
    expect(limiter.check('3.3.3.3', 0).allowed).toBe(true);
    expect(limiter.size).toBe(2);
    expect(limiter.check('3.3.3.3', 10).allowed).toBe(false);
    expect(limiter.check('2.2.2.2', 10).allowed).toBe(false);
    expect(limiter.check('1.1.1.1', 10).allowed).toBe(true);
  });

  it('limite les POST par IP avec Retry-After', () => {
    const limiter = new PanelPostRateLimiter({ limit: 2, windowMs: 1000 });
    expect(limiter.check('1.2.3.4', 0).allowed).toBe(true);
    expect(limiter.check('1.2.3.4', 100).allowed).toBe(true);
    const blocked = limiter.check('1.2.3.4', 200);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBe(800);
    expect(limiter.check('5.6.7.8', 200).allowed).toBe(true);
  });

  it('injecte le jeton CSRF dans app.js et exige le double-submit sur logout', async () => {
    const base = await launch();
    const asset = await fetch(base + '/app.js');
    expect(asset.status).toBe(200);
    const script = await asset.text();
    expect(script).toContain('nt_csrf');
    expect(script).toContain('X-CSRF-Token');

    const login = await fetch(base + '/api/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.0.0.1' },
      body: JSON.stringify({ token: ADMIN }),
    });
    expect(login.status).toBe(200);
    const rawCookies = login.headers.get('set-cookie') ?? '';
    const parts = rawCookies.split(/,\s*(?=nt(?:_csrf)?=)/);
    const nt = parts.find((p) => p.startsWith('nt='));
    const csrfPart = parts.find((p) => p.startsWith('nt_csrf='));
    expect(nt).toBeTruthy();
    expect(csrfPart).toBeTruthy();
    const sid = nt!.split(';')[0]!.slice(3);
    const csrf = csrfPart!.split(';')[0]!.slice(8);
    expect(csrf.length).toBeGreaterThan(20);

    const logoutNoCsrf = await fetch(base + '/api/logout', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: 'nt=' + sid, 'x-forwarded-for': '10.0.0.1' },
      body: '{}',
    });
    expect(logoutNoCsrf.status).toBe(403);
    await logoutNoCsrf.text();

    const protectedNoCsrf = await fetch(base + '/api/automations', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: 'nt=' + sid + '; nt_csrf=' + csrf, 'x-forwarded-for': '10.0.0.1' },
      body: '{}',
    });
    expect(protectedNoCsrf.status).toBe(403);
    await protectedNoCsrf.text();

    const logoutOk = await fetch(base + '/api/logout', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: 'nt=' + sid + '; nt_csrf=' + csrf,
        'x-csrf-token': csrf,
        'x-forwarded-for': '10.0.0.1',
      },
      body: '{}',
    });
    expect(logoutOk.status).toBe(200);
    await logoutOk.text();
  });

  it('renvoie 429 apres 60 POST depuis la meme IP', async () => {
    const base = await launch();
    let last = 0;
    for (let i = 0; i < 61; i++) {
      const res = await fetch(base + '/api/logout', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.9.9.9' },
        body: '{}',
      });
      last = res.status;
      await res.text();
      if (i === 59) expect(res.status).toBe(200);
      if (i === 60) {
        expect(res.status).toBe(429);
        expect(res.headers.get('retry-after')).toBeTruthy();
      }
    }
    expect(last).toBe(429);
  });
});
