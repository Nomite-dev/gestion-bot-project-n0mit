/**
 * V2-99 - coffre admin des cles API : rotation, revocation et tracabilite des tests.
 * Le secret saisi n est jamais renvoye ni journalise en clair : seules des formes masquees
 * (4 derniers caracteres) et des horodatages sont exposes. Chiffrement via @nomite/core.
 */
import { decryptSecret, encryptSecret, redactSecrets } from '@nomite/core';
import { isAiActive, loadStoredAiConfig, saveStoredAiConfig, type StoredAiConfig } from './ai-assistant';

export const API_KEY_ADMIN_PATH = '/api/admin/api-keys';
export const API_KEY_TARGETS = ['ai', 'blacklist'] as const;
export type ApiKeyTarget = (typeof API_KEY_TARGETS)[number];
export const BLACKLIST_CREDENTIALS_GUILD_ID = '__blacklist__';
export const BLACKLIST_CREDENTIALS_MODULE_ID = 'api-credentials';
export const API_TEST_SUMMARY_MAX = 240;
export const API_TEST_MODULE_SUFFIX = ':api-tests';
export const API_KEY_AGE_WARN_DAYS = 90;
export const API_KEY_AGE_EXPIRE_DAYS = 180;
export const API_KEY_AGE_MAX_DAYS = 3650;
export type ApiKeyAgeStatus = 'missing' | 'ok' | 'warn' | 'expired' | 'unknown';
export interface ApiKeyAgeInfo {
  updatedAt: string | null;
  ageDays: number | null;
  warnAfterDays: number;
  expiresAt: string | null;
  expiresInDays: number | null;
  status: ApiKeyAgeStatus;
  message: string;
}
export interface ApiKeyHygiene extends ApiKeyAgeInfo {
  formatValid: boolean | null;
  formatMessage: string;
}

export interface ApiKeyPrismaLike {
  moduleSettings: {
    findUnique(args: unknown): Promise<{ settings?: unknown } | null>;
    upsert(args: unknown): Promise<unknown>;
  };
  auditLog?: { create(args: unknown): Promise<unknown> };
}

export interface BlacklistGuardLike {
  useApiKeyOverride?: (apiKey: string | null) => void;
}

export type ApiKeyFormatCheck = { ok: true; key: string } | { ok: false; code: 'invalid_key_format'; error: string };

const AI_KEY_PATTERNS: Record<string, RegExp> = {
  groq: /^gsk_[A-Za-z0-9_-]{16,256}$/,
  openai: /^sk-[A-Za-z0-9_-]{16,256}$/,
  compatible: /^[A-Za-z0-9._-]{16,256}$/,
};

/** Valide le format d une cle fournisseur avant tout chiffrement. */
export function validateAiKeyFormat(provider: unknown, raw: unknown): ApiKeyFormatCheck {
  const p = typeof provider === 'string' && provider ? provider : 'groq';
  const key = typeof raw === 'string' ? raw.trim() : '';
  if (key.length < 16 || key.length > 256) return { ok: false, code: 'invalid_key_format', error: 'cle API IA invalide : longueur hors limite (16 a 256)' };
  if (/[^A-Za-z0-9._-]/.test(key)) return { ok: false, code: 'invalid_key_format', error: 'cle API IA invalide : caracteres non autorises' };
  const pattern = AI_KEY_PATTERNS[p] ?? AI_KEY_PATTERNS.compatible!;
  if (!pattern.test(key)) return { ok: false, code: 'invalid_key_format', error: 'format de cle IA invalide pour le fournisseur ' + p };
  return { ok: true, key };
}

/** Cle Blacklist : jeton opaque borne, sans espace ni caractere de controle. */
export function validateBlacklistKeyFormat(raw: unknown): ApiKeyFormatCheck {
  const key = typeof raw === 'string' ? raw.trim() : '';
  if (key.length < 24 || key.length > 128) return { ok: false, code: 'invalid_key_format', error: 'cle API Blacklist invalide : longueur hors limite (24 a 128)' };
  if (!/^[A-Za-z0-9._-]+$/.test(key)) return { ok: false, code: 'invalid_key_format', error: 'cle API Blacklist invalide : caracteres non autorises' };
  return { ok: true, key };
}

/** Masquage strict : seuls les 4 derniers caracteres sont conserves. */
export function maskApiKeyStrict(raw: unknown): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) return '';
  if (value.length <= 8) return '****';
  return '****' + value.slice(-4);
}

