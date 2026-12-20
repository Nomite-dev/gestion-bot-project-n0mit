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
        const start = args?.where?.id?.startsWith;
        if (!start) return { count: 0 };
        const before = bots.length;
        for (let i = bots.length - 1; i >= 0; i -= 1) if (String(bots[i]?.id).startsWith(start)) bots.splice(i, 1);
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

async function start(automations?: () => unknown, partners?: () => unknown): Promise<string> {
  const server = startServer({
    port: 0,
    adminToken: ADMIN_TOKEN,
    bots: fakeBots(),
    automations,
    partners,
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

describe('V2-21 — etat Partenariats dans le panel integre', () => {
  it('expose un etat masque, neutralise les mentions et ne fuit aucune cle', async () => {
    await (prisma.bot as any).create({ data: { id: BOT_ID, name: 'Bot V220' } });
    const rawKey = ['vhp', 'panel', 'secret', 'value'].join('_');
    const now = new Date().toISOString();
    const base = await start(automationSnapshot, () => ({
      configured: true, running: true, connected: true, apiKey: rawKey,
      keyMasked: 'vhp_••••••••', baseUrl: 'https://api.ac-victorhugo.fr', lastId: 57,
      lastPollAt: now, lastSuccessAt: now, lastEventAt: now, lastEventType: 'accepted',
      lastError: 'Authorization: Bearer partner-error-secret', eventsProcessed: 4, duplicatesIgnored: 1,
      byType: { request: 1, accepted: 2, ended: 1 }, pendingRequests: 1, activeLinks: 1,
      requests: [{ id: 42, status: 'pending', direction: 'in', peer: { code: 'VH-8HHWMJ', name: 'Academie', pub: 'Demande @everyone' } }],
      links: [{ id: 43, status: 'active', direction: 'in', peer: { code: 'VH-7K3Q9P', name: 'Gaming FR', pub: 'Venez @everyone et @here' } }],
    }));
    const res = await fetch(base + '/api/panel-ops', { headers: { 'x-admin-token': ADMIN_TOKEN } });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain(rawKey);
    expect(text).not.toContain('partner-error-secret');
    expect(text).toContain('[REDACTED]');
    const body = JSON.parse(text) as any;
    expect(body.partners).toMatchObject({
      configured: true, running: true, connected: true, keyMasked: 'vhp_••••••••',
      lastId: 57, lastEventType: 'accepted', eventsProcessed: 4, duplicatesIgnored: 1,
      pendingRequests: 1, activeLinks: 1,
    });
    expect(body.partners.byType).toMatchObject({ request: 1, accepted: 2, ended: 1 });
    expect(body.partners.lastError).toContain('[REDACTED]');
    const linkPub = body.partners.links[0].peer.pub as string;
    expect(linkPub).not.toContain('@everyone');
    expect(linkPub).not.toContain('@here');
    expect(linkPub).toContain('@\u200beveryone');
    const requestPub = body.partners.requests[0].peer.pub as string;
    expect(requestPub).not.toContain('@everyone');
    expect(requestPub).toContain('@\u200beveryone');
  });

  it('sert la carte Partenariats inter-serveurs dans le panel integre', async () => {
    const base = await start(automationSnapshot);
    const res = await fetch(base + '/app.js');
    expect(res.status).toBe(200);
    const js = await res.text();
    expect(js).toContain('function opsPartnersCard');
    expect(js).toContain('Partenariats inter-serveurs');
    expect(js).not.toContain('Victor Hugo');
    expect(js).toContain('h+=opsPartnersCard();');
    expect(js).toContain('p.keyMasked');
    expect(js).toContain('last_id');
  });

  it('reste sur un etat non configure quand le runtime absent', async () => {
    await (prisma.bot as any).create({ data: { id: BOT_ID, name: 'Bot V220' } });
    const base = await start(automationSnapshot);
    const res = await fetch(base + '/api/panel-ops', { headers: { 'x-admin-token': ADMIN_TOKEN } });
    expect(res.status).toBe(200);
    const body = JSON.parse(await res.text()) as any;
    expect(body.partners).toMatchObject({ configured: false, running: false, connected: false, keyMasked: null, lastId: 0, pendingRequests: 0, activeLinks: 0 });
    expect(body.partners.links).toEqual([]);
  });
});
