import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@nomite/database', () => ({
  prisma: new Proxy({}, { get: () => ({ findMany: vi.fn(async () => []), findUnique: vi.fn(async () => null), findFirst: vi.fn(async () => null), create: vi.fn(async () => ({})), upsert: vi.fn(async () => ({})), update: vi.fn(async () => ({})), delete: vi.fn(async () => true), deleteMany: vi.fn(async () => ({ count: 0 })), count: vi.fn(async () => 0) }) }),
  sanctionEvents: { on: () => {} },
}));

import { encryptSecret } from '@nomite/core';
import {
  API_KEY_ADMIN_PATH,
  API_KEY_AGE_EXPIRE_DAYS,
  API_KEY_AGE_MAX_DAYS,
  API_KEY_AGE_WARN_DAYS,
  BLACKLIST_CREDENTIALS_GUILD_ID,
  BLACKLIST_CREDENTIALS_MODULE_ID,
  assessApiKeyAge,
  assessStoredAiKeyFormat,
  assessStoredBlacklistKeyFormat,
  describeApiKeyVault,
  handleApiKeyAdminRequest,
  type ApiKeyPrismaLike,
} from '../src/api-key-admin';
import { CHANGELOG, VERSION } from '../src/changelog';
import { REGISTRY, SLASH_JSON } from '../src/commands';
import { planSlashSync } from '../src/slash-sync';

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');
const GUILD = '123456789012345678';
const BOT = 'bot-1';
const ENC = 'test-encryption-key-0123456789abcdef';
const AI_KEY = 'gsk_live_V2100_0123456789abcdefghijklmnop';
const AI_KEY_BAD = 'sk-mauvaise-cle-0123456789abcdef';
const BL_KEY = 'blk_vault_key_0123456789abcdef';
const scope = { botId: BOT, guildId: GUILD };
const NOW = new Date('2026-12-23T08:00:00.000Z');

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

