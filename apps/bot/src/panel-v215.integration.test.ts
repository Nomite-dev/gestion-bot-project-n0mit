import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { prisma } from '@nomite/database';
import { startServer, type HealthPayload } from './http';

const ADMIN_TOKEN = 'test-admin-token-v215';
const servers: Server[] = [];
const BOT_PREFIX = 'v215-test-';

function fakeBots() {
  const setModuleCalls: Array<{ botId: string; name: string; enabled: boolean }> = [];
  const state = {
    list: () => [],
    guildsOf: () => [],
    setModule: async (botId: string, name: string, enabled: boolean) => { setModuleCalls.push({ botId, name, enabled }); return { name, enabled }; },
    refreshLicence: () => true,
    sendLicenceDm: async (_id: string) => ({ sent: true, owner: 'owner-1' }),
  };
  return { bots: state as unknown as Parameters<typeof startServer>[0]['bots'], setModuleCalls, state };
}

async function start(): Promise<{ base: string; setModuleCalls: Array<{ botId: string; name: string; enabled: boolean }>; state: ReturnType<typeof fakeBots>['state'] }> {
  const fake = fakeBots();
  const server = startServer({
    port: 0,
    adminToken: ADMIN_TOKEN,
    bots: fake.bots,
    health: (): HealthPayload => ({ ok: true, status: 'ok', guilds: 0, pingMs: 0, modules: [] }),
  });
  servers.push(server);
  await new Promise<void>((resolve, reject) => {
    if (server.listening) { resolve(); return; }
    server.once('listening', () => resolve());
    server.once('error', reject);
  });
  const address = server.address() as AddressInfo;
  return { base: 'http://127.0.0.1:' + address.port, setModuleCalls: fake.setModuleCalls, state: fake.state };
}

function authHeaders(): Record<string, string> {
  return { 'x-admin-token': ADMIN_TOKEN, 'Content-Type': 'application/json' };
}

async function post(base: string, path: string, body: unknown): Promise<Response> {
  return fetch(base + path, { method: 'POST', headers: authHeaders(), body: JSON.stringify(body) });
}

async function createBot(id: string, licenceKey: string) {
  return prisma.bot.create({ data: { id, name: 'Bot ' + id, licenceKey } });
}

async function cleanup() {
  await prisma.moduleSettings.deleteMany({ where: { moduleId: { startsWith: BOT_PREFIX } } }).catch(() => {});
  await prisma.botModule.deleteMany({ where: { botId: { startsWith: BOT_PREFIX } } }).catch(() => {});
  await prisma.bot.deleteMany({ where: { id: { startsWith: BOT_PREFIX } } }).catch(() => {});
}

beforeEach(async () => { await cleanup(); });

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
  await cleanup();
});

