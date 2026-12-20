import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { prisma } from '@nomite/database';
import { startServer, type HealthPayload } from './http';

vi.mock('@nomite/database', () => {
  type Row = Record<string, any>;
  const bots: Row[] = [];
  const botEvents: Row[] = [];
  const presetRows: Row[] = [
    {
      id: 'discord:*:preset:starter-accueil-membre', botId: 'discord', guildId: '*',
      name: 'Accueil des nouveaux membres', enabled: true, createdBy: 'preset:starter-accueil-membre',
    },
    {
      id: 'discord:g1:preset:starter-ticket-ouvert', botId: 'discord', guildId: 'g1',
      name: 'Suivi des tickets ouverts', enabled: true, createdBy: 'preset:starter-ticket-ouvert',
    },
  ];
  const moduleSettings: Row[] = [
    { guildId: 'g1', moduleId: 'v220-test-bot:school-rp', enabled: true, settings: {} },
  ];
  const findBot = (where: any): Row | undefined => bots.find((b: Row) => b.id === where?.id);
  const prisma = {
    bot: {
      findMany: async (_args?: any) => [...bots].sort((a: Row, b: Row) => a.createdAt.getTime() - b.createdAt.getTime()),
      findUnique: async (args: any) => findBot(args?.where) ?? null,
      create: async (args: any) => {
        const data = args?.data ?? {};
        const at = new Date();
        const row: Row = {
          id: data.id ?? 'v220-bot-' + (bots.length + 1), name: data.name ?? 'Bot', mode: data.mode ?? 'PUBLIC_SHARED',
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
      deleteMany: async (args?: any) => {
        const where = args?.where ?? {};
        const start = typeof where.id?.startsWith === 'string' ? where.id.startsWith : null;
        const exact = typeof where.id === 'string' ? where.id : null;
        if (!start && !exact) return { count: 0 };
        const before = bots.length;
        for (let i = bots.length - 1; i >= 0; i -= 1) {
          const id = String(bots[i]?.id ?? '');
          if ((start && id.startsWith(start)) || (exact && id === exact)) bots.splice(i, 1);
        }
        return { count: before - bots.length };
      },
    },
    moduleSettings: {
      findMany: async (args?: any) => {
        const where = args?.where ?? {};
        return moduleSettings.filter((row: Row) => (
          (!where.guildId || row.guildId === where.guildId)
          && (!where.moduleId?.startsWith || String(row.moduleId).startsWith(where.moduleId.startsWith))
        ));
      },
      findUnique: async (args?: any) => {
        const key = args?.where?.guildId_moduleId;
        if (!key) return null;
        return moduleSettings.find((row: Row) => row.guildId === key.guildId && row.moduleId === key.moduleId) ?? null;
      },
    },
    botModule: {
      findMany: async (args?: any) => {
        const where = args?.where ?? {};
        if (where.enabled === true) return [];
        return [];
      },
    },
    botEvent: {
      create: async (args: any) => {
        const data = args?.data ?? {};
        const row: Row = { id: botEvents.length + 1, kind: data.kind, message: data.message, createdAt: new Date() };
        botEvents.push(row);
        return row;
      },
      findMany: async (args?: any) => [...botEvents].reverse().slice(0, typeof args?.take === 'number' ? args.take : 100),
    },
    automationDefinitionRecord: {
      findMany: async (args?: any) => {
        const botId = args?.where?.botId;
        return presetRows.filter((row: Row) => !botId || row.botId === botId);
      },
    },
    guildConfig: {
      findUnique: async (args?: any) => {
        const key = args?.where?.botId_guildId;
        if (!key || key.botId !== 'v220-test-bot' || key.guildId !== 'g1') return null;
        return { botId: 'v220-test-bot', guildId: 'g1', welcomeChannelId: 'c1', logChannelId: 'c2' };
      },
    },
    reactionRole: { findMany: async () => [] },
    $queryRaw: async (..._args: any[]) => [{ ok: 1 }],
  };
  return { prisma };
});

const ADMIN_TOKEN = 'test-admin-token-v220';
const BOT_ID = 'v220-test-bot';
const FULL_LICENCE = 'NT-AAAA-BBBB-CCCC-DDDD';
const JOURNAL_LICENCE = 'NT-9999-8888-7777-6666';
const servers: Server[] = [];

function fakeBots() {
  const list = [{
    id: BOT_ID, name: 'Bot V220', ready: true, guilds: 1, guildList: [{ id: 'g1', name: 'Serveur Test' }],
    tag: 'Bot V220#0001', pingMs: 12, startedAt: Date.now() - 5000, prefixEnabled: true,
  }];
  const state = {
    list: () => list,
    guildsOf: (_botId: string) => [{ id: 'g1', name: 'Serveur Test' }],
    channelsOf: (_botId: string, _guildId: string) => [
      { id: 'c1', name: 'accueil' },
      { id: 'c2', name: 'journal' },
    ],
    rolesOf: (_botId: string, _guildId: string) => [{ id: 'r1', name: 'Membre' }],
  };
  return state as unknown as Parameters<typeof startServer>[0]['bots'];
}

async function start(automations?: () => unknown): Promise<string> {
  const server = startServer({
    port: 0,
    adminToken: ADMIN_TOKEN,
    bots: fakeBots(),
    automations,
    health: async (): Promise<HealthPayload> => ({
      ok: true, status: 'ok', guilds: 1, pingMs: 12, uptimeSec: 321, version: '0.1.1', revision: 'b2e89b88',
      modules: [
        { id: 'school-rp', version: '2.0.0', cut: false },
        { id: 'logs', version: '1.2.0', cut: true },
      ],
      automations: { enabled: true, automationsLoaded: 4, status: { failed: 1, lastError: 'Authorization: Bearer health-secret-token' } },
    }),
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

async function cleanup() {
  await (prisma.bot as any).deleteMany({ where: { id: BOT_ID } }).catch(() => {});
}

beforeEach(async () => { await cleanup(); });
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
  await cleanup();
});

function automationSnapshot() {
  return {
    title: 'Centre admin — Automatisations',
    updatedAt: new Date().toISOString(),
    botId: 'discord',
    enabled: true,
    automationsLoaded: 4,
    status: {
      eventsReceived: 8, dispatched: 6, executed: 4, skipped: 2, failed: 1, blockedLoops: 0,
      ignoredBotMessages: 0, ignoredDuplicates: 0, ignoredWhileDisabled: 0,
      lastEventAt: new Date().toISOString(), lastDispatchAt: null,
      lastError: 'Bearer hidden-token-value token=other-hidden-value api_key=super-secret-value',
    },
    journal: [{
      at: new Date().toISOString(),
      automationName: 'Bearer hidden-token-value',
      eventId: 'evt-1', eventType: 'message_create', guildId: 'g1',
      actionType: 'audit_log', actionId: 'audit-1', status: 'failed',
      detail: 'api_key=leak-key-123 licence ' + JOURNAL_LICENCE,
      error: 'token=other-hidden-value', durationMs: 14,
    }],
  };
}

describe('V2-20 — supervision presets, licences/quotas RP et diagnostic dans le panel intégré', () => {
  it('refuse /api/panel-ops sans authentification', async () => {
    await (prisma.bot as any).create({ data: { id: BOT_ID, name: 'Bot V220', licenceKey: FULL_LICENCE } });
    const base = await start(automationSnapshot);
    const res = await fetch(base + '/api/panel-ops');
    expect(res.status).toBe(401);
    const text = await res.text();
    expect(text).not.toContain(FULL_LICENCE);
  });

  it('expose presets, automatisations, licences/quotas et diagnostic sans jamais exposer de secret', async () => {
    await (prisma.bot as any).create({ data: { id: BOT_ID, name: 'Bot V220', licenceKey: FULL_LICENCE, plan: 'monthly' } });
    const base = await start(automationSnapshot);
    const res = await fetch(base + '/api/panel-ops', { headers: { 'x-admin-token': ADMIN_TOKEN } });
    expect(res.status).toBe(200);
    const text = await res.text();
    for (const forbidden of [
      FULL_LICENCE, JOURNAL_LICENCE, 'hidden-token-value', 'other-hidden-value', 'super-secret-value',
      'leak-key-123', 'health-secret-token',
    ]) expect(text).not.toContain(forbidden);
    expect(text).toContain('NT-••••-••••-••••-DDDD');
    expect(text).toContain('[REDACTED]');

    const body = JSON.parse(text) as any;
    expect(body.presets).toMatchObject({ available: true, catalogCount: 4, installedCount: 2, enabledCount: 2 });
    expect(body.presets.items).toHaveLength(4);
    expect(body.presets.items.find((item: any) => item.id === 'starter-accueil-membre')).toMatchObject({
      installed: true, enabled: true, category: 'accueil', actions: 2,
    });
    expect(body.presets.items.find((item: any) => item.id === 'starter-aide-message')).toMatchObject({ installed: false });
    expect(body.presets.packs.find((pack: any) => pack.id === 'communaute')).toMatchObject({ installedCount: 1, ready: false });

    expect(body.automations).toMatchObject({ available: true, enabled: true, loaded: 4, ready: true });
    expect(body.automations.status.eventsReceived).toBe(8);
    expect(body.automations.lastError).toContain('[REDACTED]');
    expect(body.automations.journal).toHaveLength(1);
    expect(body.automations.journal[0].detail).toContain('NT-••••-••••-••••-6666');
    expect(body.automations.journal[0].detail).not.toContain(JOURNAL_LICENCE);

    expect(body.licences).toMatchObject({
      total: 1, active: 1, premium: 1, free: 0, grace: 0, expired: 0, rpUsed: 1,
      rpLimitedBots: 0, rpUnlimitedBots: 1,
    });
    expect(body.licences.bots[0]).toMatchObject({
      id: BOT_ID, name: 'Bot V220', plan: 'monthly', planLabel: 'mensuel', premium: true,
      licence: 'NT-••••-••••-••••-DDDD', licenceStatus: 'ACTIVE',
      rpQuota: { used: 1, limit: null, remaining: null, premium: true },
    });

    expect(body.diagnostics).toMatchObject({
      ok: true, bots: 1, online: 1, checks: { ok: 2, absent: 2, casse: 0 },
    });
    expect(body.diagnostics.entries).toHaveLength(1);
    expect(body.diagnostics.entries[0]).toMatchObject({ bot: 'Bot V220', guilds: 1, resume: { ok: 2, absent: 2, casse: 0 } });
    expect(body.diagnostics.server).toMatchObject({ statusLabel: expect.any(String), modulesTotal: 2, modulesActive: 1, modulesCut: ['logs'] });
  });

  it('sert un panel intégré qui charge la supervision et affiche les trois sections', async () => {
    const base = await start(automationSnapshot);
    const res = await fetch(base + '/app.js');
    expect(res.status).toBe(200);
    const js = await res.text();
    expect(js).toContain("api('/api/panel-ops')");
    expect(js).toContain('function opsSummary');
    expect(js).toContain('function opsPresetsCard');
    expect(js).toContain('function opsLicencesCard');
    expect(js).toContain('function opsDiagnosticCard');
    expect(js).toContain('Presets et packs');
    expect(js).toContain('Quotas RP et licences');
    expect(js).toContain('Diagnostic serveur');
    expect(js).toContain('S.ops');
    expect(js).toContain('maskLicence(m)');
  });

  it('reste dans un etat sur quand les automatisations ou les presets sont indisponibles', async () => {
    await (prisma.bot as any).create({ data: { id: BOT_ID, name: 'Bot V220', licenceKey: 'NT-1111-2222-3333-4444' } });
    const base = await start();
    const res = await fetch(base + '/api/panel-ops', { headers: { 'x-admin-token': ADMIN_TOKEN } });
    expect(res.status).toBe(200);
    const body = JSON.parse(await res.text()) as any;
    expect(body.automations).toMatchObject({ available: false, enabled: false, loaded: 0, ready: false });
    expect(body.presets.available).toBe(true);
    expect(body.diagnostics.bots).toBe(1);
  });
});