/** Indicateur borne d anciennete et d expiration de cle, sans aucun secret. */
export function assessApiKeyAge(updatedAt: unknown, now: Date = new Date(), configured = true): ApiKeyAgeInfo {
  const base = { updatedAt: null as string | null, ageDays: null as number | null, warnAfterDays: API_KEY_AGE_WARN_DAYS, expiresAt: null as string | null, expiresInDays: null as number | null };
  if (!configured) return { ...base, status: 'missing', message: 'aucune cle configuree' };
  const raw = typeof updatedAt === 'string' ? updatedAt.trim() : '';
  const parsed = raw ? Date.parse(raw) : NaN;
  if (!raw || !Number.isFinite(parsed)) return { ...base, status: 'unknown', message: 'anciennete inconnue' };
  const dayMs = 86400000;
  const ageDays = Math.min(API_KEY_AGE_MAX_DAYS, Math.max(0, Math.floor((now.getTime() - parsed) / dayMs)));
  const expiryMs = parsed + API_KEY_AGE_EXPIRE_DAYS * dayMs;
  const expiresInDays = Math.max(-API_KEY_AGE_MAX_DAYS, Math.min(API_KEY_AGE_MAX_DAYS, Math.ceil((expiryMs - now.getTime()) / dayMs)));
  let status: ApiKeyAgeStatus = 'ok';
  let message = 'cle recente (' + ageDays + ' j)';
  if (ageDays >= API_KEY_AGE_EXPIRE_DAYS) { status = 'expired'; message = 'cle expiree (' + ageDays + ' j) : rotation requise'; }
  else if (ageDays >= API_KEY_AGE_WARN_DAYS) { status = 'warn'; message = 'cle ancienne (' + ageDays + ' j) : rotation recommandee'; }
  return { ...base, updatedAt: new Date(parsed).toISOString(), ageDays, expiresAt: new Date(expiryMs).toISOString(), expiresInDays, status, message };
}

/** Verifie le format de la cle IA stockee sans jamais renvoyer son contenu. */
export function assessStoredAiKeyFormat(provider: unknown, encrypted: unknown, encryptionKey?: string): boolean | null {
  if (typeof encrypted !== 'string' || !encrypted || !encryptionKey) return null;
  try { return validateAiKeyFormat(provider, decryptSecret(encrypted, encryptionKey)).ok; } catch { return null; }
}

/** Verifie le format de la cle Blacklist stockee sans jamais renvoyer son contenu. */
export function assessStoredBlacklistKeyFormat(encrypted: unknown, encryptionKey?: string): boolean | null {
  if (typeof encrypted !== 'string' || !encrypted || !encryptionKey) return null;
  try { return validateBlacklistKeyFormat(decryptSecret(encrypted, encryptionKey)).ok; } catch { return null; }
}

function formatMessage(configured: boolean, formatValid: boolean | null): string {
  if (!configured) return 'aucun format a verifier';
  if (formatValid === true) return 'format valide';
  if (formatValid === false) return 'format invalide : rotation requise';
  return 'format non verifiable';
}

