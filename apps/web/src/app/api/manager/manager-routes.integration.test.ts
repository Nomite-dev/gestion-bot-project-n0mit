import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fingerprintAccessKey } from '@nomite/core';

const ADMIN_KEY = 'test-admin-key-0123456789abcdef';
const WORKER_KEY = 'test-worker-key-0123456789abcdef';
const READ_KEY = 'test-read-key-0123456789abcdef';

function accessKey(id: string, rawKey: string, scopes: string[]) {
  return {
    id,
    fingerprint: fingerprintAccessKey(rawKey),
    scopes,
    createdAt: '2026-01-01T00:00:00.000Z',
    expiresAt: null,
    revokedAt: null,
    revokedReason: null,
  };
}

function jsonRequest(url: string, method: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(url, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetModules();
  process.env.MANAGER_ADMIN_KEYS_JSON = JSON.stringify([
    accessKey('admin', ADMIN_KEY, ['bots.manage', 'modules.manage', 'guilds.manage', 'keys.revoke', 'audit.read']),
    accessKey('worker', WORKER_KEY, ['bots.manage']),
    accessKey('reader', READ_KEY, ['audit.read']),
  ]);
});

afterEach(() => {
  delete process.env.MANAGER_ADMIN_KEYS_JSON;
  delete process.env.MANAGER_URL;
  delete process.env.MANAGER_API_KEY;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('contrat route /api/manager/actions', () => {
  it('refuse sans clé, mauvais scope, puis accepte une action auditée avec secrets masqués', async () => {
    const route = await import('./actions/route');
    const base = 'http://localhost:3000/api/manager/actions';

    const anonymous = await route.GET(new Request(base));
    expect(anonymous.status).toBe(401);

    const forbidden = await route.POST(jsonRequest(base, 'POST', { action: 'bot.restart' }, { authorization: `Bearer ${READ_KEY}` }));
    expect(forbidden.status).toBe(403);
    const forbiddenBody = await forbidden.json() as { ok: boolean; reason: string; missing: string[] };
    expect(forbiddenBody).toMatchObject({ ok: false, reason: 'permission manquante' });
    expect(forbiddenBody.missing).toContain('bots.manage');

    const accepted = await route.POST(jsonRequest(base, 'POST', {
      action: 'module.toggle',
      target: 'logs',
      guildId: 'g1',
      metadata: {
        enabled: true,
        token: 'secret-token-value',
        nested: { apiKey: 'secret-nested-value', visible: 'ok' },
      },
    }, { authorization: `Bearer ${ADMIN_KEY}` }));
    expect(accepted.status).toBe(200);
    const acceptedBody = await accepted.json() as { ok: boolean; entry: { metadata: Record<string, unknown> }; line: string };
    expect(acceptedBody.ok).toBe(true);
    const serialized = JSON.stringify(acceptedBody);
    expect(serialized).not.toContain('secret-token-value');
    expect(serialized).not.toContain('secret-nested-value');
    expect(acceptedBody.entry.metadata).toMatchObject({ enabled: true });

    const audit = await route.GET(new Request(`${base}?limit=10`, { headers: { authorization: `Bearer ${ADMIN_KEY}` } }));
    expect(audit.status).toBe(200);
    const auditBody = await audit.json() as { ok: boolean; entries: Array<{ action: string }> };
    expect(auditBody.ok).toBe(true);
    expect(auditBody.entries.map((entry) => entry.action)).toContain('module.toggle');
  });

  it('valide le corps JSON et révoque une clé sans permettre sa réutilisation', async () => {
    const route = await import('./actions/route');
    const base = 'http://localhost:3000/api/manager/actions';

    const badJson = await route.POST(new Request(base, { method: 'POST', headers: { authorization: `Bearer ${ADMIN_KEY}`, 'content-type': 'application/json' }, body: '{' }));
    expect(badJson.status).toBe(400);

    const unknown = await route.POST(jsonRequest(base, 'POST', { action: 'inconnue' }, { authorization: `Bearer ${ADMIN_KEY}` }));
    expect(unknown.status).toBe(400);

    const revoke = await route.POST(jsonRequest(base, 'POST', { action: 'key.revoke', target: 'worker', metadata: { reason: 'test contrat' } }, { authorization: `Bearer ${ADMIN_KEY}` }));
    expect(revoke.status).toBe(200);
    const revokedBody = await revoke.json() as { ok: boolean; result: { keyId: string; revokedAt: string | null } };
    expect(revokedBody.ok).toBe(true);
    expect(revokedBody.result.keyId).toBe('worker');
    expect(revokedBody.result.revokedAt).toBeTruthy();

    const reuse = await route.POST(jsonRequest(base, 'POST', { action: 'bot.restart' }, { authorization: `Bearer ${WORKER_KEY}` }));
    expect(reuse.status).toBe(401);
  });
});

describe('contrat route /api/manager/live', () => {
  it('ouvre une session, traite heartbeat et borne les entrées invalides', async () => {
    const route = await import('./live/route');
    const base = 'http://localhost:3000/api/manager/live';

    const info = await route.GET();
    expect(info.status).toBe(200);
    expect(await info.json()).toMatchObject({ ok: true, protocol: 1 });

    const headers = { 'x-forwarded-for': '203.0.113.10' };
    const hello = await route.POST(jsonRequest(base, 'POST', { event: 'hello', role: 'dashboard', lastSeq: 4 }, headers));
    expect(hello.status).toBe(200);
    expect(await hello.json()).toMatchObject({ ok: true, message: { type: 'hello', protocol: 1 } });

    const heartbeat = await route.POST(jsonRequest(base, 'POST', { event: 'heartbeat', message: { type: 'heartbeat', protocol: 1, seq: 5, sentAt: new Date().toISOString() } }, headers));
    expect(heartbeat.status).toBe(200);
    expect(await heartbeat.json()).toMatchObject({ ok: true, message: { type: 'heartbeat_ack', seq: 5 } });

    const invalid = await route.POST(jsonRequest(base, 'POST', { event: 'inconnu' }, headers));
    expect(invalid.status).toBe(400);
  });

  it('retourne 429 avec Retry-After au-delà du quota HTTP', async () => {
    const route = await import('./live/route');
    const base = 'http://localhost:3000/api/manager/live';
    const headers = { 'x-forwarded-for': '203.0.113.11' };
    let last: Response | null = null;
    for (let i = 0; i < 121; i++) {
      last = await route.POST(jsonRequest(base, 'POST', { event: 'hello', role: 'bot' }, headers));
      if (i < 120) expect(last.status).toBe(200);
    }
    expect(last?.status).toBe(429);
    expect(last?.headers.get('retry-after')).toBeTruthy();
  });
});

describe('contrat route /api/manager/health', () => {
  it('transmet la santé manager sans exposer la clé API', async () => {
    process.env.MANAGER_URL = 'https://manager.example.test';
    process.env.MANAGER_API_KEY = 'secret-manager-api-key';
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, state: 'ready', guilds: 18, pingMs: 42 }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const route = await import('./health/route');

    const response = await route.GET(new Request('http://localhost:3000/api/manager/health', { headers: { 'x-forwarded-for': '203.0.113.20' } }));
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).not.toContain('secret-manager-api-key');
    expect(JSON.parse(text)).toMatchObject({ ok: true, guilds: 18, pingMs: 42 });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://manager.example.test/health',
      expect.objectContaining({ headers: expect.objectContaining({ authorization: 'Bearer secret-manager-api-key' }) }),
    );
  });
});
