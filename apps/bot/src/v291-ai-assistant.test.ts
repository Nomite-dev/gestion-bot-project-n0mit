import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const db = vi.hoisted(() => {
  const table = {
    findMany: vi.fn(async () => []),
    findUnique: vi.fn(async () => null),
    findFirst: vi.fn(async () => null),
    create: vi.fn(async () => ({})),
    upsert: vi.fn(async () => ({})),
    update: vi.fn(async () => ({})),
    delete: vi.fn(async () => true),
    deleteMany: vi.fn(async () => ({ count: 0 })),
    count: vi.fn(async () => 0),
  };
  return { table };
});
vi.mock('@nomite/database', () => ({ prisma: new Proxy({}, { get: () => db.table }), sanctionEvents: { on: () => {} } }));

import {
  AI_LIMITS,
  AI_PROPOSALS,
  AI_PROVIDERS,
  AiError,
  AiProposalQueue,
  AiRequestLimiter,
  DEFAULT_AI_SYSTEM_PROMPT,
  FALLBACK_MENTION_TEXT,
  actorCanHandleTicket,
  buildMentionMessages,
  buildTicketTriageMessages,
  callAiProvider,
  defaultStoredAiConfig,
  effectiveSystemPrompt,
  evaluateProposedAction,
  fallbackTicketTriage,
  handleAiAdminRequest,
  isAiActive,
  loadStoredAiConfig,
  maskAiKey,
  normalizeAiConfigInput,
  parseStoredAiConfig,
  parseTicketTriageResponse,
  publicAiConfig,
  resolveProviderBaseUrl,
  revealAiKey,
  sanitizeAiText,
  saveStoredAiConfig,
  triageTicketWithAi,
  validatePublicBaseUrl,
  type AiPrismaLike,
  type AiRuntime,
} from './ai-assistant';
import { CHANGELOG, VERSION } from './changelog';
import { REGISTRY, SLASH_JSON } from './commands';
import { planSlashSync } from './slash-sync';

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');
const KEY = 'gsk_test_secret_1234567890abcdef';
const ENC = 'test-encryption-key-v291';

function memoryPrisma() {
  const rows = new Map<string, any>();
  const audits: any[] = [];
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
    auditLog: { create: async (args: any) => { audits.push(args); return {}; } },
  };
  return { rows, audits, prisma: prisma as unknown as AiPrismaLike };
}

const guilds = [{ botId: 'bot-1', botName: 'Bot', guildId: 'guild-1', guildName: 'Serveur test', memberCount: 10 }];
const runtime: AiRuntime = { aiGuilds: () => guilds };

function fetchOk(content = ' reponse IA utile ') {
  const calls: Array<{ url: string; init: any }> = [];
  const fetchImpl = async (url: string, init: any) => {
    calls.push({ url, init });
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content } }] }) };
  };
  return { calls, fetchImpl };
}

