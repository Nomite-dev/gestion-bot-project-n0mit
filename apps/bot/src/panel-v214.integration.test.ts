import { afterEach, describe, expect, it } from 'vitest';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { startServer, type HealthPayload } from './http';

const ADMIN_TOKEN = 'test-admin-token-v214';
const servers: Server[] = [];

async function start(options: {
  health?: () => HealthPayload;
  automations?: () => unknown;
} = {}): Promise<string> {
  const server = startServer({
    port: 0,
    adminToken: ADMIN_TOKEN,
    bots: {} as Parameters<typeof startServer>[0]['bots'],
    health: options.health ?? (() => ({ ok: true, status: 'ok', guilds: 0, pingMs: 0, modules: [] })),
    ...(options.automations ? { automations: options.automations } : {}),
  });
  servers.push(server);
  await new Promise<void>((resolve, reject) => {
    if (server.listening) { resolve(); return; }
    server.once('listening', () => resolve());
    server.once('error', reject);
  });
  const address = server.address() as AddressInfo;
  return 'http://127.0.0.1:' + address.port;
}

function authed(base: string): Promise<Response> {
  return fetch(base + '/api/automations', { headers: { 'x-admin-token': ADMIN_TOKEN } });
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
});

describe('V2-14 — panel intégré, correction visuelle et onglet Automatisations', () => {
  it('sert un header cohérent, un footer sans chevauchement et des onglets mobiles scrollables', async () => {
    const base = await start();
    const [cssRes, jsRes] = await Promise.all([fetch(base + '/app.css'), fetch(base + '/app.js')]);
    expect(cssRes.status).toBe(200);
    expect(jsRes.status).toBe(200);
    const css = await cssRes.text();
    const js = await jsRes.text();

    expect(css).toContain('aside .foot{position:static');
    expect(css).not.toContain('aside .foot{position:absolute');
    expect(css).toContain('nav{display:flex;flex-wrap:nowrap');
    expect(css).toContain('overflow-x:auto');
    expect(css).toContain('aside .foot{flex-direction:row');

    expect(js).toContain('n0mit GestionBot -Ext');
    expect(js).not.toContain('</i> Nomite</div>');
    expect(js).toContain("['automations','Automatisations'");
    expect(js).toContain('function viewAutomations()');
    expect(js).toContain("api('/api/automations')");
    expect(js).toContain('function maskText');
  });

  it('proxifie /api/automations avec lecture réelle et masquage récursif des secrets', async () => {
    const base = await start({
      automations: () => ({
        title: 'Centre admin — Automatisations',
        enabled: true,
        automationsLoaded: 2,
        status: { eventsReceived: 4, executed: 1, failed: 0, lastError: 'Bearer super-secret-bearer' },
        journal: [{
          id: 'j1', at: '2026-12-20T15:00:00.000Z', automationId: 'a1', automationName: 'Accueil',
          eventId: 'e1', actionId: 'act1', actionType: 'alert_channel', status: 'ok', durationMs: 12,
          detail: 'token=secret-token-value',
          error: 'apiKey=secret-api-key',
          metadata: { token: 'nested-secret-token', note: 'password=hunter2', visible: 'ok' },
        }],
      }),
    });
    const res = await authed(base);
    expect(res.status).toBe(200);
    const text = await res.text();
    for (const leaked of ['super-secret-bearer', 'secret-token-value', 'secret-api-key', 'nested-secret-token', 'hunter2']) {
      expect(text).not.toContain(leaked);
    }
    const body = JSON.parse(text) as {
      enabled: boolean; automationsLoaded: number; status: { lastError: string };
      journal: Array<{ detail: string; metadata: { token: string; note: string; visible: string } }>;
    };
    expect(body.enabled).toBe(true);
    expect(body.automationsLoaded).toBe(2);
    expect(body.status.lastError).toContain('[REDACTED]');
    expect(body.journal[0]?.detail).toContain('[REDACTED]');
    expect(body.journal[0]?.metadata.token).toBe('[REDACTED]');
    expect(body.journal[0]?.metadata.note).toContain('[REDACTED]');
    expect(body.journal[0]?.metadata.visible).toBe('ok');
  });

  it('gère proprement l absence de snapshot et une erreur du runtime sans fuite de secret', async () => {
    const emptyBase = await start();
    const empty = await authed(emptyBase);
    expect(empty.status).toBe(200);
    expect(await empty.json()).toMatchObject({ enabled: false, status: null, journal: [] });

    const failingBase = await start({ automations: () => { throw new Error('panne token=top-secret-value'); } });
    const failing = await authed(failingBase);
    expect(failing.status).toBe(500);
    const text = await failing.text();
    expect(text).not.toContain('top-secret-value');
    expect(text).toContain('[REDACTED]');
    expect((JSON.parse(text) as { error: string }).error).toContain('panne');
  });

  it('masque aussi les automatisations exposées dans /health et refuse sans jeton admin', async () => {
    const base = await start({
      health: () => ({
        ok: true, status: 'ok', guilds: 1, pingMs: 9, modules: [],
        automations: { journal: [{ detail: 'Bearer health-secret-token', token: 'nested-health-secret' }] },
      }),
    });
    const health = await fetch(base + '/health');
    expect(health.status).toBe(200);
    const healthText = await health.text();
    expect(healthText).not.toContain('health-secret-token');
    expect(healthText).not.toContain('nested-health-secret');
    expect(healthText).toContain('[REDACTED]');

    const anonymous = await fetch(base + '/api/automations');
    expect(anonymous.status).toBe(401);
  });
});
