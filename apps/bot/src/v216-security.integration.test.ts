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


const ADMIN_TOKEN = 'test-admin-token-v216';
const BOT_PREFIX = 'v216-test-';
const GUILD_ID = 'v216-test-guild';
const servers: Server[] = [];

interface StartOptions {
  automations?: () => unknown;
  sendLicenceDm?: (id: string) => Promise<{ sent: boolean; owner?: string }>;
}

function fakeBots(options: StartOptions = {}) {
  const setModuleCalls: Array<{ botId: string; name: string; enabled: boolean }> = [];
  const state = {
    list: () => [],
    guildsOf: () => [],
    setModule: async (botId: string, name: string, enabled: boolean) => {
      setModuleCalls.push({ botId, name, enabled });
      await prisma.moduleSettings.upsert({
        where: { guildId_moduleId: { guildId: GUILD_ID, moduleId: botId + ':' + name } },
        update: { enabled },
        create: { guildId: GUILD_ID, moduleId: botId + ':' + name, enabled, settings: {} },
      });
      return { name, enabled };
    },
    refreshLicence: () => true,
    sendLicenceDm: options.sendLicenceDm ?? (async (_id: string) => ({ sent: true, owner: 'owner-1' })),
  };
  return { bots: state as unknown as Parameters<typeof startServer>[0]['bots'], setModuleCalls, state };
}

async function start(options: StartOptions = {}): Promise<{ base: string; setModuleCalls: Array<{ botId: string; name: string; enabled: boolean }> }> {
  const fake = fakeBots(options);
  const server = startServer({
    port: 0,
    adminToken: ADMIN_TOKEN,
    bots: fake.bots,
    health: (): HealthPayload => ({ ok: true, status: 'ok', guilds: 0, pingMs: 0, modules: [] }),
    ...(options.automations ? { automations: options.automations } : {}),
  });
  servers.push(server);
  await new Promise<void>((resolve, reject) => {
    if (server.listening) { resolve(); return; }
    server.once('listening', () => resolve());
    server.once('error', reject);
  });
  const address = server.address() as AddressInfo;
  return { base: 'http://127.0.0.1:' + address.port, setModuleCalls: fake.setModuleCalls };
}

function authHeaders(): Record<string, string> {
  return { 'x-admin-token': ADMIN_TOKEN, 'Content-Type': 'application/json' };
}