function buildHygiene(configured: boolean, updatedAt: unknown, formatValid: boolean | null, now: Date): ApiKeyHygiene {
  return { ...assessApiKeyAge(updatedAt, now, configured), formatValid, formatMessage: formatMessage(configured, formatValid) };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

async function writeApiKeyAudit(prisma: ApiKeyPrismaLike, actor: string, action: string, target: string, details: Record<string, unknown>): Promise<void> {
  try {
    if (prisma.auditLog) await prisma.auditLog.create({ data: { actorId: actor, action, target, details } });
  } catch { /* l audit ne bloque jamais l action */ }
}

/* ---------------------------------- Tests API ---------------------------------- */

export interface ApiTestRecord { at: string; ok: boolean; summary: string }
export interface ApiTestLog { ai: ApiTestRecord | null; blacklist: ApiTestRecord | null }

export function emptyApiTestLog(): ApiTestLog {
  return { ai: null, blacklist: null };
}

function parseApiTestRecord(raw: unknown): ApiTestRecord | null {
  const r = asRecord(raw);
  if (!r) return null;
  const at = typeof r.at === 'string' ? r.at.slice(0, 40) : '';
  if (!at) return null;
  const summary = typeof r.summary === 'string' ? r.summary.replace(/[\r\n\t]+/g, ' ').trim().slice(0, API_TEST_SUMMARY_MAX) : '';
  return { at, ok: r.ok === true, summary };
}

export function parseApiTestLog(raw: unknown): ApiTestLog {
  const r = asRecord(raw);
  return { ai: parseApiTestRecord(r?.ai), blacklist: parseApiTestRecord(r?.blacklist) };
}

export function apiTestsModuleId(botId: string): string {
  return botId + API_TEST_MODULE_SUFFIX;
}

export async function loadApiTestLog(prisma: ApiKeyPrismaLike, botId: string, guildId: string): Promise<ApiTestLog> {
  try {
    const row = await prisma.moduleSettings.findUnique({ where: { guildId_moduleId: { guildId, moduleId: apiTestsModuleId(botId) } } });
    return parseApiTestLog(asRecord(row)?.settings);
  } catch {
    return emptyApiTestLog();
  }
}

/** Enregistre la date et le resultat borne du dernier test (Tester IA / Tester Blacklist). */
export async function recordApiTest(prisma: ApiKeyPrismaLike, botId: string, guildId: string, target: ApiKeyTarget, outcome: { ok: boolean; summary: unknown }, actor = 'bot'): Promise<ApiTestRecord> {
  const current = await loadApiTestLog(prisma, botId, guildId);
  const summary = redactSecrets(String(outcome.summary ?? '').replace(/[\r\n\t]+/g, ' ').trim()).slice(0, API_TEST_SUMMARY_MAX);
  const record: ApiTestRecord = { at: new Date().toISOString(), ok: outcome.ok === true, summary };
  const next: ApiTestLog = { ai: target === 'ai' ? record : current.ai, blacklist: target === 'blacklist' ? record : current.blacklist };
  const settings: Record<string, unknown> = { ai: next.ai, blacklist: next.blacklist };
  await prisma.moduleSettings.upsert({
    where: { guildId_moduleId: { guildId, moduleId: apiTestsModuleId(botId) } },
    update: { settings },
    create: { guildId, moduleId: apiTestsModuleId(botId), enabled: true, settings },
  });
  await writeApiKeyAudit(prisma, actor, 'admin.api_key.test', botId + ':' + guildId + ':' + target, { target, ok: record.ok, testedAt: record.at });
  return record;
}

/* --------------------------- Coffre cle Blacklist --------------------------- */

export interface StoredBlacklistKey { apiKeyEncrypted: string; apiKeyMasked: string; updatedAt: string }

export function parseStoredBlacklistKey(raw: unknown): StoredBlacklistKey | null {
  const r = asRecord(raw);
  if (!r) return null;
  const apiKeyEncrypted = typeof r.apiKeyEncrypted === 'string' ? r.apiKeyEncrypted : '';
  if (!apiKeyEncrypted) return null;
  return {
    apiKeyEncrypted,
    apiKeyMasked: typeof r.apiKeyMasked === 'string' && r.apiKeyMasked ? r.apiKeyMasked : '****',
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : '',
  };
}

export async function loadBlacklistVaultRecord(prisma: ApiKeyPrismaLike): Promise<StoredBlacklistKey | null> {
  try {
    const row = await prisma.moduleSettings.findUnique({ where: { guildId_moduleId: { guildId: BLACKLIST_CREDENTIALS_GUILD_ID, moduleId: BLACKLIST_CREDENTIALS_MODULE_ID } } });
    return parseStoredBlacklistKey(asRecord(row)?.settings);
  } catch {
    return null;
  }
}

/** Dechiffre la cle Blacklist du coffre pour l appliquer au garde-fou en memoire. */
export async function loadStoredBlacklistApiKey(prisma: ApiKeyPrismaLike, encryptionKey?: string): Promise<{ apiKey: string; keyMasked: string } | null> {
  try {
    if (!encryptionKey) return null;
    const record = await loadBlacklistVaultRecord(prisma);
    if (!record) return null;
    const apiKey = decryptSecret(record.apiKeyEncrypted, encryptionKey);
    if (!apiKey) return null;
    return { apiKey, keyMasked: record.apiKeyMasked };
  } catch {
    return null;
  }
}

/* ------------------------------- Etat du coffre ------------------------------- */

export interface ApiKeyVaultState {
  ok: true;
  botId: string;
  guildId: string;
  ai: { configured: boolean; keyMasked: string | null; provider: string; active: boolean; updatedAt: string | null; hygiene: ApiKeyHygiene };
  blacklist: { configured: boolean; keyMasked: string | null; updatedAt: string | null; hygiene: ApiKeyHygiene };
  policy: { warnAfterDays: number; expireAfterDays: number };
  lastTests: ApiTestLog;
}

export async function describeApiKeyVault(prisma: ApiKeyPrismaLike, scope: { botId: string; guildId: string }, options: { encryptionKey?: string; now?: Date } = {}): Promise<ApiKeyVaultState> {
  const now = options.now ?? new Date();
  const [aiCfg, blRecord, lastTests] = await Promise.all([
    loadStoredAiConfig(prisma, scope.botId, scope.guildId).catch(() => null),
    loadBlacklistVaultRecord(prisma),
    loadApiTestLog(prisma, scope.botId, scope.guildId).catch(() => emptyApiTestLog()),
  ]);
  const configuredAi = Boolean(aiCfg && aiCfg.apiKeyEncrypted);
  const aiFormat = configuredAi ? assessStoredAiKeyFormat(aiCfg?.provider, aiCfg?.apiKeyEncrypted, options.encryptionKey) : null;
  const blFormat = blRecord ? assessStoredBlacklistKeyFormat(blRecord.apiKeyEncrypted, options.encryptionKey) : null;
  return {
    ok: true,
    botId: scope.botId,
    guildId: scope.guildId,
    ai: {
      configured: configuredAi,
      keyMasked: configuredAi ? (aiCfg && aiCfg.apiKeyMasked ? aiCfg.apiKeyMasked : null) : null,
      provider: aiCfg ? aiCfg.provider : 'groq',
      active: aiCfg ? isAiActive(aiCfg) : false,
      updatedAt: configuredAi && aiCfg ? (aiCfg.updatedAt || null) : null,
      hygiene: buildHygiene(configuredAi, aiCfg?.updatedAt, aiFormat, now),
    },
    blacklist: {
      configured: Boolean(blRecord),
      keyMasked: blRecord ? blRecord.apiKeyMasked : null,
      updatedAt: blRecord ? blRecord.updatedAt : null,
      hygiene: buildHygiene(Boolean(blRecord), blRecord?.updatedAt, blFormat, now),
    },
    policy: { warnAfterDays: API_KEY_AGE_WARN_DAYS, expireAfterDays: API_KEY_AGE_EXPIRE_DAYS },
    lastTests,
  };
}

/* ------------------------------ Rotation / revoke ------------------------------ */

export type ApiKeyVaultResult =
  | { ok: true; target: ApiKeyTarget; action: 'rotated' | 'revoked'; keyMasked: string | null; configured: boolean; hadKey?: boolean }
  | { ok: false; status: number; code: string; error: string };

export async function rotateApiKey(prisma: ApiKeyPrismaLike, input: { botId: string; guildId: string; target: ApiKeyTarget; apiKey: unknown; encryptionKey?: string; blacklistGuard?: BlacklistGuardLike | null; actor?: string }): Promise<ApiKeyVaultResult> {
  const actor = input.actor ?? 'admin-panel';
  if (input.target === 'ai') {
    const stored = await loadStoredAiConfig(prisma, input.botId, input.guildId);
    const check = validateAiKeyFormat(stored.provider, input.apiKey);
    if (!check.ok) return { ok: false, status: 400, code: check.code, error: check.error };
    const encKey = input.encryptionKey;
    if (!encKey) return { ok: false, status: 500, code: 'server_misconfigured', error: 'cle de chiffrement absente' };
    let encrypted: string;
    try { encrypted = encryptSecret(check.key, encKey); } catch { return { ok: false, status: 500, code: 'server_misconfigured', error: 'chiffrement impossible' }; }
    const masked = maskApiKeyStrict(check.key);
    const next: StoredAiConfig = { ...stored, apiKeyEncrypted: encrypted, apiKeyMasked: masked, updatedAt: new Date().toISOString() };
    await saveStoredAiConfig(prisma, input.botId, input.guildId, next);
    await writeApiKeyAudit(prisma, actor, 'admin.api_key.rotate', input.botId + ':' + input.guildId + ':ai', { target: 'ai', provider: stored.provider, keyMasked: masked, configured: true, rotatedAt: next.updatedAt });
    return { ok: true, target: 'ai', action: 'rotated', keyMasked: masked, configured: true };
  }
  const check = validateBlacklistKeyFormat(input.apiKey);
  if (!check.ok) return { ok: false, status: 400, code: check.code, error: check.error };
  const encKey = input.encryptionKey;
  if (!encKey) return { ok: false, status: 500, code: 'server_misconfigured', error: 'cle de chiffrement absente' };
  let encrypted: string;
  try { encrypted = encryptSecret(check.key, encKey); } catch { return { ok: false, status: 500, code: 'server_misconfigured', error: 'chiffrement impossible' }; }
  const masked = maskApiKeyStrict(check.key);
  const updatedAt = new Date().toISOString();
  const settings: Record<string, unknown> = { apiKeyEncrypted: encrypted, apiKeyMasked: masked, updatedAt };
  await prisma.moduleSettings.upsert({
    where: { guildId_moduleId: { guildId: BLACKLIST_CREDENTIALS_GUILD_ID, moduleId: BLACKLIST_CREDENTIALS_MODULE_ID } },
    update: { settings },
    create: { guildId: BLACKLIST_CREDENTIALS_GUILD_ID, moduleId: BLACKLIST_CREDENTIALS_MODULE_ID, enabled: true, settings },
  });
  try { input.blacklistGuard?.useApiKeyOverride?.(check.key); } catch { /* le garde-fou relira la base au prochain demarrage */ }
  await writeApiKeyAudit(prisma, actor, 'admin.api_key.rotate', 'blacklist:api', { target: 'blacklist', keyMasked: masked, configured: true, rotatedAt: updatedAt, scope: 'vault' });
  return { ok: true, target: 'blacklist', action: 'rotated', keyMasked: masked, configured: true };
}

export async function revokeApiKey(prisma: ApiKeyPrismaLike, input: { botId: string; guildId: string; target: ApiKeyTarget; blacklistGuard?: BlacklistGuardLike | null; actor?: string }): Promise<ApiKeyVaultResult> {
  const actor = input.actor ?? 'admin-panel';
  if (input.target === 'ai') {
    const stored = await loadStoredAiConfig(prisma, input.botId, input.guildId);
    const hadKey = Boolean(stored.apiKeyEncrypted);
    if (hadKey) {
      const next: StoredAiConfig = { ...stored, apiKeyEncrypted: null, apiKeyMasked: null, updatedAt: new Date().toISOString() };
      await saveStoredAiConfig(prisma, input.botId, input.guildId, next);
    }
    await writeApiKeyAudit(prisma, actor, 'admin.api_key.revoke', input.botId + ':' + input.guildId + ':ai', { target: 'ai', hadKey, keyMasked: null, configured: false, revokedAt: new Date().toISOString() });
    return { ok: true, target: 'ai', action: 'revoked', keyMasked: null, configured: false, hadKey };
  }
  const prior = await loadBlacklistVaultRecord(prisma);
  const hadKey = Boolean(prior);
  const settings: Record<string, unknown> = { apiKeyEncrypted: null, apiKeyMasked: null, updatedAt: new Date().toISOString() };
  await prisma.moduleSettings.upsert({
    where: { guildId_moduleId: { guildId: BLACKLIST_CREDENTIALS_GUILD_ID, moduleId: BLACKLIST_CREDENTIALS_MODULE_ID } },
    update: { settings },
    create: { guildId: BLACKLIST_CREDENTIALS_GUILD_ID, moduleId: BLACKLIST_CREDENTIALS_MODULE_ID, enabled: true, settings },
  });
  try { input.blacklistGuard?.useApiKeyOverride?.(null); } catch { /* repli silencieux */ }
  await writeApiKeyAudit(prisma, actor, 'admin.api_key.revoke', 'blacklist:api', { target: 'blacklist', hadKey, keyMasked: null, configured: false, revokedAt: new Date().toISOString(), scope: 'vault' });
  return { ok: true, target: 'blacklist', action: 'revoked', keyMasked: null, configured: false, hadKey };
}

/* ---------------------------------- HTTP admin ---------------------------------- */

export interface ApiKeyAdminDeps {
  method: string;
  path: string;
  query?: URLSearchParams;
  body?: Record<string, unknown>;
  session?: boolean;
  csrf?: boolean;
  prisma: ApiKeyPrismaLike;
  encryptionKey?: string;
  blacklistGuard?: BlacklistGuardLike | null;
  actor?: string;
}

export interface ApiKeyAdminResponse { status: number; body: Record<string, unknown> }

function readScope(raw: Record<string, unknown>): { botId: string; guildId: string } | null {
  const botId = typeof raw.botId === 'string' ? raw.botId.trim() : '';
  const guildId = typeof raw.guildId === 'string' ? raw.guildId.trim() : '';
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(botId) || !/^\d{15,25}$/.test(guildId)) return null;
  return { botId, guildId };
}

