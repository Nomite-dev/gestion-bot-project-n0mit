import { decryptSecret, encryptSecret } from '@nomite/core';
import { BoundedCache } from './cache-policy';

/** V2-91 - assistant IA opt-in, BYOK et garde-fous. Aucun secret en clair. */

export const AI_PROVIDERS = ['groq', 'openai', 'compatible'] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

export const AI_DEFAULT_MODELS: Record<AiProvider, string> = {
  groq: 'llama-3.1-8b-instant',
  openai: 'gpt-4o-mini',
  compatible: '',
};

export const AI_LIMITS = {
  maxTokensPerRequest: { min: 50, max: 2048, default: 400 },
  maxRequestsPerDay: { min: 1, max: 5000, default: 100 },
  rateLimitPerMinute: { min: 1, max: 120, default: 10 },
  systemPromptMax: 2000,
  questionMax: 1000,
  replyMax: 1200,
  triageMax: 800,
  proposalTtlMs: 30 * 60_000,
};

export const AI_MEMORY_LIMITS = {
  ttlMs: 5 * 60_000,
  maxEntries: 500,
  maxMessages: 8,
  maxContent: 320,
  maxContextChars: 1600,
};

export interface AiMemoryMessage { role: 'user' | 'assistant'; content: string; at: number }

export function redactForMemory(input: unknown): string {
  let text = sanitizeAiText(input, AI_LIMITS.questionMax);
  text = text.replace(/Bearer\s+[A-Za-z0-9._~+\/=-]+/gi, 'Bearer [masque]');
  text = text.replace(/\b(?:gsk|sk|xoxb|xoxp|ghp|glpat)[_-][A-Za-z0-9_-]{8,}/gi, '[secret]');
  text = text.replace(/((?:token|secret|password|passwd|api[_-]?key|authorization)\s*[:=]\s*)[^\s,;]+/gi, '$1[masque]');
  text = text.replace(/\bNT-[0-9A-F]{4}(?:-[0-9A-F]{4}){3}\b/gi, '[licence]');
  text = text.replace(/\b[A-Za-z0-9_-]{24,}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{20,}\b/g, '[token]');
  if (text.length > AI_MEMORY_LIMITS.maxContent) text = text.slice(0, AI_MEMORY_LIMITS.maxContent);
  return text;
}

export class AiMentionMemory {
  private readonly cache: BoundedCache<AiMemoryMessage[]>;
  constructor(private readonly now: () => number = () => Date.now(), register = true) {
    this.cache = new BoundedCache<AiMemoryMessage[]>({
      name: 'ai.mention.memory',
      ttlMs: AI_MEMORY_LIMITS.ttlMs,
      maxEntries: AI_MEMORY_LIMITS.maxEntries,
      now: this.now,
      register,
    });
  }
  key(botId: string, guildId: string, channelId: string): string {
    return [botId, guildId, channelId].join(':');
  }
  history(key: string): AiMemoryMessage[] {
    const cur = this.cache.get(key, this.now());
    return Array.isArray(cur) ? cur.slice(-AI_MEMORY_LIMITS.maxMessages).map((m) => ({ ...m })) : [];
  }
  remember(key: string, role: 'user' | 'assistant', content: unknown): AiMemoryMessage[] {
    const clean = redactForMemory(content);
    if (!clean) return this.history(key);
    const list = this.history(key);
    list.push({ role, content: clean, at: this.now() });
    const bounded = list.slice(-AI_MEMORY_LIMITS.maxMessages);
    this.cache.set(key, bounded, this.now());
    return bounded;
  }
  clear(key?: string): void { if (key) this.cache.delete(key); else this.cache.clear(); }
  stats() { return this.cache.stats(this.now()); }
}

export const AI_MENTION_MEMORY = new AiMentionMemory();

export const DEFAULT_AI_SYSTEM_PROMPT = "Tu es l'assistant du serveur Discord. Reponds en francais, de facon breve, honnete et utile. N'invente pas de faits, de permissions ni d'actions. Tu ne peux executer aucune commande ni action sensible.";
export const FALLBACK_MENTION_TEXT = 'Je ne peux pas repondre pour le moment (IA indisponible).';

export class AiError extends Error {
  constructor(public code: string, message: string, public status = 400) {
    super(message);
    this.name = 'AiError';
  }
}

export interface StoredAiConfig {
  enabled: boolean;
  provider: AiProvider;
  model: string;
  baseUrl: string | null;
  systemPrompt: string | null;
  maxTokensPerRequest: number;
  maxRequestsPerDay: number;
  rateLimitPerMinute: number;
  apiKeyEncrypted: string | null;
  apiKeyMasked: string | null;
  updatedAt: string;
}

export interface PublicAiConfig {
  enabled: boolean;
  provider: AiProvider;
  model: string;
  baseUrl: string | null;
  systemPrompt: string | null;
  maxTokensPerRequest: number;
  maxRequestsPerDay: number;
  rateLimitPerMinute: number;
  configured: boolean;
  active: boolean;
  keyMasked: string | null;
  updatedAt: string;
}