async function getAuth(base: string, path: string): Promise<Response> {
  return fetch(base + path, { headers: { 'x-admin-token': ADMIN_TOKEN } });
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

describe('V2-16 — sécurité licences, quota RP et etat vide automation_definitions', () => {
  it('refuse les lectures sans jeton et masque toutes les cles dans state, bot et overview', async () => {
    const fullA = 'NT-AAAA-BBBB-CCCC-DDDD';
    const fullB = 'NT-1111-2222-3333-4444';
    await createBot(BOT_PREFIX + 'mask-a', fullA);
    await createBot(BOT_PREFIX + 'mask-b', fullB);
    const { base } = await start();

    const unauth = await fetch(base + '/api/state');
    expect(unauth.status).toBe(401);
    const unauthText = await unauth.text();
    expect(unauthText).not.toContain(fullA);
    expect(unauthText).not.toContain(fullB);

    const [stateRes, botRes, overviewRes] = await Promise.all([
      getAuth(base, '/api/state'),
      getAuth(base, '/api/bots/' + BOT_PREFIX + 'mask-a'),
      getAuth(base, '/api/overview'),
    ]);
    expect([stateRes.status, botRes.status, overviewRes.status]).toEqual([200, 200, 200]);
    const [stateText, botText, overviewText] = await Promise.all([stateRes.text(), botRes.text(), overviewRes.text()]);
    for (const text of [stateText, botText, overviewText]) {
      expect(text).not.toContain(fullA);
      expect(text).not.toContain(fullB);
      expect(text).not.toMatch(/NT-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}/i);
    }
    expect(stateText).toContain('NT-••••-••••-••••-DDDD');
    expect(stateText).toContain('NT-••••-••••-••••-4444');
    expect(botText).toContain('NT-••••-••••-••••-DDDD');
  });

  it('ne rejoue jamais une cle dans les reponses plan, prolongation, liaison et deliaison', async () => {
    const original = 'NT-ABCD-EF01-2345-6789';
    const replacement = 'nt-5555-6666-7777-8888';
    const normalized = 'NT-5555-6666-7777-8888';
    const botId = BOT_PREFIX + 'flow';
    await createBot(botId, original);
    const { base } = await start();
    const path = '/api/bots/' + botId;

    const monthlyRes = await post(base, path + '/plan', { plan: 'monthly' });
    expect(monthlyRes.status).toBe(200);
    const monthlyText = await monthlyRes.text();
    expect(monthlyText).not.toContain(original);
    expect(monthlyText).not.toContain(normalized);
    expect(monthlyText).toContain('••••-6789');

    const renewRes = await post(base, path + '/licence/renew', { days: 5 });
    expect(renewRes.status).toBe(200);
    const renewText = await renewRes.text();
    expect(renewText).not.toContain(original);
    expect(renewText).toContain('••••-6789');

    const linkRes = await post(base, path + '/licence/link', { licenceKey: replacement });
    expect(linkRes.status).toBe(200);
    const linkText = await linkRes.text();
    expect(linkText).not.toContain(replacement.toUpperCase());
    expect(linkText).not.toContain(replacement.toLowerCase());
    expect(linkText).toContain('••••-8888');
    expect((await prisma.bot.findUnique({ where: { id: botId } }))?.licenceKey).toBe(normalized);

    const unlinkRes = await post(base, path + '/licence/unlink', { confirmation: 'DELIER' });
    expect(unlinkRes.status).toBe(200);
    const unlinkText = await unlinkRes.text();
    expect(unlinkText).not.toContain(normalized);
    expect(unlinkText).not.toContain(original);
    expect(JSON.parse(unlinkText)).toMatchObject({ degraded: true, licence: 'non liee', licenceStatus: 'SUSPENDED', premium: false });
    const row = await prisma.bot.findUnique({ where: { id: botId } });
    expect(row?.licenceKey).toBeNull();
    expect(row?.plan).toBe('free');
  });

  it('masque une cle presente dans une erreur d envoi prive sans jamais la retourner', async () => {
    const full = 'NT-DEAD-BEEF-CAFE-1234';
    await createBot(BOT_PREFIX + 'reveal-fail', full);
    const { base } = await start({
      sendLicenceDm: async () => { throw new Error('envoi Discord refuse pour ' + full); },
    });
    const path = '/api/bots/' + BOT_PREFIX + 'reveal-fail/licence/reveal';
    const noConfirm = await post(base, path, {});
    expect(noConfirm.status).toBe(400);
    expect(await noConfirm.text()).not.toContain(full);

    const failed = await post(base, path, { confirm: true });
    expect(failed.status).toBe(400);
    const failedText = await failed.text();
    expect(failedText).not.toContain(full);
    expect(failedText).not.toMatch(/NT-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}/i);
    expect(failedText).toContain('••••-1234');
  });

  it('refuse une licence deja liee a un autre bot sans rejouer la cle', async () => {
    const taken = 'NT-9999-8888-7777-6666';
    await createBot(BOT_PREFIX + 'owner', taken);
    await createBot(BOT_PREFIX + 'other', 'NT-0000-0000-0000-0001');
    const { base } = await start();
    const res = await post(base, '/api/bots/' + BOT_PREFIX + 'other/licence/link', { licenceKey: taken.toLowerCase() });
    expect(res.status).toBe(409);
    const text = await res.text();
    expect(text).not.toContain(taken);
    expect(text).toContain('deja liee');
    expect((await prisma.bot.findUnique({ where: { id: BOT_PREFIX + 'other' } }))?.licenceKey).toBe('NT-0000-0000-0000-0001');
  });

  it('applique le quota RP en gratuit : premiere extension admise, deuxieme refusee, autres modules et desactivation libres', async () => {
    const botId = BOT_PREFIX + 'quota-free';
    await createBot(botId, 'NT-AAAA-1111-BBBB-2222');
    const { base, setModuleCalls } = await start();
    const modulePath = (name: string) => '/api/bots/' + botId + '/modules/' + name;

    const first = await post(base, modulePath('school-rp'), { enabled: true });
    expect(first.status).toBe(200);
    expect(setModuleCalls).toEqual([{ botId, name: 'school-rp', enabled: true }]);

    const stateRes = await getAuth(base, '/api/state');
    const stateBody = JSON.parse(await stateRes.text()) as { bots: Array<{ id: string; planLabel: string; premium: boolean; rpQuota: { premium: boolean; limit: number | null; used: number; remaining: number | null; enforced: boolean } }> };
    const row = stateBody.bots.find((b) => b.id === botId);
    expect(row).toMatchObject({ planLabel: 'gratuit', premium: false, rpQuota: { premium: false, limit: 1, used: 1, remaining: 0, enforced: true } });

    const second = await post(base, modulePath('school-rp-2'), { enabled: true });
    expect(second.status).toBe(403);
    expect(await second.text()).toContain('quota extensions RP');
    expect(setModuleCalls).toHaveLength(1);

    const nonRp = await post(base, modulePath('logs'), { enabled: true });
    expect(nonRp.status).toBe(200);
    expect(setModuleCalls).toEqual([
      { botId, name: 'school-rp', enabled: true },
      { botId, name: 'logs', enabled: true },
    ]);

    const same = await post(base, modulePath('school-rp'), { enabled: true });
    expect(same.status).toBe(200);

    const disabled = await post(base, modulePath('school-rp'), { enabled: false });
    expect(disabled.status).toBe(200);
    const replacement = await post(base, modulePath('school-rp-2'), { enabled: true });
    expect(replacement.status).toBe(200);
    expect(setModuleCalls.some((c) => c.name === 'school-rp-2' && c.enabled)).toBe(true);
  });

  it('leve le quota RP avec Premium mensuel et a vie', async () => {
    const monthlyBot = BOT_PREFIX + 'quota-monthly';
    await createBot(monthlyBot, 'NT-1234-1234-1234-1234');
    const { base, setModuleCalls } = await start();
    const monthlyPath = '/api/bots/' + monthlyBot;
    const upgrade = await post(base, monthlyPath + '/plan', { plan: 'monthly' });
    expect(upgrade.status).toBe(200);

    for (const name of ['school-rp', 'school-rp-2', 'rp-staff']) {
      const res = await post(base, monthlyPath + '/modules/' + name, { enabled: true });
      expect(res.status).toBe(200);
    }
    expect(setModuleCalls.filter((c) => c.botId === monthlyBot)).toHaveLength(3);

    const lifeBot = BOT_PREFIX + 'quota-life';
    await createBot(lifeBot, 'NT-4321-4321-4321-4321');
    expect((await post(base, '/api/bots/' + lifeBot + '/plan', { plan: 'lifetime' })).status).toBe(200);
    const allowed = await post(base, '/api/bots/' + lifeBot + '/modules/school-rp-3', { enabled: true });
    expect(allowed.status).toBe(200);

    const stateRes = await getAuth(base, '/api/state');
    const stateBody = JSON.parse(await stateRes.text()) as { bots: Array<{ id: string; premium: boolean; rpQuota: { limit: number | null; used: number; enforced: boolean } }> };
    const monthly = stateBody.bots.find((b) => b.id === monthlyBot);
    expect(monthly?.premium).toBe(true);
    expect(monthly?.rpQuota).toMatchObject({ limit: null, used: 3, enforced: false });
  });

  it('reste en quota gratuit apres deliaison et bloque une nouvelle extension RP', async () => {
    const botId = BOT_PREFIX + 'quota-unlinked';
    await createBot(botId, 'NT-7777-7777-7777-7777');
    const { base, setModuleCalls } = await start();
    await post(base, '/api/bots/' + botId + '/plan', { plan: 'lifetime' });
    expect((await post(base, '/api/bots/' + botId + '/modules/school-rp', { enabled: true })).status).toBe(200);
    expect((await post(base, '/api/bots/' + botId + '/modules/school-rp-2', { enabled: true })).status).toBe(200);
    expect((await post(base, '/api/bots/' + botId + '/licence/unlink', { confirm: true })).status).toBe(200);
    const before = setModuleCalls.length;
    const blocked = await post(base, '/api/bots/' + botId + '/modules/school-rp-3', { enabled: true });
    expect(blocked.status).toBe(403);
    expect(setModuleCalls).toHaveLength(before);
    const stateRes = await getAuth(base, '/api/state');
    const body = JSON.parse(await stateRes.text()) as { bots: Array<{ id: string; licence: string; licenceStatus: string; premium: boolean; rpQuota: { limit: number | null; used: number; enforced: boolean } }> };
    const row = body.bots.find((b) => b.id === botId);
    expect(row).toMatchObject({ licence: 'non liee', licenceStatus: 'SUSPENDED', premium: false, rpQuota: { limit: 1, used: 2, enforced: true } });
  });

  it('expose un etat vide explicite dans le panel quand automation_definitions est vide', async () => {
    const snapshot = {
      title: 'Centre admin — Automatisations', enabled: true, botId: 'discord', updatedAt: '2026-12-20T16:00:00.000Z',
      automationsLoaded: 0,
      status: { eventsReceived: 0, dispatched: 0, executed: 0, skipped: 0, failed: 0, blockedLoops: 0, ignoredBotMessages: 0, ignoredDuplicates: 0, ignoredWhileDisabled: 0, lastEventAt: null, lastDispatchAt: null, lastError: null },
      journal: [],
    };
    const { base } = await start({ automations: () => snapshot });
    const res = await getAuth(base, '/api/automations');
    expect(res.status).toBe(200);
    const text = await res.text();
    const body = JSON.parse(text) as { title: string; enabled: boolean; automationsLoaded: number; journal: unknown[]; status: { executed: number; failed: number } };
    expect(body).toMatchObject({ title: 'Centre admin — Automatisations', enabled: true, automationsLoaded: 0, journal: [] });
    expect(body.status).toMatchObject({ executed: 0, failed: 0 });
    expect(text).not.toContain('[object Object]');

    const jsRes = await fetch(base + '/app.js');
    expect(jsRes.status).toBe(200);
    const js = await jsRes.text();
    expect(js).toContain('automation_definitions est vide');
    expect(js).toContain('Aucune execution journalisee pour le moment.');
    expect(js).toContain("badge('chargees : '+(a.automationsLoaded||0)");
  });
});