describe('V2-15 — panel mobile, licences masquees et flux proprietaire', () => {
  it('sert un drawer mobile, un en-tete coherent et des assets caches avec ETag', async () => {
    const { base } = await start();
    const cssRes = await fetch(base + '/app.css');
    const jsRes = await fetch(base + '/app.js');
    expect(cssRes.status).toBe(200);
    expect(jsRes.status).toBe(200);
    const css = await cssRes.text();
    const js = await jsRes.text();
    expect(css).toContain('nav{display:flex;flex-wrap:nowrap');
    expect(css).toContain('.topbar{display:none}');
    expect(css).toContain('aside.open{transform:none');
    expect(css).toContain('.backdrop.open{opacity:1');
    expect(js).toContain('n0mit GestionBot -Ext');
    expect(js).toContain('function toggleNav');
    expect(js).toContain('id="side"');
    expect(js).toContain('function maskLicence');
    expect(js).toContain('Envoyer en MP');
    expect(cssRes.headers.get('etag')).toBeTruthy();
    expect(cssRes.headers.get('cache-control')).toContain('public');
    expect(cssRes.headers.get('cache-control')).toContain('must-revalidate');
    const cached = await fetch(base + '/app.css', { headers: { 'If-None-Match': cssRes.headers.get('etag') ?? '' } });
    expect(cached.status).toBe(304);
  });

  it('masque la licence dans /api/state et /api/bots/:id sans jamais exposer la cle complete', async () => {
    const full = 'NT-AAAA-BBBB-CCCC-DDDD';
    await createBot(BOT_PREFIX + 'mask', full);
    const { base } = await start();
    const [stateRes, botRes] = await Promise.all([
      fetch(base + '/api/state', { headers: { 'x-admin-token': ADMIN_TOKEN } }),
      fetch(base + '/api/bots/' + BOT_PREFIX + 'mask', { headers: { 'x-admin-token': ADMIN_TOKEN } }),
    ]);
    expect(stateRes.status).toBe(200);
    expect(botRes.status).toBe(200);
    const stateText = await stateRes.text();
    const botText = await botRes.text();
    expect(stateText).not.toContain(full);
    expect(botText).not.toContain(full);
    expect(stateText).toContain('NT-••••-••••-••••-DDDD');
    const stateBody = JSON.parse(stateText) as { bots: Array<{ licence: string; planLabel: string; premium: boolean; rpQuota: { used: number; limit: number } }> };
    expect(stateBody.bots[0]?.planLabel).toBe('gratuit');
    expect(stateBody.bots[0]?.premium).toBe(false);
    expect(stateBody.bots[0]?.rpQuota).toMatchObject({ used: 0, limit: 1 });
  });

  it('refuse une revelation sans confirmation et ne renvoie jamais la cle meme avec confirmation', async () => {
    const full = 'NT-EEEE-FFFF-1111-2222';
    await createBot(BOT_PREFIX + 'reveal', full);
    const { base } = await start();
    const refused = await post(base, '/api/bots/' + BOT_PREFIX + 'reveal/licence/reveal', {});
    expect(refused.status).toBe(400);
    const refusedText = await refused.text();
    expect(refusedText).not.toContain(full);
    const sent = await post(base, '/api/bots/' + BOT_PREFIX + 'reveal/licence/reveal', { confirm: true });
    expect(sent.status).toBe(200);
    const sentText = await sent.text();
    expect(sentText).not.toContain(full);
    expect(JSON.parse(sentText)).toMatchObject({ sent: true, owner: 'owner-1' });
  });

  it('gere mensuel, prolongation, a vie puis gratuit avec dates coherentes', async () => {
    await createBot(BOT_PREFIX + 'plan', 'NT-3333-4444-5555-6666');
    const { base } = await start();
    const path = '/api/bots/' + BOT_PREFIX + 'plan';
    const before = Date.now();
    const monthlyRes = await post(base, path + '/plan', { plan: 'monthly' });
    expect(monthlyRes.status).toBe(200);
    const monthly = JSON.parse(await monthlyRes.text()) as { plan: string; planLabel: string; premium: boolean; licenceValidUntil: string };
    expect(monthly.plan).toBe('monthly');
    expect(monthly.planLabel).toBe('mensuel');
    expect(monthly.premium).toBe(true);
    const firstUntil = Date.parse(monthly.licenceValidUntil);
    expect(firstUntil - before).toBeGreaterThanOrEqual(29 * 86400000);
    expect(firstUntil - before).toBeLessThanOrEqual(31 * 86400000);

    const renewRes = await post(base, path + '/licence/renew', { days: 10 });
    expect(renewRes.status).toBe(200);
    const renewText = await renewRes.text();
    const renewed = JSON.parse(renewText) as { plan: string; licenceValidUntil: string };
    expect(renewText).not.toContain('NT-3333-4444-5555-6666');
    expect(Date.parse(renewed.licenceValidUntil) - firstUntil).toBe(10 * 86400000);

    const lifeRes = await post(base, path + '/plan', { plan: 'lifetime' });
    expect(lifeRes.status).toBe(200);
    const life = JSON.parse(await lifeRes.text()) as { plan: string; planLabel: string; premium: boolean; licenceValidUntil: string | null };
    expect(life).toMatchObject({ plan: 'lifetime', planLabel: 'a vie', premium: true, licenceValidUntil: null });

    const freeRes = await post(base, path + '/plan', { plan: 'free' });
    expect(freeRes.status).toBe(200);
    expect(JSON.parse(await freeRes.text())).toMatchObject({ plan: 'free', premium: false, licenceValidUntil: null });
    const row = await prisma.bot.findUnique({ where: { id: BOT_PREFIX + 'plan' } });
    expect(row?.plan).toBe('free');
    expect(row?.licenceValidUntil).toBeNull();
  });

  it('exige une confirmation pour delier et passe alors en mode degrade sur', async () => {
    const full = 'NT-7777-8888-9999-AAAA';
    await createBot(BOT_PREFIX + 'link', 'NT-0000-0000-0000-0000');
    const { base } = await start();
    const path = '/api/bots/' + BOT_PREFIX + 'link';
    const linked = await post(base, path + '/licence/link', { licenceKey: full.toLowerCase() });
    expect(linked.status).toBe(200);
    const linkedText = await linked.text();
    expect(linkedText).not.toContain(full);
    expect(linkedText).toContain('••••-AAAA');
    expect((await prisma.bot.findUnique({ where: { id: BOT_PREFIX + 'link' } }))?.licenceKey).toBe(full);

    const noConfirm = await post(base, path + '/licence/unlink', {});
    expect(noConfirm.status).toBe(400);
    expect((await prisma.bot.findUnique({ where: { id: BOT_PREFIX + 'link' } }))?.licenceKey).toBe(full);

    const unlinked = await post(base, path + '/licence/unlink', { confirm: true });
    expect(unlinked.status).toBe(200);
    const unlinkedText = await unlinked.text();
    expect(unlinkedText).not.toContain(full);
    expect(JSON.parse(unlinkedText)).toMatchObject({ degraded: true, licenceStatus: 'SUSPENDED', premium: false, licence: 'non liee' });
    const row = await prisma.bot.findUnique({ where: { id: BOT_PREFIX + 'link' } });
    expect(row?.licenceKey).toBeNull();
    expect(row?.licenceStatus).toBe('SUSPENDED');
    expect(row?.plan).toBe('free');
  });

  it('bloque une deuxieme extension RP sans Premium puis l autorise avec Premium', async () => {
    const botId = BOT_PREFIX + 'rp';
    await createBot(botId, 'NT-ABAB-CDCD-EFEF-0101');
    await prisma.moduleSettings.create({ data: { guildId: BOT_PREFIX + 'guild', moduleId: botId + ':school-rp', enabled: true, settings: {} } });
    const { base, setModuleCalls } = await start();
    const modPath = '/api/bots/' + botId + '/modules/school-rp-2';
    const blocked = await post(base, modPath, { enabled: true });
    expect(blocked.status).toBe(403);
    const blockedText = await blocked.text();
    expect(blockedText).toContain('quota extensions RP');
    expect(setModuleCalls.length).toBe(0);

    const upgrade = await post(base, '/api/bots/' + botId + '/plan', { plan: 'lifetime' });
    expect(upgrade.status).toBe(200);
    const allowed = await post(base, modPath, { enabled: true });
    expect(allowed.status).toBe(200);
    expect(setModuleCalls).toEqual([{ botId, name: 'school-rp-2', enabled: true }]);
  });
});
