import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fingerprintAccessKey } from '@nomite/core';

const ADMIN_KEY = 'test-admin-extensions-0123456789';
const READER_KEY = 'test-reader-extensions-0123456789';

function accessKey(id: string, rawKey: string, scopes: string[]) {
  return { id, fingerprint: fingerprintAccessKey(rawKey), scopes, createdAt: '2026-01-01T00:00:00.000Z', expiresAt: null, revokedAt: null, revokedReason: null };
}

function jsonRequest(url: string, method: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(url, { method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
}

beforeEach(() => {
  vi.resetModules();
  process.env.MANAGER_ADMIN_KEYS_JSON = JSON.stringify([
    accessKey('admin', ADMIN_KEY, ['extensions.manage', 'audit.read']),
    accessKey('reader', READER_KEY, ['audit.read']),
  ]);
  process.env.MANAGER_URL = 'https://bot.example.test';
  process.env.MANAGER_API_KEY = 'secret-manager-api-key';
});

afterEach(() => {
  delete process.env.MANAGER_ADMIN_KEYS_JSON;
  delete process.env.MANAGER_URL;
  delete process.env.MANAGER_API_KEY;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('V2-50 — panneau web des extensions et permissions owner/manager', () => {
  it('refuse sans clé, refuse un scope insuffisant, puis expose l’état réel sans secret', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      ok: true, plan: 'free', quota: { premium: false, limit: 1, used: 1, remaining: 0, enforced: true },
      extensions: [{ id: 'partenariats', name: 'Partenariats', status: 'installed_default', installed: true, active: true, quotaExempt: true, trial: { used: false, active: false, expiresAt: null } }],
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const route = await import('./route');
    const url = 'http://localhost:3000/api/manager/extensions?botId=bot-1&guildId=123456789012345678';
    const anonymous = await route.GET(new Request(url));
    expect(anonymous.status).toBe(401);
    const forbidden = await route.GET(new Request(url, { headers: { authorization: 'Bearer ' + READER_KEY } }));
    expect(forbidden.status).toBe(403);
    expect((await forbidden.json() as { missing: string[] }).missing).toContain('extensions.manage');
    expect(fetchMock).not.toHaveBeenCalled();
    const accepted = await route.GET(new Request(url, { headers: { authorization: 'Bearer ' + ADMIN_KEY } }));
    expect(accepted.status).toBe(200);
    const text = await accepted.text();
    expect(text).not.toContain('secret-manager-api-key');
    expect(text).not.toContain(ADMIN_KEY);
    expect(JSON.parse(text)).toMatchObject({ ok: true, state: { quota: { used: 1 }, extensions: [{ id: 'partenariats', active: true }] } });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://bot.example.test/api/bots/bot-1/guilds/123456789012345678/extensions',
      expect.objectContaining({ method: 'GET', headers: expect.objectContaining({ 'x-admin-token': 'secret-manager-api-key' }) }),
    );
  });

  it('proxifie un toggle audité et refuse une action inconnue ou non autorisée', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, message: 'Veille des statuts désactivée.', code: undefined }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const route = await import('./route');
    const base = 'http://localhost:3000/api/manager/extensions';
    const payload = { botId: 'bot-1', guildId: '123456789012345678', extensionId: 'veille-statuts', action: 'disable' };
    const forbidden = await route.POST(jsonRequest(base, 'POST', payload, { authorization: 'Bearer ' + READER_KEY }));
    expect(forbidden.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
    const unknown = await route.POST(jsonRequest(base, 'POST', { ...payload, action: 'explode' }, { authorization: 'Bearer ' + ADMIN_KEY }));
    expect(unknown.status).toBe(400);
    const accepted = await route.POST(jsonRequest(base, 'POST', payload, { authorization: 'Bearer ' + ADMIN_KEY }));
    expect(accepted.status).toBe(200);
    const body = await accepted.json() as { ok: boolean; result: { ok: boolean }; audit: { action: string; target: string; guildId: string } };
    expect(body.ok).toBe(true);
    expect(body.result.ok).toBe(true);
    expect(body.audit).toMatchObject({ action: 'extension.toggle', target: 'veille-statuts', guildId: '123456789012345678' });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://bot.example.test/api/bots/bot-1/guilds/123456789012345678/extensions',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('proxifie l’isolement, propage un refus 409 avec message et masque les secrets', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, message: 'Veille des statuts isolée sans interrompre le bot.' }), { status: 200, headers: { 'content-type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false, code: 'already_tried', message: 'Essai déjà utilisé — vhp_SECRETVALEURTEST' }), { status: 409, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const route = await import('./route');
    const base = 'http://localhost:3000/api/manager/extensions';
    const isolate = await route.POST(jsonRequest(base, 'POST', { botId: 'bot-1', guildId: '123456789012345678', extensionId: 'veille-statuts', action: 'isolate', reason: 'erreur fournisseur répétée' }, { authorization: 'Bearer ' + ADMIN_KEY }));
    expect(isolate.status).toBe(200);
    expect(await isolate.json()).toMatchObject({ ok: true, result: { ok: true, message: 'Veille des statuts isolée sans interrompre le bot.' }, audit: { action: 'extension.isolate' } });
    const refused = await route.POST(jsonRequest(base, 'POST', { botId: 'bot-1', guildId: '123456789012345678', extensionId: 'veille-statuts', action: 'trial' }, { authorization: 'Bearer ' + ADMIN_KEY }));
    expect(refused.status).toBe(409);
    const text = await refused.text();
    expect(text).toContain('already_tried');
    expect(text).toContain('Essai déjà utilisé');
    expect(text).not.toContain('vhp_SECRETVALEURTEST');
    expect(text).toContain('vhp_••••••••');
  });

  it('répond 503 si la configuration du client manager est incomplète', async () => {
    delete process.env.MANAGER_API_KEY;
    vi.resetModules();
    const route = await import('./route');
    const response = await route.GET(new Request('http://localhost:3000/api/manager/extensions?botId=bot-1&guildId=123456789012345678', { headers: { authorization: 'Bearer ' + ADMIN_KEY } }));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ ok: false, error: 'panel_non_configure' });
  });
});
