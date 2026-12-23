import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@nomite/database', () => ({
  prisma: new Proxy({}, { get: () => ({ findMany: vi.fn(async () => []), findUnique: vi.fn(async () => null), findFirst: vi.fn(async () => null), create: vi.fn(async () => ({})), upsert: vi.fn(async () => ({})), update: vi.fn(async () => ({})), delete: vi.fn(async () => true), deleteMany: vi.fn(async () => ({ count: 0 })), count: vi.fn(async () => 0) }) }),
  sanctionEvents: { on: () => {} },
}));

import { decryptSecret } from '@nomite/core';
import { ExtensionRuntime, ExtensionRegistry, type ExtensionScope } from '../src/extension-registry';
import { MemoryExtensionStateStore } from '../src/extension-state-store';
import {
  API_KEY_ADMIN_PATH,
  BLACKLIST_CREDENTIALS_GUILD_ID,
  BLACKLIST_CREDENTIALS_MODULE_ID,
  describeApiKeyVault,
  handleApiKeyAdminRequest,
  loadApiTestLog,
  loadStoredBlacklistApiKey,
  maskApiKeyStrict,
  recordApiTest,
  validateAiKeyFormat,
  validateBlacklistKeyFormat,
  type ApiKeyPrismaLike,
} from '../src/api-key-admin';
import { BLACKLIST_API_HEADERS, BlacklistApiGuard, signBlacklistRequest } from '../src/blacklist-antiraid';
import { botApiCheckResult, botApiStatusText, collectBotApiStatus } from '../src/bot-api-status';
import { CHANGELOG, VERSION } from '../src/changelog';
import { REGISTRY, SLASH_JSON } from '../src/commands';
import { planSlashSync } from '../src/slash-sync';

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');
const GUILD = '123456789012345678';
const BOT = 'bot-1';
const ENC = 'test-encryption-key-0123456789abcdef';
const AI_KEY = 'gsk_live_V299_0123456789abcdefghijklmnop';
const AI_KEY_2 = 'gsk_live_V299_zzzzzzzzzzzzzzzzzzzzzzzzzzzz';
const BL_KEY = 'blk_env_key_0123456789abcdef';
const BL_KEY_2 = 'blk_vault_key_0123456789abcdef';
const HMAC = 'hmac_secret_value_0123456789abcdef';
const scope: ExtensionScope = { botId: BOT, guildId: GUILD };

function memoryPrisma() {
  const settings = new Map<string, any>();
  const audits: any[] = [];
  const prisma: ApiKeyPrismaLike & any = {
    moduleSettings: {
      findUnique: async (args: any) => settings.get(args.where.guildId_moduleId.guildId + '|' + args.where.guildId_moduleId.moduleId) ?? null,
      upsert: async (args: any) => {
        const w = args.where.guildId_moduleId;
        const key = w.guildId + '|' + w.moduleId;
        const prev = settings.get(key);
        settings.set(key, { settings: args.update?.settings ?? args.create?.settings ?? {}, enabled: prev?.enabled ?? args.create?.enabled ?? false });
        return { ok: true };
      },
    },
    auditLog: { create: async (args: any) => { audits.push(args.data); return {}; } },
  };
  return { prisma, settings, audits };
}

function runtime() {
  return new ExtensionRuntime({ registry: new ExtensionRegistry(), stateStore: new MemoryExtensionStateStore(), now: () => Date.UTC(2026, 11, 23, 8, 0, 0), logger: { warn: () => {} } });
}