describe('V2-100 hygiene des cles API et ephemeral', () => {
  it('borne l age et l expiration sans secret', () => {
    const recent = assessApiKeyAge(new Date(NOW.getTime() - 10 * 86400000).toISOString(), NOW);
    expect(recent.status).toBe('ok');
    expect(recent.ageDays).toBe(10);
    expect(recent.expiresInDays).toBe(170);
    expect(recent.warnAfterDays).toBe(API_KEY_AGE_WARN_DAYS);
    const warn = assessApiKeyAge(new Date(NOW.getTime() - 100 * 86400000).toISOString(), NOW);
    expect(warn.status).toBe('warn');
    expect(warn.ageDays).toBe(100);
    expect(warn.message).toContain('rotation recommandee');
    const expired = assessApiKeyAge(new Date(NOW.getTime() - 200 * 86400000).toISOString(), NOW);
    expect(expired.status).toBe('expired');
    expect(expired.ageDays).toBe(200);
    expect(expired.expiresInDays).toBeLessThan(0);
    expect(expired.message).toContain('rotation requise');
    expect(assessApiKeyAge('pas-une-date', NOW).status).toBe('unknown');
    expect(assessApiKeyAge(undefined, NOW, false).status).toBe('missing');
    const veryOld = assessApiKeyAge('1970-01-01T00:00:00.000Z', NOW);
    expect(veryOld.ageDays).toBe(API_KEY_AGE_MAX_DAYS);
    expect(veryOld.expiresAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(API_KEY_AGE_EXPIRE_DAYS).toBeGreaterThan(API_KEY_AGE_WARN_DAYS);
  });

  it('detecte les formats stockes invalides sans renvoyer la cle', () => {
    expect(assessStoredAiKeyFormat('groq', encryptSecret(AI_KEY, ENC), ENC)).toBe(true);
    expect(assessStoredAiKeyFormat('groq', encryptSecret('sk-proj_0123456789abcdefghijklmnop', ENC), ENC)).toBe(false);
    expect(assessStoredBlacklistKeyFormat(encryptSecret(BL_KEY, ENC), ENC)).toBe(true);
    expect(assessStoredBlacklistKeyFormat(encryptSecret('blk_court', ENC), ENC)).toBe(false);
    expect(assessStoredAiKeyFormat('groq', 'x', undefined)).toBeNull();
  });

  it('expose anciennete, expiration et format valide dans /api/admin/api-keys', async () => {
    const { prisma, settings } = memoryPrisma();
    const old = new Date(NOW.getTime() - 100 * 86400000).toISOString();
    settings.set(GUILD + '|' + BOT + ':ai-assistant', { settings: { enabled: true, provider: 'groq', model: 'llama-3.1-8b-instant', apiKeyEncrypted: encryptSecret(AI_KEY, ENC), apiKeyMasked: '****mnop', updatedAt: old } });
    const get = await handleApiKeyAdminRequest({ method: 'GET', path: API_KEY_ADMIN_PATH, query: new URLSearchParams({ botId: BOT, guildId: GUILD }), session: true, prisma, encryptionKey: ENC });
    expect(get?.status).toBe(200);
    const body = get?.body as any;
    expect(body.policy.warnAfterDays).toBe(90);
    expect(body.policy.expireAfterDays).toBe(180);
    expect(body.ai.configured).toBe(true);
    expect(body.ai.hygiene.status).toBe('warn');
    expect(body.ai.hygiene.ageDays).toBeGreaterThanOrEqual(99);
    expect(body.ai.hygiene.ageDays).toBeLessThanOrEqual(101);
    expect(body.ai.hygiene.formatValid).toBe(true);
    expect(body.ai.hygiene.formatMessage).toBe('format valide');
    expect(body.blacklist.hygiene.status).toBe('missing');
    const raw = JSON.stringify(get?.body);
    expect(raw).not.toContain(AI_KEY);
    expect(raw).not.toContain('gsk_live');
  });

  it('alerte sur une cle Blacklist expiree mal formatee sans fuite', async () => {
    const { prisma, settings } = memoryPrisma();
    const old = new Date(NOW.getTime() - 200 * 86400000).toISOString();
    settings.set(BLACKLIST_CREDENTIALS_GUILD_ID + '|' + BLACKLIST_CREDENTIALS_MODULE_ID, { settings: { apiKeyEncrypted: encryptSecret('blk_court', ENC), apiKeyMasked: '****ourt', updatedAt: old } });
    const vault = await describeApiKeyVault(prisma, scope, { encryptionKey: ENC, now: NOW });
    expect(vault.blacklist.configured).toBe(true);
    expect(vault.blacklist.hygiene.status).toBe('expired');
    expect(vault.blacklist.hygiene.formatValid).toBe(false);
    expect(vault.blacklist.hygiene.formatMessage).toContain('format invalide');
    expect(vault.blacklist.hygiene.message).toContain('rotation requise');
    expect(JSON.stringify(vault)).not.toContain('blk_court');
    expect(JSON.stringify(vault)).not.toContain('sk-');
  });

  it('pre-valide les formats avant rotation sans ecriture ni audit', async () => {
    const { prisma, settings, audits } = memoryPrisma();
    const call = (apiKey: string, target: 'ai' | 'blacklist', session = true, csrf = true) => handleApiKeyAdminRequest({ method: 'POST', path: API_KEY_ADMIN_PATH + '/validate', body: { botId: BOT, guildId: GUILD, target, apiKey }, session, csrf, prisma, encryptionKey: ENC });
    const badAi = await call(AI_KEY_BAD, 'ai');
    expect(badAi?.status).toBe(200);
    expect(badAi?.body.valid).toBe(false);
    expect(badAi?.body.code).toBe('invalid_key_format');
    expect(JSON.stringify(badAi?.body)).not.toContain(AI_KEY_BAD);
    expect((await call(AI_KEY, 'ai'))?.body.valid).toBe(true);
    expect((await call('blk_court', 'blacklist'))?.body.valid).toBe(false);
    expect((await call(BL_KEY, 'blacklist'))?.body.valid).toBe(true);
    expect((await call(AI_KEY, 'ai', false, true))?.body.code).toBe('session_required');
    expect((await call(AI_KEY, 'ai', true, false))?.body.code).toBe('csrf_required');
    expect(settings.size).toBe(0);
    expect(audits.length).toBe(0);
  });

  it('expose une hygiene OK apres rotation et ne renvoie jamais le secret', async () => {
    const { prisma, settings } = memoryPrisma();
    settings.set(GUILD + '|' + BOT + ':ai-assistant', { settings: { enabled: true, provider: 'groq', model: 'llama-3.1-8b-instant', apiKeyEncrypted: null, apiKeyMasked: null } });
    const res = await handleApiKeyAdminRequest({ method: 'POST', path: API_KEY_ADMIN_PATH + '/rotate', body: { botId: BOT, guildId: GUILD, target: 'ai', apiKey: AI_KEY, confirm: true }, session: true, csrf: true, prisma, encryptionKey: ENC });
    expect(res?.status).toBe(200);
    const state = res?.body.state as any;
    expect(state.ai.hygiene.status).toBe('ok');
    expect(state.ai.hygiene.formatValid).toBe(true);
    expect(JSON.stringify(res?.body)).not.toContain(AI_KEY);
  });

  it('expose l hygiene et la pre-validation dans l onglet et migre les flags ephemeral', () => {
    const panel = read('apps/bot/src/api-key-panel.ts');
    expect(panel).toContain('/api/admin/api-keys/validate');
    expect(panel).toContain('akHyg');
    expect(panel).toContain('format invalide');
    expect(panel).toContain('expire dans');
    const bots = read('apps/bot/src/bots.ts');
    expect(bots).toContain('MessageFlags');
    expect(bots).toMatch(/flags:\s*MessageFlags\.Ephemeral/);
    expect(bots).not.toMatch(/ephemeral\s*:/i);
  });

  it('conserve les gardes catalogue, migrations et version', () => {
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
  });
});
