import { afterEach, describe, expect, it } from 'vitest';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { startServer, type HealthPayload } from './http';

const servers: Server[] = [];

async function start(health: () => HealthPayload | Promise<HealthPayload>): Promise<string> {
  const server = startServer({ port: 0, bots: {} as Parameters<typeof startServer>[0]['bots'], health });
  servers.push(server);
  await new Promise<void>((resolve, reject) => {
    if (server.listening) { resolve(); return; }
    server.once('listening', () => resolve());
    server.once('error', reject);
  });
  const address = server.address() as AddressInfo;
  return 'http://127.0.0.1:' + address.port;
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
});

describe('V2-17 — intégration /health et panel avec résumé serveur', () => {
  it('expose le résumé de santé dans /health sans fuite de secret', async () => {
    const base = await start(() => ({
      ok: true, status: 'ok', guilds: 2, pingMs: 37, uptimeSec: 95,
      version: '0.1.1', revision: '024f15efd8ebf7d86b4b45b25f1391026d2f7ef1',
      modules: [{ id: 'school-rp', version: '2.0.0', cut: false }, { id: 'logs', version: '1.2.0', cut: true }],
      automations: {
        enabled: true, automationsLoaded: 4,
        status: { failed: 1, lastError: 'Bearer hidden-token-value token=other-hidden-value' },
      },
    }));
    const res = await fetch(base + '/health');
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain('hidden-token-value');
    expect(text).not.toContain('other-hidden-value');
    const body = JSON.parse(text) as HealthPayload;
    expect(body.summary).toMatchObject({
      ok: true, status: 'ok', guilds: 2, pingMs: 37, modulesTotal: 2, modulesActive: 1, modulesCut: ['logs'],
      automationsAvailable: true, automationsEnabled: true, automationsLoaded: 4, automationFailures: 1,
    });
    expect(body.summary?.statusLabel).toBe('Operationnel avec avertissements');
    expect(body.summary?.lastError).toContain('[REDACTED]');
  });

  it('sert un asset panel qui charge et affiche le résumé de santé', async () => {
    const base = await start(() => ({ ok: true, status: 'ok', guilds: 1, pingMs: 12, modules: [] }));
    const res = await fetch(base + '/app.js');
    expect(res.status).toBe(200);
    const js = await res.text();
    expect(js).toContain('S.health');
    expect(js).toContain("fetch('/health')");
    expect(js).toContain('Sante serveur');
    expect(js).toContain('S.health.summary');
  });
});