export interface AiMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AiFetchResponseLike {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

export type AiFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<AiFetchResponseLike>;

export type AiCallFailureCode = 'not_configured' | 'timeout' | 'provider_error' | 'invalid_response';

export type AiCallResult =
  | { ok: true; text: string; provider: AiProvider; model: string; status: number }
  | { ok: false; code: AiCallFailureCode; message: string };

export function defaultStoredAiConfig(): StoredAiConfig {
  return {
    enabled: false,
    provider: 'groq',
    model: AI_DEFAULT_MODELS.groq,
    baseUrl: null,
    systemPrompt: null,
    maxTokensPerRequest: AI_LIMITS.maxTokensPerRequest.default,
    maxRequestsPerDay: AI_LIMITS.maxRequestsPerDay.default,
    rateLimitPerMinute: AI_LIMITS.rateLimitPerMinute.default,
    apiKeyEncrypted: null,
    apiKeyMasked: null,
    updatedAt: new Date(0).toISOString(),
  };
}

export function maskAiKey(key: string): string {
  const value = String(key ?? '').trim();
  if (!value) return '';
  if (value.length <= 4) return '****';
  return '****' + value.slice(-4);
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

export function parseStoredAiConfig(raw: unknown): StoredAiConfig {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const provider = (AI_PROVIDERS as readonly string[]).includes(String(r.provider)) ? r.provider as AiProvider : 'groq';
  const model = typeof r.model === 'string' && r.model.trim() ? r.model.trim().slice(0, 80) : AI_DEFAULT_MODELS[provider];
  return {
    enabled: r.enabled === true,
    provider,
    model,
    baseUrl: typeof r.baseUrl === 'string' && r.baseUrl.trim() ? r.baseUrl.trim().slice(0, 200) : null,
    systemPrompt: typeof r.systemPrompt === 'string' && r.systemPrompt.trim() ? r.systemPrompt.trim().slice(0, AI_LIMITS.systemPromptMax) : null,
    maxTokensPerRequest: clampInt(r.maxTokensPerRequest, AI_LIMITS.maxTokensPerRequest.default, AI_LIMITS.maxTokensPerRequest.min, AI_LIMITS.maxTokensPerRequest.max),
    maxRequestsPerDay: clampInt(r.maxRequestsPerDay, AI_LIMITS.maxRequestsPerDay.default, AI_LIMITS.maxRequestsPerDay.min, AI_LIMITS.maxRequestsPerDay.max),
    rateLimitPerMinute: clampInt(r.rateLimitPerMinute, AI_LIMITS.rateLimitPerMinute.default, AI_LIMITS.rateLimitPerMinute.min, AI_LIMITS.rateLimitPerMinute.max),
    apiKeyEncrypted: typeof r.apiKeyEncrypted === 'string' && r.apiKeyEncrypted ? r.apiKeyEncrypted : null,
    apiKeyMasked: typeof r.apiKeyMasked === 'string' && r.apiKeyMasked ? r.apiKeyMasked : null,
    updatedAt: typeof r.updatedAt === 'string' && r.updatedAt ? r.updatedAt : new Date(0).toISOString(),
  };
}

export function isAiActive(config: StoredAiConfig): boolean {
  return Boolean(config.enabled && config.apiKeyEncrypted && config.model && config.provider);
}

export function publicAiConfig(config: StoredAiConfig): PublicAiConfig {
  return {
    enabled: config.enabled,
    provider: config.provider,
    model: config.model,
    baseUrl: config.baseUrl,
    systemPrompt: config.systemPrompt,
    maxTokensPerRequest: config.maxTokensPerRequest,
    maxRequestsPerDay: config.maxRequestsPerDay,
    rateLimitPerMinute: config.rateLimitPerMinute,
    configured: Boolean(config.apiKeyEncrypted),
    active: isAiActive(config),
    keyMasked: config.apiKeyEncrypted ? config.apiKeyMasked : null,
    updatedAt: config.updatedAt,
  };
}

export function validatePublicBaseUrl(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const raw = input.trim();
  if (!raw || raw.length > 200) return null;
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== 'https:') return null;
  const host = url.hostname.toLowerCase();
  if (!host || host === 'localhost' || host === '::1' || host.endsWith('.local')) return null;
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) return null;
  if (/^172\.(1[6-9]|2[0-9]|3[01])\./.test(host)) return null;
  if (url.username || url.password) return null;
  return (url.origin + url.pathname).replace(/\/+$/, '');
}

function requiredInt(input: Record<string, unknown>, key: 'maxTokensPerRequest' | 'maxRequestsPerDay' | 'rateLimitPerMinute', previous: StoredAiConfig): number {
  const spec = AI_LIMITS[key];
  const raw = input[key];
  if (raw === undefined || raw === null || raw === '') return previous[key] ?? spec.default;
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < spec.min || n > spec.max) {
    throw new AiError('invalid_input', key + ' doit etre un entier entre ' + spec.min + ' et ' + spec.max, 400);
  }
  return n;
}

