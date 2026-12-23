import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@nomite/database', () => ({ prisma: new Proxy({}, { get: () => ({ findMany: vi.fn(async () => []), findUnique: vi.fn(async () => null), findFirst: vi.fn(async () => null), create: vi.fn(async () => ({})), upsert: vi.fn(async () => ({})), update: vi.fn(async () => ({})), delete: vi.fn(async () => true), deleteMany: vi.fn(async () => ({ count: 0 })), count: vi.fn(async () => 0) }) }), sanctionEvents: { on: () => {} } }));

import {
  AI_USAGE_BUDGET,
  AI_USAGE_THRESHOLDS,
  AiUsageBudget,
  aiUsageModuleId,
  defaultStoredAiConfig,
  handleAiAdminRequest,
  normalizeAiConfigInput,
  saveStoredAiConfig,
  type AiPrismaLike,
  type AiRuntime,
  type AiUsagePersistPort,
  type AiUsagePersistRow,
} from './ai-assistant';
import { CHANGELOG, VERSION } from './changelog';
import { REGISTRY, SLASH_JSON } from './commands';
import { planSlashSync } from './slash-sync';

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');
const KEY = 'gsk_test_secret_v296_1234567890';
const ENC = 'test-encryption-key-v296';
const NOW = Date.UTC(2026, 0, 1, 12, 0, 0);
const guilds = [{ botId: 'bot-1', botName: 'Bot', guildId: 'guild-1', guildName: 'Serveur test', memberCount: 10 }];

function usageStore() {
  const rows = new Map<string, AiUsagePersistRow>();
  const port: AiUsagePersistPort = {
    findMany: async () => [...rows.values()],
    findUnique: async (args: any) => rows.get(String(args?.where?.guildId_moduleId?.guildId) + '|' + String(args?.where?.guildId_moduleId?.moduleId)) ?? null,
    upsert: async (args: any) => {
      const w = args.where.guildId_moduleId;
      const key = String(w.guildId) + '|' + String(w.moduleId);
      const prev = rows.get(key);
      const row = prev ? { ...prev, ...args.update } : { ...args.create };
      rows.set(key, row);
      return row;
    },
  };
  return { rows, port };
}

function brokenStore() {
  const port = {
    findMany: async (): Promise<AiUsagePersistRow[]> => { throw new Error('store down'); },
    findUnique: async (): Promise<AiUsagePersistRow | null> => { throw new Error('store down'); },
    upsert: async (): Promise<unknown> => { throw new Error('store down'); },
  };
  return port as AiUsagePersistPort;
}

function memoryPrisma() {
  const rows = new Map<string, any>();
  const prisma = {
    moduleSettings: {
      findUnique: async (args: any) => {
        const w = args.where.guildId_moduleId;
        return rows.get(String(w.guildId) + '|' + String(w.moduleId)) ?? null;
      },
      findMany: async () => [...rows.values()],
      upsert: async (args: any) => {
        const w = args.where.guildId_moduleId;
        const key = String(w.guildId) + '|' + String(w.moduleId);
        const prev = rows.get(key);
        const row = prev ? { ...prev, ...args.update } : { ...args.create };
        rows.set(key, row);
        return row;
      },
    },
  };
  return { rows, prisma: prisma as unknown as AiPrismaLike };
}

function configWith(overrides: Record<string, unknown> = {}) {
  return normalizeAiConfigInput({
    enabled: true,
    provider: 'groq',
    model: 'llama-3.1-8b-instant',
    apiKey: KEY,
    ticketTriageOnOpen: true,
    ...overrides,
  }, defaultStoredAiConfig(), ENC);
}

