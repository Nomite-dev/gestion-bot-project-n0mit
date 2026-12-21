import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import type { BotRunner } from './bots';
import { startServer } from './http';

vi.mock('@nomite/database', () => {
  const table = {
    findMany: async () => [], findUnique: async () => null, findFirst: async () => null,
    create: async () => ({}), upsert: async () => ({}), update: async () => ({}), updateMany: async () => ({ count: 0 }),
    delete: async () => ({}), deleteMany: async () => ({ count: 0 }), count: async () => 0,
  };
  const prisma = new Proxy({}, { get: (_t, prop) => prop === 'then' ? undefined : table });
  return { prisma };
});

const ADMIN = 'admin-token-v256-test';
const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise<void>((resolve) => s.close(() => resolve()))));
});
async function launch() {
  const server = startServer({
    port: 0, adminToken: ADMIN, bots: {} as unknown as BotRunner,
    health: () => ({ ok: true, guilds: 0, pingMs: 0, modules: [] }),
  });
  servers.push(server);
  await new Promise<void>((resolve, reject) => {
    if (server.listening) { resolve(); return; }
    server.once('listening', () => resolve()); server.once('error', reject);
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('adresse serveur indisponible');
  return 'http://127.0.0.1:' + addr.port;
}

describe('HTTP legal et RGPD V2-56', () => {
  it('expose les pages Confidentialite et Conditions sans authentification', async () => {
    const base = await launch();
    const privacy = await fetch(base + '/confidentialite');
    expect(privacy.status).toBe(200);
    const privacyBody = await privacy.text();
    expect(privacyBody).toContain('Politique de confidentialité');
    expect(privacyBody).toContain('/conditions');
    const terms = await fetch(base + '/terms');
    expect(terms.status).toBe(200);
    expect(await terms.text()).toContain('Conditions d utilisation');
    const login = await fetch(base + '/login');
    expect(await login.text()).toContain('/confidentialite');
  });

  it('protege les routes RGPD et exige la confirmation de suppression', async () => {
    const base = await launch();
    const body = JSON.stringify({ botId: 'bot-1', guildId: '123456789012345678', userId: '223456789012345678' });
    const noAuth = await fetch(base + '/api/gdpr/export', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    expect(noAuth.status).toBe(401);
    await noAuth.text();
    const headers = { 'content-type': 'application/json', 'x-admin-token': ADMIN, 'x-forwarded-for': '10.20.0.1' };
    const exported = await fetch(base + '/api/gdpr/export', { method: 'POST', headers, body });
    expect(exported.status).toBe(200);
    const payload = await exported.json() as any;
    expect(payload.scope.userId).toBe('223456789012345678');
    expect(payload.data).toBeTruthy();
    const badDelete = await fetch(base + '/api/gdpr/delete', { method: 'POST', headers, body });
    expect(badDelete.status).toBe(400);
    await badDelete.text();
    const deleted = await fetch(base + '/api/gdpr/delete', { method: 'POST', headers, body: JSON.stringify({ botId: 'bot-1', guildId: '123456789012345678', userId: '223456789012345678', confirm: 'SUPPRIMER' }) });
    expect(deleted.status).toBe(200);
    const result = await deleted.json() as any;
    expect(result.anonymizedLabel).toBe('membre-supprime');
  });
});