export function normalizeAiConfigInput(input: Record<string, unknown>, previous: StoredAiConfig, encryptionKey?: string): StoredAiConfig {
  const providerRaw = input.provider === undefined ? previous.provider : String(input.provider);
  if (!(AI_PROVIDERS as readonly string[]).includes(providerRaw)) throw new AiError('invalid_input', 'fournisseur IA invalide', 400);
  const provider = providerRaw as AiProvider;
  const enabled = input.enabled === undefined ? previous.enabled : input.enabled === true;
  const modelRaw = input.model === undefined ? previous.model : String(input.model);
  const model = (modelRaw || AI_DEFAULT_MODELS[provider]).trim();
  if (!model || model.length > 80 || !/^[A-Za-z0-9._:\/@-]+$/.test(model)) throw new AiError('invalid_input', 'modele IA invalide', 400);
  let baseUrl: string | null = null;
  if (provider === 'compatible') {
    const candidate = input.baseUrl === undefined ? previous.baseUrl : input.baseUrl;
    baseUrl = validatePublicBaseUrl(candidate);
    if (!baseUrl) throw new AiError('invalid_input', 'URL compatible https publique requise', 400);
  }
  let systemPrompt: string | null = previous.systemPrompt;
  if (input.systemPrompt !== undefined) {
    const raw = input.systemPrompt === null ? '' : String(input.systemPrompt).trim();
    if (raw.length > AI_LIMITS.systemPromptMax) throw new AiError('invalid_input', 'prompt systeme trop long', 400);
    systemPrompt = raw || null;
  }
  const maxTokensPerRequest = requiredInt(input, 'maxTokensPerRequest', previous);
  const maxRequestsPerDay = requiredInt(input, 'maxRequestsPerDay', previous);
  const rateLimitPerMinute = requiredInt(input, 'rateLimitPerMinute', previous);
  let apiKeyEncrypted = previous.apiKeyEncrypted;
  let apiKeyMasked = previous.apiKeyMasked;
  if (input.clearKey === true) {
    apiKeyEncrypted = null;
    apiKeyMasked = null;
  } else if (typeof input.apiKey === 'string' && input.apiKey.trim()) {
    const key = input.apiKey.trim();
    if (key.length < 8 || key.length > 256 || /\s/.test(key)) throw new AiError('invalid_input', 'cle API invalide', 400);
    if (!encryptionKey) throw new AiError('server_misconfigured', 'cle de chiffrement absente', 500);
    apiKeyEncrypted = encryptSecret(key, encryptionKey);
    apiKeyMasked = maskAiKey(key);
  }
  return {
    enabled,
    provider,
    model,
    baseUrl,
    systemPrompt,
    maxTokensPerRequest,
    maxRequestsPerDay,
    rateLimitPerMinute,
    apiKeyEncrypted,
    apiKeyMasked,
    updatedAt: new Date().toISOString(),
  };
}

export interface AiPrismaLike {
  moduleSettings: {
    findUnique(args: unknown): Promise<{ settings?: unknown } | null>;
    upsert(args: unknown): Promise<unknown>;
  };
  auditLog?: { create(args: unknown): Promise<unknown> };
}

export function aiModuleId(botId: string): string {
  return botId + ':ai-assistant';
}

export async function loadStoredAiConfig(prisma: AiPrismaLike, botId: string, guildId: string): Promise<StoredAiConfig> {
  const row = await prisma.moduleSettings.findUnique({ where: { guildId_moduleId: { guildId, moduleId: aiModuleId(botId) } } }).catch(() => null);
  return parseStoredAiConfig(row?.settings);
}

export async function saveStoredAiConfig(prisma: AiPrismaLike, botId: string, guildId: string, config: StoredAiConfig): Promise<StoredAiConfig> {
  const settings = config as unknown as Record<string, unknown>;
  await prisma.moduleSettings.upsert({
    where: { guildId_moduleId: { guildId, moduleId: aiModuleId(botId) } },
    update: { enabled: config.enabled, settings },
    create: { guildId, moduleId: aiModuleId(botId), enabled: config.enabled, settings },
  });
  return config;
}

export function resolveProviderBaseUrl(config: StoredAiConfig): string | null {
  if (config.provider === 'groq') return 'https://api.groq.com/openai/v1';
  if (config.provider === 'openai') return 'https://api.openai.com/v1';
  return validatePublicBaseUrl(config.baseUrl);
}

