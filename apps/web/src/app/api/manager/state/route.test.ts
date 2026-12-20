import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

beforeEach(() => {
  vi.resetModules();
  delete process.env.MANAGER_URL;
  delete process.env.MANAGER_API_KEY;
});

afterEach(() => {
  delete process.env.MANAGER_URL;
  delete process.env.MANAGER_API_KEY;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('V2-13 — route Next /api/manager/state', () => {
  it('répond 503 quand le panel n’est pas configuré', async () => {
    const route = await import('./route');
    const response = await route.GET(new Request('http://localhost:3000/api/manager/state', { headers: { 'x-forwarded-for': '203.0.113.30' } }));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ ok: false, error: 'panel_non_configure' });
  });

  it('proxifie l’état réel avec le jeton admin côté serveur et masque les licences', async () => {
    process.env.MANAGER_URL = 'https://manager.example.test';
    process.env.MANAGER_API_KEY = 'secret-manager-api-key';
    const upstream = {
      total: 1, online: 1, events: [],
      bots: [{ id: 'b1', name: 'Alpha', plan: 'premium', status: 'online', online: true, guilds: 2, uptimeSec: 120, pingMs: 44, licence: 'NOMITE-ABCD-1234', licenceStatus: 'ACTIVE' }],
    };
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(upstream), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const route = await import('./route');
    const response = await route.GET(new Request('http://localhost:3000/api/manager/state', { headers: { 'x-forwarded-for': '203.0.113.31' } }));
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).not.toContain('secret-manager-api-key');
    expect(text).not.toContain('NOMITE-ABCD-1234');
    const body = JSON.parse(text) as { ok: boolean; state: { bots: Array<{ licenceMasked: string; licenceState: { state: string } }> } };
    expect(body.ok).toBe(true);
    expect(body.state.bots[0]!.licenceMasked).toBe('••••1234');
    expect(body.state.bots[0]!.licenceState.state).toBe('ACTIVE');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://manager.example.test/api/state',
      expect.objectContaining({ method: 'GET', headers: expect.objectContaining({ 'x-admin-token': 'secret-manager-api-key' }) }),
    );
  });

  it('renvoie 502 si le bot répond en erreur sans exposer la réponse brute', async () => {
    process.env.MANAGER_URL = 'https://manager.example.test';
    process.env.MANAGER_API_KEY = 'secret-manager-api-key';
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: 'cle administrateur requise' }), { status: 401, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const route = await import('./route');
    const response = await route.GET(new Request('http://localhost:3000/api/manager/state', { headers: { 'x-forwarded-for': '203.0.113.32' } }));
    expect(response.status).toBe(502);
    const body = await response.json() as { ok: boolean; error: string };
    expect(body.ok).toBe(false);
    expect(body.error).toContain('HTTP 401');
  });
});
