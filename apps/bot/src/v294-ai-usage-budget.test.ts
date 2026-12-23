import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@nomite/database', () => ({ prisma: new Proxy({}, { get: () => ({ findMany: vi.fn(async () => []), findUnique: vi.fn(async () => null), findFirst: vi.fn(async () => null), create: vi.fn(async () => ({})), upsert: vi.fn(async () => ({})), update: vi.fn(async () => ({})), delete: vi.fn(async () => true), deleteMany: vi.fn(async () => ({ count: 0 })), count: vi.fn(async () => 0) }) }), sanctionEvents: { on: () => {} } }));

import {
  AI_LIMITS,
  AI_USAGE_BUDGET,
  AiUsageBudget,
  callAiProvider,
  defaultStoredAiConfig,
  estimateAiTokens,
  handleAiAdminRequest,
  normalizeAiConfigInput,
  parseStoredAiConfig,
  publicAiConfig,
  saveStoredAiConfig,
  autoTriageTicketOnOpen,
  AiOpenTriageStore,
  AiRequestLimiter,
  type AiFetch,
  type AiPrismaLike,
  type AiRuntime,
} from './ai-assistant';
import { CHANGELOG, VERSION } from './changelog';
import { REGISTRY, SLASH_JSON } from './commands';
import { planSlashSync } from './slash-sync';

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');
const KEY = 'gsk_test_secret_1234567890abcdef';
const ENC = 'test-encryption-key-v294';
const guilds = [{ botId: 'bot-1', botName: 'Bot', guildId: 'guild-1', guildName: 'Serveur test', memberCount: 10 }];

function memoryPrisma() {
  const rows = new Map<string, any>();
  const prisma = {
    moduleSettings: {
      findUnique: async (args: any) => {
        const w = args.where.guildId_moduleId;
        return rows.get(String(w.guildId) + '|' + String(w.moduleId)) ?? null;
      },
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

function okFetch(content = 'reponse IA utile') {
  const calls: Array<{ url: string; body: any }> = [];
  const fetchImpl: AiFetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content } }] }) };
  };
  return { calls, fetchImpl };
}

function triageFetch() {
  return okFetch(JSON.stringify({ summary: 'Resume prive', category: 'bug', priority: 'haute', needsStaff: true, suggestedReply: null, proposedAction: null }));
}

