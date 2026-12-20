import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { prisma } from '@nomite/database';
import { startServer, type HealthPayload } from './http';

vi.mock('@nomite/database', () => {
  type Row = Record<string, any>;
  const bots: Row[] = [];
  const moduleSettings: Row[] = [];
  const botModules: Row[] = [];
  const botEvents: Row[] = [];
  let nextEventId = 1;
  const prefix = (value: any): string | null => (value && typeof value.startsWith === 'string' ? value.startsWith : null);
  const findBot = (where: any): Row | undefined => bots.find((b: Row) => b.id === where?.id);
  const prisma = {
    bot: {
      findMany: async (_args?: any) => [...bots].sort((a: Row, b: Row) => a.createdAt.getTime() - b.createdAt.getTime()),
      findUnique: async (args: any) => findBot(args?.where) ?? null,
      findFirst: async (args: any) => {
        const where = args?.where ?? {};
        const excluded = where.NOT?.id;
        return bots.find((b: Row) => b.licenceKey === where.licenceKey && b.id !== excluded) ?? null;
      },
      create: async (args: any) => {
        const data = args?.data ?? {};
        const at = new Date();
        const row: Row = {
          id: data.id ?? 'bot-' + (bots.length + 1), name: data.name, mode: data.mode ?? 'PUBLIC_SHARED',
          licenceKey: data.licenceKey ?? null, plan: data.plan ?? 'free', prefix: data.prefix ?? '!',
          tokenEncrypted: data.tokenEncrypted ?? null, version: data.version ?? '0.1.0', status: data.status ?? 'offline',
          licenceStatus: data.licenceStatus ?? 'ACTIVE', licenceValidUntil: data.licenceValidUntil ?? null,
          licenceGraceUntil: data.licenceGraceUntil ?? null, licenceReason: data.licenceReason ?? null,
          licenceRevokedAt: data.licenceRevokedAt ?? null, createdAt: at, updatedAt: at,
        };
        bots.push(row);
        return row;
      },
      update: async (args: any) => {
        const row = findBot(args?.where);
        if (!row) throw new Error('bot inconnu');
        Object.assign(row, args?.data ?? {});
        row.updatedAt = new Date();
        return row;
      },
      deleteMany: async (args: any) => {
        const start = prefix(args?.where?.id);
        if (!start) return { count: 0 };
        const before = bots.length;
        for (let i = bots.length - 1; i >= 0; i -= 1) if (String(bots[i]!.id).startsWith(start)) bots.splice(i, 1);
        return { count: before - bots.length };
      },
    },
    moduleSettings: {
      findMany: async (args?: any) => {
        const where = args?.where ?? {};
        const start = prefix(where.moduleId);
        return moduleSettings.filter((r: Row) => (
          (!start || String(r.moduleId).startsWith(start))
          && (!where.guildId || r.guildId === where.guildId)
          && (typeof where.moduleId !== 'string' || r.moduleId === where.moduleId)
        ));
      },
      findUnique: async (args?: any) => {
        const key = args?.where?.guildId_moduleId;
        if (!key) return null;
        return moduleSettings.find((r: Row) => r.guildId === key.guildId && r.moduleId === key.moduleId) ?? null;
      },
      create: async (args: any) => {
        const data = args?.data ?? {};
        const row: Row = { guildId: data.guildId, moduleId: data.moduleId, enabled: data.enabled ?? true, settings: data.settings ?? {}, updatedAt: new Date() };
        moduleSettings.push(row);
        return row;
      },
      upsert: async (args: any) => {
        const key = args?.where?.guildId_moduleId ?? {};
        let row = moduleSettings.find((r: Row) => r.guildId === key.guildId && r.moduleId === key.moduleId);
        if (!row) { row = { guildId: key.guildId, moduleId: key.moduleId, enabled: true, settings: {}, updatedAt: new Date() }; moduleSettings.push(row); }
        Object.assign(row, args?.update ?? {}, args?.create ?? {});
        return row;
      },
      delete: async (args?: any) => {
        const key = args?.where?.guildId_moduleId;
        const index = key ? moduleSettings.findIndex((r: Row) => r.guildId === key.guildId && r.moduleId === key.moduleId) : -1;
        return index >= 0 ? moduleSettings.splice(index, 1)[0] : null;
      },
      deleteMany: async (args?: any) => {
        const start = prefix(args?.where?.moduleId);
        if (!start) return { count: 0 };
        const before = moduleSettings.length;
        for (let i = moduleSettings.length - 1; i >= 0; i -= 1) if (String(moduleSettings[i]!.moduleId).startsWith(start)) moduleSettings.splice(i, 1);
        return { count: before - moduleSettings.length };
      },
    },
    botModule: {
      findMany: async (args?: any) => {
        const where = args?.where ?? {};
        return botModules.filter((r: Row) => (
          (!where.botId || r.botId === where.botId)
          && (where.enabled === undefined || r.enabled === where.enabled)
        ));
      },
      deleteMany: async (args?: any) => {
        const start = prefix(args?.where?.botId);
        if (!start) return { count: 0 };
        const before = botModules.length;
        for (let i = botModules.length - 1; i >= 0; i -= 1) if (String(botModules[i]!.botId).startsWith(start)) botModules.splice(i, 1);
        return { count: before - botModules.length };
      },
    },
    botEvent: {
      create: async (args: any) => {
        const data = args?.data ?? {};
        const row: Row = { id: nextEventId, kind: data.kind, message: data.message, createdAt: new Date() };
        nextEventId += 1;
        botEvents.push(row);
        return row;
      },
      findMany: async (args?: any) => {
        const take = typeof args?.take === 'number' ? args.take : 100;
        return [...botEvents].sort((a: Row, b: Row) => Number(b.id) - Number(a.id)).slice(0, take);
      },
      count: async () => botEvents.length,
      groupBy: async () => [],
    },
    guildConfig: {
      findMany: async () => [],
      upsert: async (args: any) => args?.create ?? {},
      count: async () => 0,
    },
    sanction: { count: async () => 0, findMany: async () => [] },
    ticket: { count: async () => 0, findMany: async () => [] },
    level: { count: async () => 0, findMany: async () => [] },
    giveaway: { count: async () => 0, findMany: async () => [] },
    tag: { findMany: async () => [] },
    $queryRaw: async (..._args: any[]) => [{ ok: 1 }],
  };
  return { prisma };
});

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