export async function callAiProvider(input: {
  config: StoredAiConfig;
  apiKey: string;
  messages: AiMessage[];
  fetchImpl?: AiFetch;
  timeoutMs?: number;
}): Promise<AiCallResult> {
  const config = input.config;
  if (!config.enabled || !config.apiKeyEncrypted || !input.apiKey || !config.model) {
    return { ok: false, code: 'not_configured', message: 'IA non configuree' };
  }
  const base = resolveProviderBaseUrl(config);
  if (!base) return { ok: false, code: 'not_configured', message: 'fournisseur IA non configure' };
  const fetchImpl = input.fetchImpl ?? ((globalThis as any).fetch as AiFetch);
  if (typeof fetchImpl !== 'function') return { ok: false, code: 'provider_error', message: 'fournisseur IA indisponible' };
  const timeoutMs = Math.max(50, Math.min(30000, input.timeoutMs ?? 12000));
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('ai_timeout')), timeoutMs);
    });
    const response = await Promise.race([
      fetchImpl(base.replace(/\/+$/, '') + '/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + input.apiKey },
        body: JSON.stringify({
          model: config.model,
          messages: input.messages,
          max_tokens: config.maxTokensPerRequest,
          temperature: 0.2,
          stream: false,
        }),
      }),
      timeoutPromise,
    ]);
    if (!response || typeof response.status !== 'number') return { ok: false, code: 'provider_error', message: 'fournisseur IA indisponible' };
    if (!response.ok) return { ok: false, code: 'provider_error', message: 'fournisseur IA indisponible (HTTP ' + response.status + ')' };
    let payload: unknown;
    try { payload = await response.json(); } catch { return { ok: false, code: 'invalid_response', message: 'reponse IA illisible' }; }
    const p = payload as { choices?: Array<{ message?: { content?: unknown } }> } | null;
    const content = p && Array.isArray(p.choices) && p.choices[0] && p.choices[0].message ? p.choices[0].message.content : null;
    if (typeof content !== 'string' || !content.trim()) return { ok: false, code: 'invalid_response', message: 'reponse IA vide' };
    return { ok: true, text: content, provider: config.provider, model: config.model, status: response.status };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/ai_timeout|abort|timeout/i.test(message)) return { ok: false, code: 'timeout', message: 'delai IA depasse' };
    return { ok: false, code: 'provider_error', message: 'fournisseur IA indisponible' };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function sanitizeAiText(input: unknown, maxLen = AI_LIMITS.replyMax): string {
  let text = String(input ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ');
  text = text.replace(/@(everyone|here)/gi, '[$1]');
  text = text.replace(/\r\n/g, '\n').replace(/[ \t]{2,}/g, ' ').trim();
  if (text.length > maxLen) text = text.slice(0, maxLen);
  return text;
}

export function effectiveSystemPrompt(config: StoredAiConfig): string {
  const custom = config.systemPrompt?.trim();
  return custom ? custom : DEFAULT_AI_SYSTEM_PROMPT;
}

export interface MentionContext {
  guildName: string;
  channelName: string;
  authorName: string;
  question: string;
}

export function buildMentionMessages(config: StoredAiConfig, ctx: MentionContext, history: AiMemoryMessage[] = []): AiMessage[] {
  const question = sanitizeAiText(ctx.question, AI_LIMITS.questionMax);
  if (!question) throw new AiError('invalid_input', 'question vide', 400);
  const context = 'Contexte serveur minimal: serveur "' + sanitizeAiText(ctx.guildName, 100) + '", salon "' + sanitizeAiText(ctx.channelName, 100) + '". Auteur: "' + sanitizeAiText(ctx.authorName, 100) + '".';
  const out: AiMessage[] = [{ role: 'system', content: effectiveSystemPrompt(config) }];
  const hist = Array.isArray(history) ? history.slice(-AI_MEMORY_LIMITS.maxMessages) : [];
  const kept: AiMemoryMessage[] = [];
  let chars = 0;
  for (let i = hist.length - 1; i >= 0; i -= 1) {
    const h = hist[i]!;
    const content = redactForMemory(h.content);
    if (!content) continue;
    if (chars + content.length > AI_MEMORY_LIMITS.maxContextChars) continue;
    kept.unshift({ role: h.role === 'assistant' ? 'assistant' : 'user', content, at: h.at });
    chars += content.length;
  }
  for (const h of kept) out.push({ role: h.role, content: h.content });
  out.push({ role: 'user', content: context + '\nQuestion: ' + question + '\nConsigne: reponds uniquement par du texte utile, sans proposer ni executer d action sensible.' });
  return out;
}

export interface AiTicketMessage { author: string; content: string; at?: string }
export interface AiTicketContext { id: string; subject: string; status?: string; messages: AiTicketMessage[] }

export const AI_TRIAGE_CATEGORIES = ['question', 'bug', 'compte', 'partenariat', 'signalement', 'autre'] as const;
export type AiTriageCategory = (typeof AI_TRIAGE_CATEGORIES)[number];
export const AI_TRIAGE_PRIORITIES = ['basse', 'normale', 'haute', 'urgente'] as const;
export type AiTriagePriority = (typeof AI_TRIAGE_PRIORITIES)[number];

export interface AiProposedAction { kind: 'ticket_reply'; text: string }
export interface AiTicketTriage {
  summary: string;
  category: AiTriageCategory;
  priority: AiTriagePriority;
  needsStaff: boolean;
  suggestedReply: string | null;
  proposedAction: AiProposedAction | null;
}

export function fallbackTicketTriage(reason?: string): AiTicketTriage {
  return {
    summary: reason ? 'Resume indisponible (' + reason + ')' : 'Resume indisponible.',
    category: 'autre',
    priority: 'normale',
    needsStaff: true,
    suggestedReply: null,
    proposedAction: null,
  };
}

export function buildTicketTriageMessages(config: StoredAiConfig, ticket: AiTicketContext): AiMessage[] {
  const lines = ticket.messages.slice(0, 30).map((m) => '-' + sanitizeAiText(m.author, 60) + ': ' + sanitizeAiText(m.content, 500)).join('\n');
  const contract = 'Mission de triage: resume le ticket pour le staff. Reponds uniquement par un objet JSON strict, sans texte autour, avec les cles: summary (texte <= 600), category (question|bug|compte|partenariat|signalement|autre), priority (basse|normale|haute|urgente), needsStaff (booleen), suggestedReply (texte <= 800 ou null), proposedAction (objet {"kind":"ticket_reply","text":"..."} ou null). N execute jamais d action.';
  return [
    { role: 'system', content: effectiveSystemPrompt(config) + '\n\n' + contract },
    { role: 'user', content: 'Ticket ' + sanitizeAiText(ticket.id, 60) + '\nSujet: ' + sanitizeAiText(ticket.subject, 200) + '\nStatut: ' + sanitizeAiText(ticket.status ?? 'open', 30) + '\nMessages:\n' + (lines || '(aucun message)') },
  ];
}

export function parseTicketTriageResponse(rawText: string): AiTicketTriage {
  let raw = String(rawText ?? '').trim();
  if (!raw) return fallbackTicketTriage('reponse vide');
  const fence = raw.match(/\x60\x60\x60(?:json)?\s*([\s\S]*?)\x60\x60\x60/i);
  const fenced = fence && fence[1];
  if (fenced) raw = fenced.trim();
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start >= 0 && end > start) raw = raw.slice(start, end + 1);
  let obj: Record<string, unknown>;
  try { obj = JSON.parse(raw) as Record<string, unknown>; } catch { return fallbackTicketTriage('JSON invalide'); }
  const summary = sanitizeAiText(obj.summary, 600);
  if (!summary) return fallbackTicketTriage('resume absent');
  const category = (AI_TRIAGE_CATEGORIES as readonly string[]).includes(String(obj.category)) ? obj.category as AiTriageCategory : 'autre';
  const priority = (AI_TRIAGE_PRIORITIES as readonly string[]).includes(String(obj.priority)) ? obj.priority as AiTriagePriority : 'normale';
  let proposedAction: AiProposedAction | null = null;
  const pa = obj.proposedAction && typeof obj.proposedAction === 'object' && !Array.isArray(obj.proposedAction) ? obj.proposedAction as Record<string, unknown> : null;
  if (pa && pa.kind === 'ticket_reply' && typeof pa.text === 'string') {
    const text = sanitizeAiText(pa.text, AI_LIMITS.triageMax);
    if (text) proposedAction = { kind: 'ticket_reply', text };
  }
  return {
    summary,
    category,
    priority,
    needsStaff: obj.needsStaff !== false,
    suggestedReply: typeof obj.suggestedReply === 'string' ? sanitizeAiText(obj.suggestedReply, AI_LIMITS.triageMax) || null : null,
    proposedAction,
  };
}