describe('V2-96 persistance des quotas IA et seuils 80 / 100', () => {
  it('restaure les compteurs du jour apres un redemarrage simule', async () => {
    const store = usageStore();
    const before = new AiUsageBudget(() => NOW);
    before.attachStore(store.port);
    for (let i = 0; i < 3; i += 1) {
      expect(before.reserve({ botId: 'bot-1', guildId: 'guild-1', requestsCap: 5, tokensCap: 5000, estimatedTokens: 100, now: NOW }).ok).toBe(true);
    }
    expect(await before.flush(store.port, NOW)).toBe(true);
    expect(store.rows.size).toBe(1);
    expect([...store.rows.keys()]).toEqual(['guild-1|' + aiUsageModuleId('bot-1')]);
    const saved = JSON.stringify([...store.rows.values()]);
    expect(saved).toContain('2026-01-01');
    expect(saved).not.toContain(KEY);

    const after = new AiUsageBudget(() => NOW);
    expect(await after.hydrate(store.port, NOW)).toBe(1);
    const snap = after.snapshot('bot-1', 'guild-1', 5, 5000, NOW);
    expect(snap).toMatchObject({ requests: 3, tokens: 300, requestsCap: 5, tokensCap: 5000, level: 'none', cutoff: false });
    expect(snap.requestsPercent).toBe(60);
    expect(snap.persistence.mode).toBe('persisted');
    expect(snap.persistence.lastSyncAt).toBe(new Date(NOW).toISOString());
  });

  it('declenche l alerte a 80 % puis la coupure a 100 %', async () => {
    const store = usageStore();
    const budget = new AiUsageBudget(() => NOW);
    budget.attachStore(store.port);
    for (let i = 0; i < 4; i += 1) {
      expect(budget.reserve({ botId: 'bot-1', guildId: 'guild-1', requestsCap: 5, tokensCap: 100000, estimatedTokens: 10, now: NOW }).ok).toBe(true);
    }
    const warn = budget.snapshot('bot-1', 'guild-1', 5, 100000, NOW);
    expect(warn).toMatchObject({ requests: 4, requestsPercent: 80, level: 'warn', cutoff: false });
    expect(warn.alerts).toContain('requetes 80 %');
    const last = budget.reserve({ botId: 'bot-1', guildId: 'guild-1', requestsCap: 5, tokensCap: 100000, estimatedTokens: 10, now: NOW });
    expect(last.ok).toBe(true);
    const full = budget.snapshot('bot-1', 'guild-1', 5, 100000, NOW);
    expect(full).toMatchObject({ requests: 5, requestsPercent: 100, level: 'critical', cutoff: true, cutoffReason: 'requests' });
    expect(full.alerts).toContain('requetes 100 %');
    const blocked = budget.reserve({ botId: 'bot-1', guildId: 'guild-1', requestsCap: 5, tokensCap: 100000, estimatedTokens: 10, now: NOW });
    expect(blocked).toMatchObject({ ok: false, code: 'quota_exceeded', reason: 'requests' });
    expect(AI_USAGE_THRESHOLDS).toEqual({ warn: 0.8, critical: 1 });
  });

  it('alerte aussi sur les tokens estimes', () => {
    const budget = new AiUsageBudget(() => NOW);
    expect(budget.reserve({ botId: 'bot-1', guildId: 'guild-1', requestsCap: 10, tokensCap: 1000, estimatedTokens: 800, now: NOW }).ok).toBe(true);
    const warn = budget.snapshot('bot-1', 'guild-1', 10, 1000, NOW);
    expect(warn).toMatchObject({ tokens: 800, tokensPercent: 80, level: 'warn' });
    expect(warn.alerts).toContain('tokens 80 %');
    expect(budget.reserve({ botId: 'bot-1', guildId: 'guild-1', requestsCap: 10, tokensCap: 1000, estimatedTokens: 200, now: NOW }).ok).toBe(true);
    const full = budget.snapshot('bot-1', 'guild-1', 10, 1000, NOW);
    expect(full).toMatchObject({ tokens: 1000, tokensPercent: 100, level: 'critical', cutoff: true, cutoffReason: 'tokens' });
    expect(full.alerts).toContain('tokens 100 %');
  });

  it('reste en memoire sans erreur si le stockage est indisponible', async () => {
    const budget = new AiUsageBudget(() => NOW);
    expect(await budget.hydrate(brokenStore(), NOW)).toBe(0);
    expect(budget.reserve({ botId: 'bot-1', guildId: 'guild-1', requestsCap: 2, tokensCap: 1000, estimatedTokens: 10, now: NOW }).ok).toBe(true);
    expect(budget.snapshot('bot-1', 'guild-1', 2, 1000, NOW)).toMatchObject({ requests: 1, level: 'none' });
    expect(await budget.flush(brokenStore(), NOW)).toBe(false);
    expect(budget.persistence().mode).toBe('memory');
  });

  it('ignore les compteurs d un autre jour et remet a zero', async () => {
    const store = usageStore();
    store.rows.set('guild-1|' + aiUsageModuleId('bot-1'), {
      guildId: 'guild-1',
      moduleId: aiUsageModuleId('bot-1'),
      settings: { botId: 'bot-1', guildId: 'guild-1', dayKey: '2025-12-31', requests: 4, tokens: 400, updatedAt: '2025-12-31T23:00:00.000Z' },
    });
    const budget = new AiUsageBudget(() => NOW);
    expect(await budget.hydrate(store.port, NOW)).toBe(0);
    expect(budget.snapshot('bot-1', 'guild-1', 5, 5000, NOW)).toMatchObject({ requests: 0, tokens: 0, level: 'none' });
  });

  it('expose seuils, alertes et mode de persistance dans /api/admin/ai et la vue #ia', async () => {
    const mem = memoryPrisma();
    const cfg = configWith({ maxRequestsPerDay: 5, maxTokensPerDay: 5000 });
    await saveStoredAiConfig(mem.prisma, 'bot-1', 'guild-1', cfg);
    AI_USAGE_BUDGET.clear();
    for (let i = 0; i < 4; i += 1) {
      AI_USAGE_BUDGET.reserve({ botId: 'bot-1', guildId: 'guild-1', requestsCap: 5, tokensCap: 5000, estimatedTokens: 100, now: Date.now() });
    }
    const runtime: AiRuntime = { aiGuilds: () => guilds };
    const base = { method: 'GET', runtime, prisma: mem.prisma, readBody: async () => ({}) };
    const root = await handleAiAdminRequest({ ...base, path: '/api/admin/ai' });
    expect(root!.status).toBe(200);
    expect(root!.body.usageThresholds).toEqual({ warn: 80, critical: 100 });
    expect(Array.isArray(root!.body.usageAlerts)).toBe(true);
    expect((root!.body.usageAlerts as any[])[0]).toMatchObject({ botId: 'bot-1', guildId: 'guild-1', level: 'warn' });
    expect(root!.body.usagePersistence).toMatchObject({ mode: expect.stringMatching(/persisted|memory/) });
    const payload = JSON.stringify(root!.body);
    expect(payload).not.toContain(KEY);
    expect(payload).not.toContain('apiKeyEncrypted');

    const selected = await handleAiAdminRequest({ ...base, path: '/api/admin/ai/config', query: new URLSearchParams('botId=bot-1&guildId=guild-1') });
    expect(selected!.status).toBe(200);
    expect(selected!.body).toMatchObject({ usage: { requests: 4, requestsCap: 5, requestsPercent: 80, level: 'warn' } });
    expect(JSON.stringify(selected!.body)).not.toContain(KEY);

    const panel = read('apps/bot/src/ai-assistant-panel.ts');
    expect(panel).toContain('Budget journalier du serveur');
    expect(panel).toContain('ALERTE 80 %');
    expect(panel).toContain('COUPE 100 %');
    expect(panel).toContain('persistant');
    expect(panel).toContain('memoire (repli)');
    expect(panel).not.toContain('apiKeyEncrypted');
  });

  it('conserve slash 435/223/23, 25 migrations et la note V2-96', () => {
    expect(VERSION).toBe('0.6.0');
    expect(VERSION).toBe(CHANGELOG[0]?.version);
    expect(CHANGELOG.some((entry) => entry.points.join(' ').includes('V2-96'))).toBe(true);
    const note = read('docs/v2-96-quota-persistence.md');
    expect(note).toContain('V2-96');
    expect(note).toContain('435 / 223 / 23');
    expect(note).toContain('25');
    expect(note).toContain('/api/admin/ai');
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
  });
});