describe('V2-94 quotas journaliers IA et coupure par serveur', () => {
  it('ajoute un plafond de tokens par jour borne et le conserve dans la config publique', () => {
    expect(AI_LIMITS.maxTokensPerDay.default).toBe(50_000);
    expect(defaultStoredAiConfig().maxTokensPerDay).toBe(50_000);
    expect(() => normalizeAiConfigInput({ maxTokensPerDay: 10 }, defaultStoredAiConfig(), ENC)).toThrow();
    const cfg = configWith({ maxTokensPerDay: 1200, maxRequestsPerDay: 3 });
    expect(cfg.maxTokensPerDay).toBe(1200);
    expect(cfg.maxRequestsPerDay).toBe(3);
    const pub = JSON.stringify(publicAiConfig(cfg));
    expect(pub).toContain('maxTokensPerDay');
    expect(pub).not.toContain(KEY);
    expect(estimateAiTokens([{ role: 'user', content: 'x'.repeat(400) }], 50)).toBe(150);
  });

  it('coupe au plafond de requetes et ne lance plus le fournisseur', async () => {
    const now = Date.UTC(2026, 0, 1, 12, 0, 0);
    const budget = new AiUsageBudget(() => now);
    const cfg = configWith({ maxRequestsPerDay: 2, maxTokensPerDay: 10000, maxTokensPerRequest: 50 });
    const f = okFetch();
    const usage = { botId: 'bot-1', guildId: 'guild-1', budget, now };
    expect(await callAiProvider({ config: cfg, apiKey: KEY, messages: [{ role: 'user', content: 'bonjour' }], fetchImpl: f.fetchImpl, usage })).toMatchObject({ ok: true });
    expect(await callAiProvider({ config: cfg, apiKey: KEY, messages: [{ role: 'user', content: 'bonjour' }], fetchImpl: f.fetchImpl, usage })).toMatchObject({ ok: true });
    const third = await callAiProvider({ config: cfg, apiKey: KEY, messages: [{ role: 'user', content: 'bonjour' }], fetchImpl: f.fetchImpl, usage });
    expect(third).toMatchObject({ ok: false, code: 'quota_exceeded' });
    expect(f.calls).toHaveLength(2);
    const state = budget.snapshot('bot-1', 'guild-1', 2, 10000, now);
    expect(state.requests).toBe(2);
    expect(state.cutoff).toBe(true);
    expect(state.cutoffReason).toBe('requests');
    expect(state.resetAt).toBe('2026-01-02T00:00:00.000Z');
  });

  it('coupe aussi au plafond de tokens estimes', async () => {
    const budget = new AiUsageBudget(() => 1000);
    const cfg = configWith({ maxRequestsPerDay: 10, maxTokensPerDay: 1000, maxTokensPerRequest: 50 });
    const f = okFetch();
    const usage = { botId: 'bot-1', guildId: 'guild-1', budget, now: 1000 };
    const messages = [{ role: 'user' as const, content: 'x'.repeat(1800) }];
    expect(await callAiProvider({ config: cfg, apiKey: KEY, messages, fetchImpl: f.fetchImpl, usage })).toMatchObject({ ok: true });
    expect(await callAiProvider({ config: cfg, apiKey: KEY, messages, fetchImpl: f.fetchImpl, usage })).toMatchObject({ ok: true });
    const third = await callAiProvider({ config: cfg, apiKey: KEY, messages, fetchImpl: f.fetchImpl, usage });
    expect(third).toMatchObject({ ok: false, code: 'quota_exceeded' });
    expect(f.calls).toHaveLength(2);
    const state = budget.snapshot('bot-1', 'guild-1', 10, 1000, 1000);
    expect(state.tokens).toBe(1000);
    expect(state.cutoff).toBe(true);
    expect(state.cutoffReason).toBe('tokens');
  });

  it('reinitialise proprement le compteur au jour suivant', async () => {
    let now = Date.UTC(2026, 0, 1, 12, 0, 0);
    const budget = new AiUsageBudget(() => now);
    const cfg = configWith({ maxRequestsPerDay: 1, maxTokensPerDay: 10000, maxTokensPerRequest: 50 });
    const f = okFetch();
    const makeUsage = () => ({ botId: 'bot-1', guildId: 'guild-1', budget, now });
    expect(await callAiProvider({ config: cfg, apiKey: KEY, messages: [{ role: 'user', content: 'a' }], fetchImpl: f.fetchImpl, usage: makeUsage() })).toMatchObject({ ok: true });
    expect(await callAiProvider({ config: cfg, apiKey: KEY, messages: [{ role: 'user', content: 'b' }], fetchImpl: f.fetchImpl, usage: makeUsage() })).toMatchObject({ ok: false, code: 'quota_exceeded' });
    now += 86_400_000;
    const fresh = budget.snapshot('bot-1', 'guild-1', 1, 10000, now);
    expect(fresh.requests).toBe(0);
    expect(fresh.tokens).toBe(0);
    expect(fresh.cutoff).toBe(false);
    expect(await callAiProvider({ config: cfg, apiKey: KEY, messages: [{ role: 'user', content: 'c' }], fetchImpl: f.fetchImpl, usage: makeUsage() })).toMatchObject({ ok: true });
    expect(f.calls).toHaveLength(2);
  });

  it('retombe en silence a l ouverture de ticket quand le quota est epuise', async () => {
    const mem = memoryPrisma();
    const cfg = configWith({ maxRequestsPerDay: 10, maxTokensPerDay: 50000, maxTokensPerRequest: 50 });
    await saveStoredAiConfig(mem.prisma, 'bot-1', 'guild-1', cfg);
    const budget = new AiUsageBudget(() => 1000);
    for (let i = 0; i < 10; i += 1) {
      expect(budget.reserve({ botId: 'bot-1', guildId: 'guild-1', requestsCap: 10, tokensCap: 50000, estimatedTokens: 50, now: 1000 }).ok).toBe(true);
    }
    const f = triageFetch();
    const store = new AiOpenTriageStore(() => 1000);
    const result = await autoTriageTicketOnOpen({
      prisma: mem.prisma,
      botId: 'bot-1',
      guildId: 'guild-1',
      ticket: { id: 't-quota', subject: 'Paiement bloque', status: 'open', channelId: 'chan', messages: [{ author: 'client', content: 'aide' }], history: [] },
      encryptionKey: ENC,
      fetchImpl: f.fetchImpl,
      store,
      limiter: new AiRequestLimiter(),
      budget,
      now: 1000,
    });
    expect(result.ok).toBe(false);
    expect(result.skipped).toBe('quota_exceeded');
    expect(result.silent).toBe(true);
    expect(store.size()).toBe(0);
    expect(f.calls).toHaveLength(0);

    const noKey = parseStoredAiConfig({ enabled: true, ticketTriageOnOpen: true, provider: 'groq', model: 'llama-3.1-8b-instant', apiKeyEncrypted: null });
    await saveStoredAiConfig(mem.prisma, 'bot-1', 'guild-1', noKey);
    const noKeyResult = await autoTriageTicketOnOpen({ prisma: mem.prisma, botId: 'bot-1', guildId: 'guild-1', ticket: { id: 't-nokey', subject: 'Sujet', status: 'open', messages: [], history: [] }, encryptionKey: ENC, fetchImpl: f.fetchImpl, store, limiter: new AiRequestLimiter(), budget });
    expect(noKeyResult.attempted).toBe(false);
    expect(noKeyResult.skipped).toBe('not_configured');
    expect(f.calls).toHaveLength(0);
  });

  it('expose le compteur et la coupure dans les routes et la vue #ia', async () => {
    const mem = memoryPrisma();
    const cfg = configWith({ maxRequestsPerDay: 5, maxTokensPerDay: 5000 });
    await saveStoredAiConfig(mem.prisma, 'bot-1', 'guild-1', cfg);
    AI_USAGE_BUDGET.clear();
    expect(AI_USAGE_BUDGET.reserve({ botId: 'bot-1', guildId: 'guild-1', requestsCap: 5, tokensCap: 5000, estimatedTokens: 120, now: Date.now() }).ok).toBe(true);
    const runtime: AiRuntime = { aiGuilds: () => guilds };
    const base = { method: 'GET', runtime, prisma: mem.prisma, readBody: async () => ({}) };
    const root = await handleAiAdminRequest({ ...base, path: '/api/admin/ai' });
    expect(root!.status).toBe(200);
    expect(Array.isArray(root!.body.usage)).toBe(true);
    expect((root!.body.usage as any[])[0].requests).toBe(1);
    const selected = await handleAiAdminRequest({ ...base, path: '/api/admin/ai/config', query: new URLSearchParams('botId=bot-1&guildId=guild-1') });
    expect(selected!.status).toBe(200);
    expect(selected!.body).toMatchObject({ usage: { requests: 1, requestsCap: 5, tokensCap: 5000 } });
    const panel = read('apps/bot/src/ai-assistant-panel.ts');
    expect(panel).toContain('maxTokensPerDay');
    expect(panel).toContain('S.iaUsage');
    expect(panel).toContain('Budget journalier du serveur');
    expect(panel).toContain('COUPE');
    const bots = read('apps/bot/src/bots.ts');
    expect(bots).toContain('usageTracked: AI_USAGE_BUDGET.list().length');
    expect(bots).toContain('usage: { botId: bot.id, guildId: msg.guild.id }');
  });

  it('conserve slash 435/223/23, 25 migrations et publie 0.4.0', () => {
    expect(VERSION).toBe('0.7.0');
    expect(VERSION).toBe(CHANGELOG[0]?.version);
    const noteV294 = CHANGELOG.find((entry) => entry.version === '0.4.0')?.points.join(' ') ?? '';
    expect(noteV294).toContain('Triage');
    expect(noteV294).toContain('tokens');
    expect(CHANGELOG.find((entry) => entry.version === '0.3.29')?.points.join(' ')).toContain('Triage');
    const note = read('docs/v2-94-quotas-ia.md');
    expect(note).toContain('V2-94');
    expect(note).toContain('435 / 223 / 23');
    expect(note).toContain('25 inchangees');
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