describe('V2-99 coffre de cles API', () => {
  it('valide les formats de cle et masque strictement', () => {
    expect(validateAiKeyFormat('groq', AI_KEY).ok).toBe(true);
    expect(validateAiKeyFormat('openai', 'sk-proj_0123456789abcdefghijklmnop').ok).toBe(true);
    expect(validateAiKeyFormat('groq', 'sk-proj_0123456789abcdefghijklmnop').ok).toBe(false);
    expect(validateAiKeyFormat('groq', 'gsk_court').ok).toBe(false);
    expect(validateAiKeyFormat('groq', 'gsk_live_0123456789 abcdefghij').ok).toBe(false);
    expect(validateAiKeyFormat('compatible', 'jeton-compatible-0123456789abcdef').ok).toBe(true);
    expect(validateBlacklistKeyFormat(BL_KEY_2).ok).toBe(true);
    expect(validateBlacklistKeyFormat('blk_trop_courte').ok).toBe(false);
    expect(validateBlacklistKeyFormat('blk_vault_key_0123456789 abcd').ok).toBe(false);
    const masked = maskApiKeyStrict(AI_KEY);
    expect(masked).toBe('****mnop');
    expect(masked).not.toContain('gsk_');
    expect(maskApiKeyStrict('abc')).toBe('****');
  });

  it('remplace la cle IA : chiffrement, masque, audit et reponse sans secret', async () => {
    const { prisma, settings, audits } = memoryPrisma();
    settings.set(GUILD + '|' + BOT + ':ai-assistant', { settings: { enabled: true, provider: 'groq', model: 'llama-3.1-8b-instant', apiKeyEncrypted: null, apiKeyMasked: null } });
    const res = await handleApiKeyAdminRequest({ method: 'POST', path: API_KEY_ADMIN_PATH + '/rotate', body: { botId: BOT, guildId: GUILD, target: 'ai', apiKey: AI_KEY, confirm: true }, session: true, csrf: true, prisma, encryptionKey: ENC });
    expect(res?.status).toBe(200);
    expect(res?.body.ok).toBe(true);
    expect(res?.body.keyMasked).toBe('****mnop');
    const raw = JSON.stringify(res?.body);
    expect(raw).not.toContain(AI_KEY);
    expect(raw).not.toContain('gsk_live_V299');
    const stored = settings.get(GUILD + '|' + BOT + ':ai-assistant').settings;
    expect(stored.apiKeyEncrypted).not.toBe(AI_KEY);
    expect(stored.apiKeyEncrypted.length).toBeGreaterThan(20);
    expect(decryptSecret(stored.apiKeyEncrypted, ENC)).toBe(AI_KEY);
    expect(stored.apiKeyMasked).toBe('****mnop');
    const audit = audits.find((a) => a.action === 'admin.api_key.rotate');
    expect(audit.target).toBe(BOT + ':' + GUILD + ':ai');
    expect(audit.details.keyMasked).toBe('****mnop');
    expect(JSON.stringify(audits)).not.toContain(AI_KEY);
    const state = res?.body.state as any;
    expect(state.ai.configured).toBe(true);
    expect(state.ai.keyMasked).toBe('****mnop');
    expect(JSON.stringify(state)).not.toContain(AI_KEY);
  });

  it('rejette une cle invalide sans modifier la cle stockee ni auditer une rotation', async () => {
    const { prisma, settings, audits } = memoryPrisma();
    settings.set(GUILD + '|' + BOT + ':ai-assistant', { settings: { enabled: true, provider: 'groq', model: 'llama-3.1-8b-instant', apiKeyEncrypted: null, apiKeyMasked: null } });
    const ok = await handleApiKeyAdminRequest({ method: 'POST', path: API_KEY_ADMIN_PATH + '/rotate', body: { botId: BOT, guildId: GUILD, target: 'ai', apiKey: AI_KEY, confirm: true }, session: true, csrf: true, prisma, encryptionKey: ENC });
    expect(ok?.status).toBe(200);
    const before = JSON.stringify(settings.get(GUILD + '|' + BOT + ':ai-assistant'));
    const auditsBefore = audits.length;
    const bad = await handleApiKeyAdminRequest({ method: 'POST', path: API_KEY_ADMIN_PATH + '/rotate', body: { botId: BOT, guildId: GUILD, target: 'ai', apiKey: 'sk-mauvaise-cle-0123456789abcdef', confirm: true }, session: true, csrf: true, prisma, encryptionKey: ENC });
    expect(bad?.status).toBe(400);
    expect(bad?.body.code).toBe('invalid_key_format');
    expect(JSON.stringify(settings.get(GUILD + '|' + BOT + ':ai-assistant'))).toBe(before);
    expect(audits.length).toBe(auditsBefore);
    expect(JSON.stringify(bad?.body)).not.toContain('sk-mauvaise-cle');
    const badBl = await handleApiKeyAdminRequest({ method: 'POST', path: API_KEY_ADMIN_PATH + '/rotate', body: { botId: BOT, guildId: GUILD, target: 'blacklist', apiKey: 'trop-court', confirm: true }, session: true, csrf: true, prisma, encryptionKey: ENC });
    expect(badBl?.status).toBe(400);
    expect(audits.length).toBe(auditsBefore);
  });

  it('refuse sans session, sans CSRF, sans confirmation ou avec une cible inconnue', async () => {
    const { prisma } = memoryPrisma();
    const body = { botId: BOT, guildId: GUILD, target: 'ai', apiKey: AI_KEY, confirm: true };
    const noSession = await handleApiKeyAdminRequest({ method: 'POST', path: API_KEY_ADMIN_PATH + '/rotate', body, session: false, csrf: true, prisma, encryptionKey: ENC });
    expect(noSession?.status).toBe(403);
    expect(noSession?.body.code).toBe('session_required');
    const noCsrf = await handleApiKeyAdminRequest({ method: 'POST', path: API_KEY_ADMIN_PATH + '/rotate', body, session: true, csrf: false, prisma, encryptionKey: ENC });
    expect(noCsrf?.status).toBe(403);
    expect(noCsrf?.body.code).toBe('csrf_required');
    const noConfirm = await handleApiKeyAdminRequest({ method: 'POST', path: API_KEY_ADMIN_PATH + '/rotate', body: { ...body, confirm: false }, session: true, csrf: true, prisma, encryptionKey: ENC });
    expect(noConfirm?.status).toBe(400);
    expect(noConfirm?.body.code).toBe('confirmation_required');
    const badTarget = await handleApiKeyAdminRequest({ method: 'POST', path: API_KEY_ADMIN_PATH + '/revoke', body: { botId: BOT, guildId: GUILD, target: 'autre', confirm: true }, session: true, csrf: true, prisma, encryptionKey: ENC });
    expect(badTarget?.status).toBe(400);
    expect(badTarget?.body.code).toBe('invalid_target');
    const getNoSession = await handleApiKeyAdminRequest({ method: 'GET', path: API_KEY_ADMIN_PATH, query: new URLSearchParams({ botId: BOT, guildId: GUILD }), session: false, prisma });
    expect(getNoSession?.status).toBe(403);
    const unknown = await handleApiKeyAdminRequest({ method: 'DELETE', path: API_KEY_ADMIN_PATH + '/autre', session: true, csrf: true, prisma });
    expect(unknown?.status).toBe(404);
  });

  it('applique la cle Blacklist du coffre au garde-fou puis la retire a la revocation', async () => {
    const { prisma, audits } = memoryPrisma();
    const guard = new BlacklistApiGuard({ apiKey: BL_KEY, hmacSecret: HMAC });
    const raw = Buffer.from('{}');
    const make = (key: string, nonce: string) => {
      const timestamp = String(Date.now());
      const signature = signBlacklistRequest({ method: 'POST', path: '/api/external/blacklist/reports', timestamp, nonce, body: raw, secret: HMAC });
      return { headers: { [BLACKLIST_API_HEADERS.key]: key, [BLACKLIST_API_HEADERS.timestamp]: timestamp, [BLACKLIST_API_HEADERS.nonce]: nonce, [BLACKLIST_API_HEADERS.signature]: signature }, method: 'POST', path: '/api/external/blacklist/reports', rawBody: raw, ip: '1.2.3.4' };
    };
    expect(guard.authenticate(make(BL_KEY, 'nonce_v299_before_0001')).ok).toBe(true);
    const res = await handleApiKeyAdminRequest({ method: 'POST', path: API_KEY_ADMIN_PATH + '/rotate', body: { botId: BOT, guildId: GUILD, target: 'blacklist', apiKey: BL_KEY_2, confirm: true }, session: true, csrf: true, prisma, encryptionKey: ENC, blacklistGuard: guard });
    expect(res?.status).toBe(200);
    expect(res?.body.keyMasked).toBe('****cdef');
    expect(JSON.stringify(res?.body)).not.toContain(BL_KEY_2);
    const row = await prisma.moduleSettings.findUnique({ where: { guildId_moduleId: { guildId: BLACKLIST_CREDENTIALS_GUILD_ID, moduleId: BLACKLIST_CREDENTIALS_MODULE_ID } } });
    expect(row?.settings.apiKeyMasked).toBe('****cdef');
    expect(JSON.stringify(row)).not.toContain(BL_KEY_2);
    const decrypted = await loadStoredBlacklistApiKey(prisma, ENC);
    expect(decrypted?.apiKey).toBe(BL_KEY_2);
    const oldKey = guard.authenticate(make(BL_KEY, 'nonce_v299_after_0002'));
    expect(oldKey.ok).toBe(false);
    if (!oldKey.ok) expect(oldKey.status).toBe(401);
    expect(guard.authenticate(make(BL_KEY_2, 'nonce_v299_newkey_0003')).ok).toBe(true);
    expect(JSON.stringify(guard.status())).not.toContain(BL_KEY_2);
    const audit = audits.find((a) => a.action === 'admin.api_key.rotate' && a.target === 'blacklist:api');
    expect(audit?.details.keyMasked).toBe('****cdef');
    const revoke = await handleApiKeyAdminRequest({ method: 'POST', path: API_KEY_ADMIN_PATH + '/revoke', body: { botId: BOT, guildId: GUILD, target: 'blacklist', confirm: true }, session: true, csrf: true, prisma, encryptionKey: ENC, blacklistGuard: guard });
    expect(revoke?.status).toBe(200);
    expect((revoke?.body.state as any).blacklist.configured).toBe(false);
    expect(guard.authenticate(make(BL_KEY, 'nonce_v299_back_0004')).ok).toBe(true);
    expect(audits.some((a) => a.action === 'admin.api_key.revoke' && a.target === 'blacklist:api')).toBe(true);
  });

  it('enregistre le dernier test IA, sans secret, et l expose dans la commande api', async () => {
    const { prisma, settings } = memoryPrisma();
    settings.set(GUILD + '|' + BOT + ':ai-assistant', { settings: { enabled: true, provider: 'groq', model: 'llama-3.1-8b-instant', apiKeyEncrypted: null, apiKeyMasked: null } });
    const rt = runtime();
    const rot = await handleApiKeyAdminRequest({ method: 'POST', path: API_KEY_ADMIN_PATH + '/rotate', body: { botId: BOT, guildId: GUILD, target: 'ai', apiKey: AI_KEY_2, confirm: true }, session: true, csrf: true, prisma, encryptionKey: ENC });
    expect(rot?.status).toBe(200);
    const status = await collectBotApiStatus(rt, prisma, scope);
    const check = botApiCheckResult(status, 'ai');
    expect(check.ok).toBe(true);
    expect(check.text).not.toContain(AI_KEY_2);
    const rec = await recordApiTest(prisma, BOT, GUILD, 'ai', { ok: check.ok, summary: check.text });
    expect(rec.ok).toBe(true);
    expect(rec.at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(rec.summary).toContain('configuration complete');
    const log = await loadApiTestLog(prisma, BOT, GUILD);
    expect(log.ai?.ok).toBe(true);
    expect(log.blacklist).toBeNull();
    const after = await collectBotApiStatus(rt, prisma, scope);
    expect(after.lastTests?.ai?.ok).toBe(true);
    const text = botApiStatusText(after);
    expect(text).toContain('Dernier test IA : OK le');
    expect(text).toContain('Dernier test Blacklist : aucun test enregistre');
    expect(text).not.toContain(AI_KEY_2);
    expect(JSON.stringify(after)).not.toContain(AI_KEY_2);
    const vault = await describeApiKeyVault(prisma, scope);
    expect(vault.lastTests.ai?.ok).toBe(true);
    const revoke = await handleApiKeyAdminRequest({ method: 'POST', path: API_KEY_ADMIN_PATH + '/revoke', body: { botId: BOT, guildId: GUILD, target: 'ai', confirm: true }, session: true, csrf: true, prisma, encryptionKey: ENC });
    expect(revoke?.status).toBe(200);
    expect((revoke?.body.state as any).ai.configured).toBe(false);
    const cleared = await collectBotApiStatus(rt, prisma, scope);
    expect(cleared.ai?.configured).toBe(false);
  });

  it('conserve les gardes catalogue, migrations, version et routes admin', () => {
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
    const http = read('apps/bot/src/http.ts');
    expect(http).toContain('/api/admin/api-keys');
    expect(http).toContain('API_KEY_PANEL_JS');
    expect(http).toContain('ensureBlacklistStoredKey');
    const bots = read('apps/bot/src/bots.ts');
    expect(bots).toContain('recordApiTest');
    expect(bots).toContain('botApiCheckResult');
    const panel = read('apps/bot/src/api-key-panel.ts');
    expect(panel).toContain('/api/admin/api-keys/rotate');
    expect(panel).toContain('/api/admin/api-keys/revoke');
  });
});
