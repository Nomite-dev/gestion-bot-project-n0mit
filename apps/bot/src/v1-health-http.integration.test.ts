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

describe('integration HTTP /health', () => {
  it('repond 503 starting pendant le demarrage, jamais un faux ok:true', async () => {
    const base = await start(() => ({ ok: false, starting: true, status: 'starting', guilds: 0, pingMs: 0, modules: [] }));
    const res = await fetch(base + '/health');
    expect(res.status).toBe(503);
    const body = await res.json() as HealthPayload;
    expect(body.ok).toBe(false);
    expect(body.starting).toBe(true);
    expect(body.status).toBe('starting');
  });

  it('force 503 si health annonce ok:true mais starting:true', async () => {
    const base = await start(() => ({ ok: true, starting: true, status: 'starting', guilds: 0, pingMs: 0, modules: [] }));
    const res = await fetch(base + '/health');
    expect(res.status).toBe(503);
    const body = await res.json() as HealthPayload;
    expect(body.ok).toBe(false);
    expect(body.starting).toBe(true);
    expect(body.status).toBe('starting');
  });

  it('repond 200 ok quand la reprise est terminee', async () => {
    const base = await start(() => ({ ok: true, starting: false, status: 'ok', guilds: 2, pingMs: 42, modules: [{ id: 'niveau', version: '1.0.0', cut: false }] }));
    const res = await fetch(base + '/health');
    expect(res.status).toBe(200);
    const body = await res.json() as HealthPayload;
    expect(body.ok).toBe(true);
    expect(body.status).toBe('ok');
    expect(body.guilds).toBe(2);
    expect(body.modules).toHaveLength(1);
  });

  it('repond 503 degraded quand des bots sont attendus mais aucun pret', async () => {
    const base = await start(() => ({ ok: false, starting: false, status: 'degraded', guilds: 0, pingMs: 0, modules: [] }));
    const res = await fetch(base + '/health');
    expect(res.status).toBe(503);
    const body = await res.json() as HealthPayload;
    expect(body.ok).toBe(false);
    expect(body.starting).toBe(false);
    expect(body.status).toBe('degraded');
  });
});