export async function triageTicketWithAi(input: {
  config: StoredAiConfig;
  apiKey: string;
  ticket: AiTicketContext;
  fetchImpl?: AiFetch;
  timeoutMs?: number;
}): Promise<{ ok: boolean; triage: AiTicketTriage; error: { code: string; message: string } | null }> {
  const messages = buildTicketTriageMessages(input.config, input.ticket);
  const res = await callAiProvider({ config: input.config, apiKey: input.apiKey, messages, fetchImpl: input.fetchImpl, timeoutMs: input.timeoutMs });
  if (!res.ok) return { ok: false, triage: fallbackTicketTriage(res.message), error: { code: res.code, message: res.message } };
  const triage = parseTicketTriageResponse(res.text);
  const failed = /^Resume indisponible/.test(triage.summary);
  return { ok: !failed, triage, error: failed ? { code: 'invalid_response', message: 'reponse IA inexploitable' } : null };
}

export class AiRequestLimiter {
  private hits = new Map<string, number[]>();
  consume(key: string, config: Pick<StoredAiConfig, 'rateLimitPerMinute' | 'maxRequestsPerDay'>, now = Date.now()): { ok: true } | { ok: false; code: 'rate_limited' | 'quota_exceeded'; retryAfterSec: number } {
    const list = (this.hits.get(key) ?? []).filter((t) => t > now - 86_400_000);
    const lastMinute = list.filter((t) => now - t < 60_000);
    if (list.length >= config.maxRequestsPerDay) {
      this.hits.set(key, list);
      return { ok: false, code: 'quota_exceeded', retryAfterSec: Math.max(1, Math.ceil((list[0]! + 86_400_000 - now) / 1000)) };
    }
    if (lastMinute.length >= config.rateLimitPerMinute) {
      this.hits.set(key, list);
      return { ok: false, code: 'rate_limited', retryAfterSec: Math.max(1, Math.ceil((lastMinute[0]! + 60_000 - now) / 1000)) };
    }
    list.push(now);
    if (list.length > 5000) list.splice(0, list.length - 5000);
    this.hits.set(key, list);
    return { ok: true };
  }
  reset(): void { this.hits.clear(); }
}

export interface AiProposalActor {
  userId: string;
  canManageChannels: boolean;
  supportRoleId?: string | null;
  roleIds?: string[];
}

export type AiProposalStatus = 'pending' | 'approved' | 'rejected' | 'expired';
export interface AiProposalEntry {
  id: string;
  botId: string;
  guildId: string;
  ticketId: string | null;
  action: AiProposedAction;
  status: AiProposalStatus;
  createdAt: number;
  expiresAt: number;
  requestedBy: string;
  decidedBy: string | null;
  decidedAt: number | null;
  executed: boolean;
  executedBy: string | null;
  executedAt: number | null;
}

export function actorCanHandleTicket(actor: AiProposalActor): boolean {
  if (actor.canManageChannels) return true;
  return Boolean(actor.supportRoleId && Array.isArray(actor.roleIds) && actor.roleIds.includes(actor.supportRoleId));
}

export function evaluateProposedAction(action: AiProposedAction | null | undefined, actor: AiProposalActor): { allowed: boolean; code: string | null; requiresStaffApproval: true } {
  if (!action || action.kind !== 'ticket_reply' || !action.text) return { allowed: false, code: 'action_not_allowed', requiresStaffApproval: true };
  if (!actorCanHandleTicket(actor)) return { allowed: false, code: 'missing_permission', requiresStaffApproval: true };
  return { allowed: true, code: null, requiresStaffApproval: true };
}

