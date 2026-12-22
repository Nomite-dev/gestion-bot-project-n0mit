import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@nomite/database', () => ({
  prisma: new Proxy({}, { get: () => ({ findMany: vi.fn(async () => []), findUnique: vi.fn(async () => null), findFirst: vi.fn(async () => null), create: vi.fn(async () => ({})), upsert: vi.fn(async () => ({})), update: vi.fn(async () => ({})), delete: vi.fn(async () => true), deleteMany: vi.fn(async () => ({ count: 0 })), count: vi.fn(async () => 0) }) }),
  sanctionEvents: { on: () => {} },
}));

import { buildServerHandoverReport, collectServerHandover, handleServerHandoverRequest, HANDOVER_CRITICAL_PERMISSIONS, HANDOVER_TEXT_MAX, type ServerDiscordFacts, type ServerHandoverPrismaLike } from './server-handover';
import { CHANGELOG, VERSION } from './changelog';
import { REGISTRY, SLASH_JSON } from './commands';
import { planSlashSync } from './slash-sync';

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');
const ALL_PERMISSIONS = HANDOVER_CRITICAL_PERMISSIONS.map((p) => p.flag);

function facts(overrides: Partial<ServerDiscordFacts> = {}): ServerDiscordFacts {
  return {
    botId: 'bot-1',
    botName: 'Bot test',
    guildId: '123456789012345678',
    guildName: 'Serveur test',
    memberCount: 42,
    permissions: [...ALL_PERMISSIONS],
    administrator: false,
    highestRolePosition: 8,
    highestRoleName: 'Bot test',
    highestRoleId: 'role-bot',
    roles: [
      { id: 'role-everyone', name: '@everyone', position: 0, managed: false, everyone: true },
      { id: 'role-bot', name: 'Bot test', position: 8, managed: false, everyone: false },
    ],
    channels: [
      { id: '111111111111111111', name: 'journaux', type: 0, parentId: null },
      { id: '222222222222222222', name: 'tickets', type: 0, parentId: null },
    ],
    ...overrides,
  };
}

const GOOD = {
  logChannelId: '111111111111111111',
  ticketChannelId: '222222222222222222',
  ticketCategoryId: null,
  blacklist: { available: true, enabled: true, entries: 3 },
  ai: { enabled: true, configured: true, provider: 'groq', model: 'llama-3.1-8b-instant', active: true },
};

function routeInput(overrides: Record<string, unknown> = {}) {
  return {
    method: 'POST',
    path: '/api/admin/handover/report',
    body: { botId: 'bot-1', guildId: '123456789012345678' },
    session: true,
    csrf: true,
    runtime: { serverFactsOf: () => facts() },
    prisma: {} as ServerHandoverPrismaLike,
    now: () => Date.UTC(2026, 11, 22, 21, 0, 0),
    ...overrides,
  };
}

