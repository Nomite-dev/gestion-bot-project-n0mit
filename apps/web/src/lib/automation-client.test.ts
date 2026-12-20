import { describe, expect, it, vi } from 'vitest';
import { fetchManagerAutomations } from './automation-client';

describe('V2-11 — client automatisations du panel', () => {
  it('appelle /api/automations avec la clé côté serveur et retourne le snapshot', async () => {
    const snapshot = { title: 'Centre admin — Automatisations', enabled: true, automationsLoaded: 2, status: { executed: 3 }, journal: [] };
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(snapshot), { status: 200, headers: { 'content-type': 'application/json' } }));
    const result = await fetchManagerAutomations('https://manager.example.test/', 'secret-admin-key', fetchMock as unknown as typeof fetch);
    expect(result).toEqual({ ok: true, statusCode: 200, automations: snapshot });
    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit | undefined];
    expect(call[0]).toBe('https://manager.example.test/api/automations');
    const headers = call[1]?.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer secret-admin-key');
    expect(headers['x-admin-token']).toBe('secret-admin-key');
  });

  it('relaie une erreur HTTP sans exposer la clé', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: 'cle administrateur requise' }), { status: 401 }));
    const result = await fetchManagerAutomations('https://manager.example.test', 'secret-admin-key', fetchMock as unknown as typeof fetch);
    expect(result.ok).toBe(false);
    expect(result.statusCode).toBe(401);
    expect(result.error).toBe('HTTP 401 — cle administrateur requise');
    expect(JSON.stringify(result)).not.toContain('secret-admin-key');
  });

  it('retourne une erreur réseau lisible', async () => {
    const fetchMock = vi.fn(async () => { throw new Error('connexion refusée'); });
    const result = await fetchManagerAutomations('https://manager.example.test', 'secret-admin-key', fetchMock as unknown as typeof fetch);
    expect(result).toMatchObject({ ok: false, statusCode: 0, error: 'connexion refusée' });
  });
});