export class AiProposalQueue {
  private entries: AiProposalEntry[] = [];
  private seq = 0;
  constructor(private readonly now: () => number = () => Date.now()) {}
  propose(input: { botId: string; guildId: string; ticketId?: string | null; action: AiProposedAction; actor: AiProposalActor }): { ok: true; entry: AiProposalEntry } | { ok: false; code: string } {
    const verdict = evaluateProposedAction(input.action, input.actor);
    if (!verdict.allowed) return { ok: false, code: verdict.code ?? 'action_not_allowed' };
    const t = this.now();
    const entry: AiProposalEntry = {
      id: 'aip-' + (++this.seq),
      botId: input.botId,
      guildId: input.guildId,
      ticketId: input.ticketId ?? null,
      action: input.action,
      status: 'pending',
      createdAt: t,
      expiresAt: t + AI_LIMITS.proposalTtlMs,
      requestedBy: input.actor.userId,
      decidedBy: null,
      decidedAt: null,
      executed: false,
      executedBy: null,
      executedAt: null,
    };
    this.entries.push(entry);
    if (this.entries.length > 500) this.entries.splice(0, this.entries.length - 500);
    return { ok: true, entry };
  }
  private sweep(): void {
    const t = this.now();
    for (const e of this.entries) if (e.status === 'pending' && e.expiresAt <= t) e.status = 'expired';
  }
  list(filter: { botId?: string; guildId?: string; status?: AiProposalStatus } = {}): AiProposalEntry[] {
    this.sweep();
    return this.entries.filter((e) => (!filter.botId || e.botId === filter.botId) && (!filter.guildId || e.guildId === filter.guildId) && (!filter.status || e.status === filter.status)).slice(-100);
  }
  approve(id: string, approver: AiProposalActor, confirm: boolean): { ok: true; entry: AiProposalEntry; executed: false } | { ok: false; code: string } {
    this.sweep();
    const entry = this.entries.find((e) => e.id === id);
    if (!entry) return { ok: false, code: 'proposal_not_found' };
    if (entry.status !== 'pending') return { ok: false, code: 'invalid_state' };
    if (confirm !== true) return { ok: false, code: 'confirmation_required' };
    const verdict = evaluateProposedAction(entry.action, approver);
    if (!verdict.allowed) return { ok: false, code: verdict.code ?? 'missing_permission' };
    entry.status = 'approved';
    entry.decidedBy = approver.userId;
    entry.decidedAt = this.now();
    return { ok: true, entry, executed: false };
  }
  reject(id: string, approver: AiProposalActor): { ok: true; entry: AiProposalEntry } | { ok: false; code: string } {
    this.sweep();
    const entry = this.entries.find((e) => e.id === id);
    if (!entry) return { ok: false, code: 'proposal_not_found' };
    if (entry.status !== 'pending') return { ok: false, code: 'invalid_state' };
    if (!actorCanHandleTicket(approver)) return { ok: false, code: 'missing_permission' };
    entry.status = 'rejected';
    entry.decidedBy = approver.userId;
    entry.decidedAt = this.now();
    return { ok: true, entry };
  }
  get(id: string): AiProposalEntry | undefined {
    this.sweep();
    return this.entries.find((e) => e.id === id);
  }
  markExecuted(id: string, actorId: string): AiProposalEntry | null {
    const entry = this.get(id);
    if (!entry) return null;
    entry.executed = true;
    entry.executedBy = actorId;
    entry.executedAt = this.now();
    return entry;
  }
  clear(): void { this.entries = []; this.seq = 0; }
}

export const AI_PROPOSALS = new AiProposalQueue();

export interface AiGuildRef { botId: string; botName?: string; guildId: string; guildName?: string; memberCount?: number }

export interface AiTriageResult {
  ok: boolean;
  ticketId: string;
  subject?: string;
  channelId?: string;
  messageCount?: number;
  triage: AiTicketTriage;
  error?: { code: string; message: string } | null;
  proposalId?: string | null;
}

export interface AiExecutionOutcome { ok: boolean; code?: string; message?: string; ticketId?: string | null; }

export interface AiRuntime {
  aiGuilds(): AiGuildRef[];
  aiTriageTicket?(botId: string, guildId: string, ticketId: string): Promise<AiTriageResult>;
  aiExecuteProposal?(input: { botId: string; guildId: string; ticketId: string | null; action: AiProposedAction; actor: AiProposalActor }): Promise<AiExecutionOutcome>;
}

export const AI_PUBLIC_DEFAULTS = {
  enabled: false,
  provider: 'groq' as AiProvider,
  model: AI_DEFAULT_MODELS.groq,
  maxTokensPerRequest: AI_LIMITS.maxTokensPerRequest.default,
  maxRequestsPerDay: AI_LIMITS.maxRequestsPerDay.default,
  rateLimitPerMinute: AI_LIMITS.rateLimitPerMinute.default,
  enabledByDefault: false,
};

export const AI_EXECUTABLE_ACTIONS = ['ticket_reply'] as const;

export function isExecutableAiAction(action: AiProposedAction | null | undefined): action is AiProposedAction {
  if (!action || action.kind !== 'ticket_reply' || typeof action.text !== 'string') return false;
  const text = sanitizeAiText(action.text, AI_LIMITS.triageMax);
  return text.length > 0 && text.length <= AI_LIMITS.triageMax;
}

export function canActorExecuteProposal(entry: AiProposalEntry | null | undefined, actor: AiProposalActor): { allowed: boolean; code: string | null } {
  if (!entry || entry.status !== 'approved') return { allowed: false, code: 'invalid_state' };
  if (entry.executed) return { allowed: false, code: 'already_executed' };
  if (!isExecutableAiAction(entry.action)) return { allowed: false, code: 'action_not_allowed' };
  if (!actorCanHandleTicket(actor)) return { allowed: false, code: 'missing_permission' };
  return { allowed: true, code: null };
}