describe('V2-97 passation serveur', () => {
  it('produit un rapport nominal sans secret et avec un texte borne', () => {
    const report = buildServerHandoverReport({ discord: facts(), ...GOOD }, Date.UTC(2026, 11, 22, 21, 0, 0));
    expect(report.ok).toBe(true);
    expect(report.partial).toBe(false);
    expect(report.counts).toEqual({ ok: 6, warn: 0, fail: 0, unknown: 0 });
    expect(report.checks.map((c) => c.id)).toEqual(['permissions', 'hierarchie', 'journal', 'tickets', 'blacklist', 'ia']);
    expect(report.text).toContain('Verdict : OK');
    expect(report.text.length).toBeLessThanOrEqual(HANDOVER_TEXT_MAX);
    expect(JSON.stringify(report)).not.toMatch(/gsk_[A-Za-z0-9]|Bearer\s+[A-Za-z0-9._-]{10,}|NT-[0-9A-F]{4}-/i);
  });

  it('detecte permissions manquantes, hierarchie anormale et cibles absentes', () => {
    const report = buildServerHandoverReport({
      discord: facts({
        permissions: ALL_PERMISSIONS.filter((p) => p !== 'BanMembers'),
        roles: [
          { id: 'role-everyone', name: '@everyone', position: 0, managed: false, everyone: true },
          { id: 'role-bot', name: 'Bot test', position: 3, managed: false, everyone: false },
          { id: 'role-admin', name: 'Admin', position: 9, managed: false, everyone: false },
        ],
        highestRolePosition: 3,
      }),
      logChannelId: '999999999999999999',
      ticketChannelId: '888888888888888888',
      ticketCategoryId: null,
      blacklist: { available: true, enabled: false, entries: 0 },
      ai: { enabled: true, configured: false, provider: 'openai', model: 'gpt-4o-mini', active: false },
    });
    expect(report.ok).toBe(false);
    expect(report.counts.fail).toBe(4);
    expect(report.counts.warn).toBe(2);
    expect(report.checks.find((c) => c.id === 'permissions')?.detail).toContain('Bannir');
    expect(report.checks.find((c) => c.id === 'hierarchie')?.etat).toBe('warn');
    expect(report.checks.find((c) => c.id === 'journal')?.etat).toBe('fail');
    expect(report.checks.find((c) => c.id === 'tickets')?.etat).toBe('fail');
    expect(report.checks.find((c) => c.id === 'ia')?.etat).toBe('fail');
  });

  it('signale les sources indisponibles sans faux succes', async () => {
    const report = await collectServerHandover({
      runtime: { serverFactsOf: () => facts() },
      prisma: {
        guildConfig: { findUnique: async () => { throw new Error('db down'); } },
        moduleSettings: { findUnique: async () => { throw new Error('db down'); } },
      },
      botId: 'bot-1',
      guildId: '123456789012345678',
      now: () => Date.UTC(2026, 11, 22, 21, 0, 0),
    });
    expect(report.ok).toBe(false);
    expect(report.partial).toBe(true);
    expect(report.counts.unknown).toBe(1);
    expect(report.checks.find((c) => c.id === 'ia')?.etat).toBe('warn');
    expect(report.text).toContain('PARTIEL');
  });

  it('rejette sans session puis sans CSRF, et ne renvoie aucun secret', async () => {
    const noSession = await handleServerHandoverRequest(routeInput({ session: false }) as never);
    expect(noSession?.status).toBe(403);
    expect(noSession?.body.code).toBe('session_required');
    const noCsrf = await handleServerHandoverRequest(routeInput({ csrf: false }) as never);
    expect(noCsrf?.status).toBe(403);
    expect(noCsrf?.body.code).toBe('csrf_invalid');
    const ok = await handleServerHandoverRequest(routeInput() as never);
    expect(ok?.status).toBe(200);
    expect((ok?.body.report as any).partial).toBe(true);
    expect((ok?.body.report as any).ok).toBe(false);
    expect(JSON.stringify(ok?.body)).not.toMatch(/gsk_[A-Za-z0-9]|Bearer\s+[A-Za-z0-9._-]{10,}|NT-[0-9A-F]{4}-/i);
    const exported = await handleServerHandoverRequest(routeInput({ path: '/api/admin/handover/export' }) as never);
    expect(exported?.status).toBe(200);
    expect(String(exported?.body.text).length).toBeLessThanOrEqual(HANDOVER_TEXT_MAX);
    expect(String(exported?.body.filename)).toMatch(/^passation-123456789012345678-2026-12-22\.txt$/);
  });

  it('retourne 503 quand le runtime Discord est indisponible', async () => {
    const out = await handleServerHandoverRequest(routeInput({ runtime: { serverFactsOf: () => { throw new Error('offline'); } } }) as never);
    expect(out?.status).toBe(503);
    expect(out?.body).toMatchObject({ ok: false, code: 'diagnostic_unavailable' });
  });

  it('conserve le catalogue, les migrations et la version', () => {
    expect(VERSION).toBe('0.3.30');
    expect(VERSION).toBe(CHANGELOG[0]?.version);
    const rappelPayload = { name: 'rappel', description: 'Creer, lister ou annuler un rappel personnel borne.', options: [{ type: 3, name: 'action', description: 'Action', required: true, choices: [{ name: 'Creer', value: 'creer' }] }] };
    const autresModules = Array.from({ length: 19 }, (_, i) => ({ name: 'module-neutre-' + String(i + 1).padStart(2, '0'), description: 'Commande de module existante' }));
    const plan = planSlashSync({ moduleCommands: [rappelPayload, ...autresModules], botCommands: SLASH_JSON });
    expect(REGISTRY.all()).toHaveLength(415);
    expect(SLASH_JSON).toHaveLength(415);
    expect(plan.counts.available).toBe(435);
    expect(plan.counts.unique).toBe(223);
    expect(plan.counts.skipped).toBe(23);
    const migrations = readdirSync(join(ROOT, 'packages/database/prisma/migrations'), { withFileTypes: true }).filter((entry) => entry.isDirectory() && readFileSync(join(ROOT, 'packages/database/prisma/migrations', entry.name, 'migration.sql'), 'utf8').length > 0).length;
    expect(migrations).toBe(25);
    expect(read('apps/bot/src/http.ts')).toContain('/api/admin/handover');
  });
});
