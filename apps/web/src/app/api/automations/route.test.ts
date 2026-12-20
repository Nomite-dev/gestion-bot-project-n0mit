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

describe('V2-11 — route Next /api/automations', () => {
  it('répond 503 quand le panel n’est pas configuré', async () => {
    const route = await import('./route');
    const response = await route.GET(new Request('http://localhost:3000/api/automations', { headers: { 'x-forwarded-for': '203.0.113.20' } }));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ ok: false, error: 'panel_non_configure' });
  });

  it('proxifie le snapshot du bot sans divulguer la clé', async () => {
    process.env.MANAGER_URL = 'https://manager.example.test';
    process.env.MANAGER_API_KEY = 'secret-manager-api-key';
    const snapshot = { title: 'Centre admin — Automatisations', enabled: true, automationsLoaded: 1, status: { executed: 2 }, journal: [] };
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(snapshot), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const route = await import('./route');
    const response = await route.GET(new Request('http://localhost:3000/api/automations', { headers: { 'x-forwarded-for': '203.0.113.21' } }));
    expect(response.status).toBe(200);
    const body = await response.json() as { ok: boolean; automations: unknown };
    expect(body.ok).toBe(true);
    expect(body.automations).toEqual(snapshot);
    expect(JSON.stringify(body)).not.toContain('secret-manager-api-key');
    expect(fetchMock).toHaveBeenCalledWith('https://manager.example.test/api/automations', expect.objectContaining({ method: 'GET' }));
  });
});