function readTarget(raw: unknown): ApiKeyTarget | null {
  return raw === 'ai' || raw === 'blacklist' ? raw : null;
}

export async function handleApiKeyAdminRequest(deps: ApiKeyAdminDeps): Promise<ApiKeyAdminResponse | null> {
  if (!deps.path.startsWith(API_KEY_ADMIN_PATH)) return null;
  const method = (deps.method || 'GET').toUpperCase();
  if (deps.session !== true) return { status: 403, body: { error: 'session administrateur requise', code: 'session_required' } };
  if (method === 'POST' && deps.csrf !== true) return { status: 403, body: { error: 'jeton CSRF invalide ou absent', code: 'csrf_required' } };
  const body: Record<string, unknown> = deps.body && typeof deps.body === 'object' ? deps.body : {};
  try {
    if (method === 'GET' && deps.path === API_KEY_ADMIN_PATH) {
      const query = deps.query ?? new URLSearchParams();
      const scope = readScope({ botId: query.get('botId') ?? '', guildId: query.get('guildId') ?? '' });
      if (!scope) return { status: 400, body: { error: 'botId et guildId valides requis', code: 'invalid_input' } };
      return { status: 200, body: await describeApiKeyVault(deps.prisma, scope, { encryptionKey: deps.encryptionKey }) as unknown as Record<string, unknown> };
    }
    if (method === 'POST' && deps.path === API_KEY_ADMIN_PATH + '/validate') {
      const scope = readScope(body);
      if (!scope) return { status: 400, body: { error: 'botId et guildId valides requis', code: 'invalid_input' } };
      const target = readTarget(body.target);
      if (!target) return { status: 400, body: { error: 'cible invalide : ai ou blacklist attendu', code: 'invalid_target' } };
      const check = target === 'ai'
        ? validateAiKeyFormat((await loadStoredAiConfig(deps.prisma, scope.botId, scope.guildId)).provider, body.apiKey)
        : validateBlacklistKeyFormat(body.apiKey);
      return { status: 200, body: { ok: true, target, valid: check.ok, code: check.ok ? null : check.code, error: check.ok ? null : check.error } };
    }
    if (method === 'POST' && (deps.path === API_KEY_ADMIN_PATH + '/rotate' || deps.path === API_KEY_ADMIN_PATH + '/revoke')) {
      const scope = readScope(body);
      if (!scope) return { status: 400, body: { error: 'botId et guildId valides requis', code: 'invalid_input' } };
      const target = readTarget(body.target);
      if (!target) return { status: 400, body: { error: 'cible invalide : ai ou blacklist attendu', code: 'invalid_target' } };
      if (body.confirm !== true) return { status: 400, body: { error: 'confirmation explicite requise', code: 'confirmation_required' } };
      const rotate = deps.path.endsWith('/rotate');
      const result = rotate
        ? await rotateApiKey(deps.prisma, { ...scope, target, apiKey: body.apiKey, encryptionKey: deps.encryptionKey, blacklistGuard: deps.blacklistGuard, actor: deps.actor })
        : await revokeApiKey(deps.prisma, { ...scope, target, blacklistGuard: deps.blacklistGuard, actor: deps.actor });
      if (!result.ok) return { status: result.status, body: { error: result.error, code: result.code } };
      const payload: Record<string, unknown> = { ok: true, target: result.target, action: result.action, keyMasked: result.keyMasked, configured: result.configured };
      if (result.hadKey !== undefined) payload.hadKey = result.hadKey;
      payload.state = (await describeApiKeyVault(deps.prisma, scope, { encryptionKey: deps.encryptionKey })) as unknown as Record<string, unknown>;
      return { status: 200, body: payload };
    }
    return { status: 404, body: { error: 'route cles API inconnue', code: 'not_found' } };
  } catch {
    return { status: 500, body: { error: 'erreur interne des cles API', code: 'internal_error' } };
  }
}