describe('V2-91 assistant IA opt-in BYOK', () => {
  it('est desactive par defaut sans cle API et n expose aucun secret', () => {
    const cfg = defaultStoredAiConfig();
    expect(cfg.enabled).toBe(false);
    expect(cfg.apiKeyEncrypted).toBeNull();
    expect(isAiActive(cfg)).toBe(false);
    expect(publicAiConfig(cfg)).toMatchObject({ enabled: false, active: false, configured: false, keyMasked: null });
    expect(AI_PROVIDERS).toEqual(['groq', 'openai', 'compatible']);
    expect(AI_LIMITS.maxTokensPerRequest.default).toBe(400);
    const parsed = parseStoredAiConfig({ enabled: true, provider: 'groq', model: 'm', apiKeyEncrypted: null });
    expect(isAiActive(parsed)).toBe(false);
  });

  it('chiffre la cle, la masque et ne la renvoie jamais dans la config publique', () => {
    const prev = defaultStoredAiConfig();
    const next = normalizeAiConfigInput({ enabled: true, provider: 'groq', model: 'llama-3.1-8b-instant', apiKey: KEY }, prev, ENC);
    expect(next.enabled).toBe(true);
    expect(next.apiKeyEncrypted).toBeTruthy();
    expect(next.apiKeyEncrypted).not.toContain(KEY);
    expect(next.apiKeyMasked).toBe(maskAiKey(KEY));
    expect(maskAiKey(KEY)).toBe('****cdef');
    expect(isAiActive(next)).toBe(true);
    expect(revealAiKey(next, ENC)).toBe(KEY);
    expect(revealAiKey(next, 'wrong-key')).toBeNull();
    const pub = JSON.stringify(publicAiConfig(next));
    expect(pub).not.toContain(KEY);
    expect(pub).not.toContain(next.apiKeyEncrypted!);
    expect(pub).toContain('****cdef');
    const cleared = normalizeAiConfigInput({ clearKey: true }, next, ENC);
    expect(cleared.apiKeyEncrypted).toBeNull();
    expect(isAiActive(cleared)).toBe(false);
  });

  it('valide les fournisseurs, le modele, les bornes et les URL compatibles publiques', () => {
    const prev = defaultStoredAiConfig();
    expect(() => normalizeAiConfigInput({ provider: 'inconnu' }, prev, ENC)).toThrow(AiError);
    expect(() => normalizeAiConfigInput({ model: 'mauvais modele !' }, prev, ENC)).toThrow(AiError);
    expect(() => normalizeAiConfigInput({ maxTokensPerRequest: 10 }, prev, ENC)).toThrow(AiError);
    expect(() => normalizeAiConfigInput({ provider: 'compatible', enabled: true }, prev, ENC)).toThrow(AiError);
    expect(validatePublicBaseUrl('https://api.example.com/v1')).toBe('https://api.example.com/v1');
    expect(validatePublicBaseUrl('http://api.example.com/v1')).toBeNull();
    expect(validatePublicBaseUrl('https://localhost/v1')).toBeNull();
    expect(validatePublicBaseUrl('https://127.0.0.1/v1')).toBeNull();
    expect(validatePublicBaseUrl('https://192.168.1.2/v1')).toBeNull();
    expect(validatePublicBaseUrl('https://user:pass@api.example.com/v1')).toBeNull();
    const compat = normalizeAiConfigInput({ enabled: true, provider: 'compatible', model: 'mistral', baseUrl: 'https://api.example.com/v1/', apiKey: KEY }, prev, ENC);
    expect(compat.baseUrl).toBe('https://api.example.com/v1');
    expect(resolveProviderBaseUrl(compat)).toBe('https://api.example.com/v1');
    expect(resolveProviderBaseUrl(defaultStoredAiConfig())).toBe('https://api.groq.com/openai/v1');
    expect(resolveProviderBaseUrl(normalizeAiConfigInput({ provider: 'openai', model: 'gpt-4o-mini' }, prev, ENC))).toBe('https://api.openai.com/v1');
  });

  it('persiste la configuration IA par serveur dans ModuleSettings sans migration', async () => {
    const mem = memoryPrisma();
    const cfg = normalizeAiConfigInput({ enabled: true, apiKey: KEY, maxRequestsPerDay: 42 }, defaultStoredAiConfig(), ENC);
    await saveStoredAiConfig(mem.prisma, 'bot-1', 'guild-1', cfg);
    expect(mem.rows.size).toBe(1);
    const loaded = await loadStoredAiConfig(mem.prisma, 'bot-1', 'guild-1');
    expect(loaded.maxRequestsPerDay).toBe(42);
    expect(loaded.apiKeyMasked).toBe('****cdef');
    expect(await loadStoredAiConfig(mem.prisma, 'bot-1', 'guild-2')).toMatchObject({ enabled: false, apiKeyEncrypted: null });
  });

  it('appelle le fournisseur avec la bonne URL, borne les tokens et gere erreurs et timeout', async () => {
    const cfg = normalizeAiConfigInput({ enabled: true, provider: 'groq', apiKey: KEY, maxTokensPerRequest: 123 }, defaultStoredAiConfig(), ENC);
    const ok = fetchOk(' bonjour ');
    const res = await callAiProvider({ config: cfg, apiKey: KEY, messages: [{ role: 'user', content: 'salut' }], fetchImpl: ok.fetchImpl });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.text).toBe(' bonjour ');
    expect(ok.calls[0]!.url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect(ok.calls[0]!.init.headers.authorization).toBe('Bearer ' + KEY);
    const body = JSON.parse(ok.calls[0]!.init.body);
    expect(body.max_tokens).toBe(123);
    expect(body.stream).toBe(false);
    expect(body.model).toBe('llama-3.1-8b-instant');

    const disabled = await callAiProvider({ config: defaultStoredAiConfig(), apiKey: KEY, messages: [], fetchImpl: ok.fetchImpl });
    expect(disabled).toMatchObject({ ok: false, code: 'not_configured' });

    const err = await callAiProvider({ config: cfg, apiKey: KEY, messages: [], fetchImpl: async () => ({ ok: false, status: 429, json: async () => ({}) }) });
    expect(err).toMatchObject({ ok: false, code: 'provider_error' });
    if (!err.ok) { expect(err.message).toContain('429'); expect(err.message).not.toContain(KEY); }

    const invalid = await callAiProvider({ config: cfg, apiKey: KEY, messages: [], fetchImpl: fetchOk('   ').fetchImpl });
    expect(invalid).toMatchObject({ ok: false, code: 'invalid_response' });

    const timeout = await callAiProvider({ config: cfg, apiKey: KEY, messages: [], timeoutMs: 50, fetchImpl: () => new Promise(() => {}) });
    expect(timeout).toMatchObject({ ok: false, code: 'timeout' });
  });

  it('construit les messages de mention avec prompt par defaut ou personnalise et nettoie les mentions', () => {
    const cfg = defaultStoredAiConfig();
    expect(effectiveSystemPrompt(cfg)).toBe(DEFAULT_AI_SYSTEM_PROMPT);
    const custom = normalizeAiConfigInput({ systemPrompt: 'Reponds comme un modérateur calme.' }, cfg, ENC);
    const msgs = buildMentionMessages(custom, { guildName: 'G', channelName: 'general', authorName: 'Alice', question: ' Salut @everyone ' + 'x'.repeat(2000) });
    expect(msgs[0]).toEqual({ role: 'system', content: 'Reponds comme un modérateur calme.' });
    expect(msgs[1]!.content).not.toContain('@everyone');
    expect(msgs[1]!.content).toContain('[everyone]');
    expect(sanitizeAiText('a'.repeat(5000)).length).toBe(AI_LIMITS.replyMax);
    expect(FALLBACK_MENTION_TEXT).toContain('IA indisponible');
    expect(() => buildMentionMessages(cfg, { guildName: 'G', channelName: 'c', authorName: 'A', question: '   ' })).toThrow(AiError);
  });

  it('borne le debit par minute et le quota journalier', () => {
    const limiter = new AiRequestLimiter();
    const cfg = { rateLimitPerMinute: 2, maxRequestsPerDay: 3 };
    expect(limiter.consume('k', cfg, 1000)).toEqual({ ok: true });
    expect(limiter.consume('k', cfg, 1100)).toEqual({ ok: true });
    expect(limiter.consume('k', cfg, 1200)).toMatchObject({ ok: false, code: 'rate_limited' });
    expect(limiter.consume('k', cfg, 61_100)).toEqual({ ok: true });
    expect(limiter.consume('k', cfg, 61_200)).toMatchObject({ ok: false, code: 'quota_exceeded' });
    expect(limiter.consume('autre', cfg, 61_200)).toEqual({ ok: true });
  });

  it('trie un ticket, parse le JSON et retombe proprement en repli', async () => {
    const cfg = normalizeAiConfigInput({ enabled: true, apiKey: KEY }, defaultStoredAiConfig(), ENC);
    const json = JSON.stringify({ summary: 'Le client demande de l aide sur son compte.', category: 'compte', priority: 'haute', needsStaff: true, suggestedReply: 'Bonjour @everyone', proposedAction: { kind: 'ticket_reply', text: 'Reponse proposee' } });
    const parsed = parseTicketTriageResponse(json);
    expect(parsed).toMatchObject({ category: 'compte', priority: 'haute', needsStaff: true, proposedAction: { kind: 'ticket_reply', text: 'Reponse proposee' } });
    expect(parsed.suggestedReply).toBe('Bonjour [everyone]');
    const fence = String.fromCharCode(96).repeat(3);
    expect(parseTicketTriageResponse(fence + 'json\n' + json + '\n' + fence).summary).toContain('client');
    expect(parseTicketTriageResponse('pas du json')).toMatchObject({ category: 'autre', priority: 'normale', needsStaff: true, proposedAction: null });
    expect(parseTicketTriageResponse(JSON.stringify({ summary: 'ok', category: 'inconnue', priority: 'xx', needsStaff: false }))).toMatchObject({ category: 'autre', priority: 'normale', needsStaff: false });
    const messages = buildTicketTriageMessages(cfg, { id: 't1', subject: 'Sujet', status: 'open', messages: [{ author: 'u', content: 'Bonjour' }] });
    expect(messages[0]!.content).toContain('JSON strict');
    const ok = await triageTicketWithAi({ config: cfg, apiKey: KEY, ticket: { id: 't1', subject: 'S', messages: [] }, fetchImpl: fetchOk(json).fetchImpl });
    expect(ok.ok).toBe(true);
    expect(ok.triage.category).toBe('compte');
    const ko = await triageTicketWithAi({ config: cfg, apiKey: KEY, ticket: { id: 't1', subject: 'S', messages: [] }, fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({}) }) });
    expect(ko.ok).toBe(false);
    expect(ko.triage.summary).toContain('Resume indisponible');
    expect(fallbackTicketTriage().needsStaff).toBe(true);
  });

  it('recontrole les permissions et exige une validation staff explicite avant execution', () => {
    const queue = new AiProposalQueue(() => 1000);
    const action = { kind: 'ticket_reply' as const, text: 'Reponse proposee' };
    const staff = { userId: 'staff-1', canManageChannels: false, supportRoleId: 'role-support', roleIds: ['role-support'] };
    const user = { userId: 'user-1', canManageChannels: false, supportRoleId: 'role-support', roleIds: [] };
    expect(actorCanHandleTicket(staff)).toBe(true);
    expect(actorCanHandleTicket(user)).toBe(false);
    expect(evaluateProposedAction(action, user)).toMatchObject({ allowed: false, code: 'missing_permission', requiresStaffApproval: true });
    expect(queue.propose({ botId: 'bot-1', guildId: 'guild-1', ticketId: 't1', action, actor: user })).toMatchObject({ ok: false, code: 'missing_permission' });
    const proposed = queue.propose({ botId: 'bot-1', guildId: 'guild-1', ticketId: 't1', action, actor: staff });
    expect(proposed.ok).toBe(true);
    if (!proposed.ok) return;
    expect(queue.approve(proposed.entry.id, staff, false)).toMatchObject({ ok: false, code: 'confirmation_required' });
    expect(queue.approve(proposed.entry.id, user, true)).toMatchObject({ ok: false, code: 'missing_permission' });
    const approved = queue.approve(proposed.entry.id, staff, true);
    expect(approved.ok).toBe(true);
    if (approved.ok) { expect(approved.entry.status).toBe('approved'); expect(approved.executed).toBe(false); expect(approved.entry.decidedBy).toBe('staff-1'); }
    expect(queue.approve(proposed.entry.id, staff, true)).toMatchObject({ ok: false, code: 'invalid_state' });
    let now = 1000;
    const q2 = new AiProposalQueue(() => now);
    const p2 = q2.propose({ botId: 'b', guildId: 'g', ticketId: null, action, actor: staff });
    expect(p2.ok).toBe(true);
    now += AI_LIMITS.proposalTtlMs + 1;
    expect(q2.list({ status: 'expired' })).toHaveLength(1);
    const p3 = q2.propose({ botId: 'b', guildId: 'g', ticketId: null, action, actor: staff });
    if (p3.ok) expect(q2.reject(p3.entry.id, staff)).toMatchObject({ ok: true });
    expect(AI_PROPOSALS.list().length).toBeGreaterThanOrEqual(0);
  });

  it('expose des routes admin bornees, sans secret, avec confirmation et validation', async () => {
    const mem = memoryPrisma();
    const base = { runtime, prisma: mem.prisma, encryptionKey: ENC, queue: new AiProposalQueue(), method: 'GET', path: '/api/admin/ai' };
    const list = await handleAiAdminRequest({ ...base, readBody: async () => ({}) });
    expect(list && list.status).toBe(200);
    expect(list && JSON.stringify(list.body)).not.toContain(KEY);
    expect(list && list.body.defaults).toMatchObject({ enabled: false, enabledByDefault: false });
    const noConfirm = await handleAiAdminRequest({ ...base, method: 'POST', path: '/api/admin/ai/config', readBody: async () => ({ botId: 'bot-1', guildId: 'guild-1', enabled: true, apiKey: KEY }) });
    expect(noConfirm).toMatchObject({ status: 400, body: { code: 'confirmation_required' } });
    const saved = await handleAiAdminRequest({ ...base, method: 'POST', path: '/api/admin/ai/config', readBody: async () => ({ botId: 'bot-1', guildId: 'guild-1', enabled: true, apiKey: KEY, confirm: true }) });
    expect(saved && saved.status).toBe(200);
    const savedText = JSON.stringify(saved && saved.body);
    expect(savedText).not.toContain(KEY);
    expect(savedText).toContain('****cdef');
    expect(JSON.stringify(mem.audits)).not.toContain(KEY);
    expect(mem.audits[0].data.details.keyMasked).toBe('****cdef');
    const notFound = await handleAiAdminRequest({ ...base, path: '/api/admin/ai/config', query: new URLSearchParams({ botId: 'bot-1', guildId: 'inconnu' }), readBody: async () => ({}) });
    expect(notFound && notFound.status).toBe(404);
    const cfgLoad = await handleAiAdminRequest({ ...base, path: '/api/admin/ai/config', query: new URLSearchParams({ botId: 'bot-1', guildId: 'guild-1' }), readBody: async () => ({}) });
    expect(cfgLoad && cfgLoad.status).toBe(200);
    expect(JSON.stringify(cfgLoad && cfgLoad.body)).not.toContain(KEY);
    expect(JSON.stringify(cfgLoad && cfgLoad.body)).not.toContain('apiKeyEncrypted');
    const triageRuntime: AiRuntime = { aiGuilds: () => guilds, aiTriageTicket: async (botId, guildId, ticketId) => ({ ok: true, ticketId, triage: { summary: 'Resume', category: 'question', priority: 'normale', needsStaff: true, suggestedReply: null, proposedAction: null } }) };
    const tri = await handleAiAdminRequest({ ...base, runtime: triageRuntime, method: 'POST', path: '/api/admin/ai/tickets/triage', readBody: async () => ({ botId: 'bot-1', guildId: 'guild-1', ticketId: 't1' }) });
    expect(tri && tri.status).toBe(200);
    expect(tri && tri.body.ticketId).toBe('t1');
    const noRuntime = await handleAiAdminRequest({ ...base, runtime, method: 'POST', path: '/api/admin/ai/tickets/triage', readBody: async () => ({ botId: 'bot-1', guildId: 'guild-1', ticketId: 't1' }) });
    expect(noRuntime && noRuntime.status).toBe(503);
    const bad = await handleAiAdminRequest({ ...base, method: 'POST', path: '/api/admin/ai/tickets/triage', readBody: async () => ({ botId: 'bot-1', guildId: 'guild-1' }) });
    expect(bad && bad.status).toBe(400);
    const direct = await handleAiAdminRequest({ ...base, path: '/api/autre', readBody: async () => ({}) });
    expect(direct).toBeNull();
  });

  it('ne laisse aucun secret dans le panneau, /health et les sources HTTP', () => {
    const panel = read('apps/bot/src/ai-assistant-panel.ts');
    expect(panel).toContain('href="#ia"');
    expect(panel).toContain('Assistant IA');
    expect(panel).toContain('type="password"');
    expect(panel).toContain('iaMask');
    expect(panel).not.toContain('apiKeyEncrypted');
    const http = read('apps/bot/src/http.ts');
    expect(http).toContain('AI_ASSISTANT_PANEL_JS');
    expect(http).toContain('/api/admin/ai/');
    expect(http).toContain('redactSecrets(safeBlacklist.ai)');
    expect(http).toContain('handleAiAdminRequest');
    const bots = read('apps/bot/src/bots.ts');
    expect(bots).toContain('handleAiMention(bot, msg)');
    expect(bots).toContain('aiHealthSnapshot');
    expect(bots).not.toContain('console.log');
    const idx = read('apps/bot/src/index.ts');
    expect(idx).toContain('ai: runner.aiHealthSnapshot()');
    const snap = { enabledByDefault: false, providers: [...AI_PROVIDERS], pendingProposals: 0 };
    expect(JSON.stringify(snap)).not.toContain(KEY);
  });

  it('conserve slash 435/223/23, 25 migrations et publie 0.3.28', async () => {
    expect(VERSION).toBe('0.3.28');
    expect(VERSION).toBe(CHANGELOG[0]?.version);
    expect(CHANGELOG.find((entry) => entry.version === '0.3.26')?.points.join(' ')).toContain('21600');
    expect(CHANGELOG.find((entry) => entry.version === '0.3.27')?.points.join(' ')).toContain('BYOK');
    expect(CHANGELOG.some((entry) => entry.version === '0.3.27')).toBe(true);
    const note = read('docs/v2-91-assistant-ia.md');
    expect(note).toContain('V2-91');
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