async function auditAiExecution(prisma: AiPrismaLike | undefined, entry: AiProposalEntry, actorId: string, outcome: string, code: string | null): Promise<void> {
  if (!prisma || !prisma.auditLog) return;
  await prisma.auditLog.create({ data: {
    actorId,
    action: 'admin.ai.proposal.execute',
    target: entry.botId + ':' + entry.guildId + (entry.ticketId ? ':' + entry.ticketId : ''),
    details: { proposalId: entry.id, ticketId: entry.ticketId, actionKind: entry.action && entry.action.kind ? entry.action.kind : 'unknown', outcome, code },
  } }).catch(() => {});
}

export async function executeApprovedAiProposal(input: {
  queue: AiProposalQueue;
  id: string;
  approver: AiProposalActor;
  confirm: boolean;
  runtime: AiRuntime;
  prisma?: AiPrismaLike;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  const entry = input.queue.get(input.id);
  if (!entry) return { status: 404, body: { error: 'proposition introuvable', code: 'proposal_not_found' } };
  if (input.confirm !== true) return { status: 400, body: { error: 'confirmation explicite requise', code: 'confirmation_required', executed: false } };
  const verdict = canActorExecuteProposal(entry, input.approver);
  if (!verdict.allowed) {
    const code = verdict.code ?? 'invalid_state';
    await auditAiExecution(input.prisma, entry, input.approver.userId, 'refused', code);
    if (code === 'missing_permission' || code === 'action_not_allowed') return { status: 403, body: { error: code === 'missing_permission' ? 'permission staff requise' : 'action hors perimetre autorise', code, executed: false } };
    if (code === 'already_executed') return { status: 409, body: { error: 'proposition deja executee', code, executed: false } };
    return { status: 409, body: { error: 'proposition non executable', code, executed: false } };
  }
  if (typeof input.runtime.aiExecuteProposal !== 'function') {
    await auditAiExecution(input.prisma, entry, input.approver.userId, 'refused', 'target_unavailable');
    return { status: 503, body: { error: 'executeur indisponible', code: 'target_unavailable', executed: false } };
  }
  const action: AiProposedAction = { kind: 'ticket_reply', text: sanitizeAiText(entry.action.text, AI_LIMITS.triageMax) };
  let outcome: AiExecutionOutcome;
  try {
    outcome = await input.runtime.aiExecuteProposal({ botId: entry.botId, guildId: entry.guildId, ticketId: entry.ticketId, action, actor: input.approver });
  } catch {
    outcome = { ok: false, code: 'execution_failed', message: 'execution impossible' };
  }
  if (outcome && outcome.ok === true) {
    const marked = input.queue.markExecuted(entry.id, input.approver.userId);
    await auditAiExecution(input.prisma, entry, input.approver.userId, 'executed', null);
    return { status: 200, body: { ok: true, proposal: marked, executed: true } };
  }
  const code = outcome && outcome.code ? outcome.code : 'execution_refused';
  await auditAiExecution(input.prisma, entry, input.approver.userId, 'refused', code);
  const status = code === 'missing_permission' || code === 'missing_target_permission' ? 403 : 409;
  return { status, body: { error: outcome && outcome.message ? outcome.message : 'execution refusee', code, executed: false } };
}

export interface AiAdminDeps {
  method: string;
  path: string;
  query?: URLSearchParams;
  readBody: () => Promise<unknown>;
  runtime: AiRuntime;
  prisma: AiPrismaLike;
  encryptionKey?: string;
  queue?: AiProposalQueue;
}

export interface AiAdminResponse { status: number; body: Record<string, unknown> }

export async function handleAiAdminRequest(deps: AiAdminDeps): Promise<AiAdminResponse | null> {
  const { method, path, runtime, prisma } = deps;
  const queue = deps.queue ?? AI_PROPOSALS;
  const query = deps.query ?? new URLSearchParams();
  const guildExists = (botId: string, guildId: string) => runtime.aiGuilds().some((g) => g.botId === botId && g.guildId === guildId);
  try {
    if (method === 'GET' && path === '/api/admin/ai') {
      return { status: 200, body: { ok: true, guilds: runtime.aiGuilds(), providers: [...AI_PROVIDERS], defaults: AI_PUBLIC_DEFAULTS, limits: AI_LIMITS, proposals: queue.list({}).slice(-50) } };
    }
    if (method === 'GET' && path === '/api/admin/ai/config') {
      const botId = String(query.get('botId') ?? '');
      const guildId = String(query.get('guildId') ?? '');
      if (!botId || !guildId) return { status: 400, body: { error: 'botId et guildId requis', code: 'invalid_input' } };
      if (!guildExists(botId, guildId)) return { status: 404, body: { error: 'serveur introuvable pour ce bot', code: 'guild_not_found' } };
      const stored = await loadStoredAiConfig(prisma, botId, guildId);
      return { status: 200, body: { ok: true, config: publicAiConfig(stored), active: isAiActive(stored) } };
    }
    if (method === 'POST' && path === '/api/admin/ai/config') {
      const body = (await deps.readBody().catch(() => ({}))) as Record<string, unknown>;
      const botId = String(body.botId ?? '');
      const guildId = String(body.guildId ?? '');
      if (!botId || !guildId) return { status: 400, body: { error: 'botId et guildId requis', code: 'invalid_input' } };
      if (!guildExists(botId, guildId)) return { status: 404, body: { error: 'serveur introuvable pour ce bot', code: 'guild_not_found' } };
      if (body.confirm !== true) return { status: 400, body: { error: 'confirmation explicite requise', code: 'confirmation_required' } };
      const previous = await loadStoredAiConfig(prisma, botId, guildId);
      const next = normalizeAiConfigInput(body, previous, deps.encryptionKey);
      await saveStoredAiConfig(prisma, botId, guildId, next);
      const keyChanged = Boolean(typeof body.apiKey === 'string' && body.apiKey.trim()) || body.clearKey === true;
      if (prisma.auditLog) {
        await prisma.auditLog.create({ data: { actorId: 'admin-panel', action: 'admin.ai.config.update', target: botId + ':' + guildId, details: { provider: next.provider, model: next.model, enabled: next.enabled, active: isAiActive(next), keyChanged, keyMasked: next.apiKeyEncrypted ? next.apiKeyMasked : null } } }).catch(() => {});
      }
      return { status: 200, body: { ok: true, config: publicAiConfig(next), active: isAiActive(next) } };
    }
    if (method === 'POST' && path === '/api/admin/ai/tickets/triage') {
      const body = (await deps.readBody().catch(() => ({}))) as Record<string, unknown>;
      const botId = String(body.botId ?? '');
      const guildId = String(body.guildId ?? '');
      const ticketId = String(body.ticketId ?? '').trim();
      if (!botId || !guildId || !ticketId || ticketId.length > 80) return { status: 400, body: { error: 'botId, guildId et ticketId requis', code: 'invalid_input' } };
      if (!guildExists(botId, guildId)) return { status: 404, body: { error: 'serveur introuvable pour ce bot', code: 'guild_not_found' } };
      if (typeof runtime.aiTriageTicket !== 'function') return { status: 503, body: { error: 'triage IA indisponible', code: 'target_unavailable' } };
      const result = await runtime.aiTriageTicket(botId, guildId, ticketId);
      return { status: 200, body: { ...result } };
    }
    if (method === 'GET' && path === '/api/admin/ai/proposals') {
      const status = query.get('status') as AiProposalStatus | null;
      const filter: { botId?: string; guildId?: string; status?: AiProposalStatus } = {};
      if (query.get('botId')) filter.botId = String(query.get('botId'));
      if (query.get('guildId')) filter.guildId = String(query.get('guildId'));
      if (status && ['pending', 'approved', 'rejected', 'expired'].includes(status)) filter.status = status;
      return { status: 200, body: { ok: true, proposals: queue.list(filter) } };
    }
    if (method === 'POST' && path === '/api/admin/ai/proposals/approve') {
      const body = (await deps.readBody().catch(() => ({}))) as Record<string, unknown>;
      const id = String(body.id ?? '').trim();
      if (!id) return { status: 400, body: { error: 'identifiant de proposition requis', code: 'invalid_input' } };
      const res = queue.approve(id, { userId: String(body.approverId ?? 'admin-panel'), canManageChannels: true }, body.confirm === true);
      if (!res.ok) return mapProposalError(res.code);
      return { status: 200, body: { ok: true, proposal: res.entry, executed: false } };
    }
    if (method === 'POST' && path === '/api/admin/ai/proposals/execute') {
      const body = (await deps.readBody().catch(() => ({}))) as Record<string, unknown>;
      const id = String(body.id ?? '').trim();
      if (!id) return { status: 400, body: { error: 'identifiant de proposition requis', code: 'invalid_input' } };
      return executeApprovedAiProposal({
        queue,
        id,
        approver: { userId: String(body.approverId ?? 'admin-panel'), canManageChannels: true },
        confirm: body.confirm === true,
        runtime,
        prisma,
      });
    }
    if (method === 'POST' && path === '/api/admin/ai/proposals/reject') {
      const body = (await deps.readBody().catch(() => ({}))) as Record<string, unknown>;
      const id = String(body.id ?? '').trim();
      if (!id) return { status: 400, body: { error: 'identifiant de proposition requis', code: 'invalid_input' } };
      const res = queue.reject(id, { userId: String(body.approverId ?? 'admin-panel'), canManageChannels: true });
      if (!res.ok) return mapProposalError(res.code);
      return { status: 200, body: { ok: true, proposal: res.entry } };
    }
    return null;
  } catch (err) {
    if (err instanceof AiError) return { status: err.status, body: { error: err.message, code: err.code } };
    return { status: 500, body: { error: 'erreur IA interne', code: 'internal_error' } };
  }
}

function mapProposalError(code: string): AiAdminResponse {
  if (code === 'proposal_not_found') return { status: 404, body: { error: 'proposition introuvable', code } };
  if (code === 'missing_permission') return { status: 403, body: { error: 'permission staff requise', code } };
  if (code === 'confirmation_required') return { status: 400, body: { error: 'confirmation explicite requise', code } };
  return { status: 409, body: { error: 'proposition non modifiable', code } };
}

/** Dechiffre la cle stockee uniquement au moment de l appel fournisseur. */
export function revealAiKey(config: StoredAiConfig, encryptionKey?: string): string | null {
  if (!config.apiKeyEncrypted || !encryptionKey) return null;
  try { return decryptSecret(config.apiKeyEncrypted, encryptionKey); } catch { return null; }
}
