import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@nomite/database', () => ({
  prisma: new Proxy({}, { get: () => ({ findMany: vi.fn(async () => []), findUnique: vi.fn(async () => null), findFirst: vi.fn(async () => null), create: vi.fn(async () => ({})), upsert: vi.fn(async () => ({})), update: vi.fn(async () => ({})), delete: vi.fn(async () => true), deleteMany: vi.fn(async () => ({ count: 0 })), count: vi.fn(async () => 0) }) }),
  sanctionEvents: { on: () => {} },
}));

import { ExtensionRuntime, ExtensionRegistry, type ExtensionScope } from '../src/extension-registry';
import { MemoryExtensionStateStore } from '../src/extension-state-store';
import { applyExtensionAdminAction, handleExtensionAdminRequest, listExtensionLifecycle, type ExtensionAdminPrismaLike } from '../src/extension-lifecycle';
import { buildExtensionsPanel, canManageExtensions } from '../src/extensions-panel';
import { botApiStatusText, collectBotApiStatus } from '../src/bot-api-status';
import { CHANGELOG, VERSION } from '../src/changelog';
import { REGISTRY, SLASH_JSON } from '../src/commands';
import { planSlashSync } from '../src/slash-sync';

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');
const NOW = Date.UTC(2026, 11, 22, 22, 0, 0);
const scope: ExtensionScope = { botId: 'bot-1', guildId: '123456789012345678' };

function memoryPrisma() {
  const settings = new Map<string, any>();
  const rows = new Map<string, any>();
  const audits: any[] = [];
  const prisma: ExtensionAdminPrismaLike & any = {
    moduleSettings: {
      findUnique: async (args: any) => settings.get(args.where.guildId_moduleId.guildId + '|' + args.where.guildId_moduleId.moduleId) ?? null,
      upsert: async (args: any) => {
        const w = args.where.guildId_moduleId;
        const key = w.guildId + '|' + w.moduleId;
        settings.set(key, { settings: args.update?.settings ?? args.create?.settings ?? {} });
        return { ok: true };
      },
    },
    guildExtensionState: {
      findMany: async (args: any) => [...rows.values()].filter((r) => r.botId === args.where.botId && r.guildId === args.where.guildId),
      deleteMany: async (args: any) => { rows.delete(args.where.botId + ':' + args.where.guildId + ':' + args.where.extensionId); return { count: 1 }; },
    },
    auditLog: { create: async (args: any) => { audits.push(args.data); return {}; } },
  };
  return { prisma, settings, rows, audits };
}

function runtime() {
  return new ExtensionRuntime({ registry: new ExtensionRegistry(), stateStore: new MemoryExtensionStateStore(), now: () => NOW, logger: { warn: () => {} } });
}

describe('V2-98 cycle de vie des extensions', () => {
  it('liste les extensions et protege le socle', async () => {
    const rt = runtime();
    const { prisma } = memoryPrisma();
    const entries = await listExtensionLifecycle(rt, prisma, scope);
    expect(entries.find((e) => e.id === 'partenariats')?.protected).toBe(true);
    expect(entries.find((e) => e.id === 'faq-auto')?.protected).toBe(true);
    expect(entries.find((e) => e.id === 'blacklist-n0mit-api')?.protected).toBe(true);
    expect(entries.find((e) => e.id === 'veille-statuts')?.installed).toBe(false);
  });

  it('installe, desactive, reactive puis retire une extension disponible', async () => {
    const rt = runtime();
    const { prisma, audits } = memoryPrisma();
    const installed = await applyExtensionAdminAction(rt, prisma, scope, 'free', { action: 'install', id: 'veille-statuts' });
    expect(installed.ok).toBe(true);
    expect((await listExtensionLifecycle(rt, prisma, scope)).find((e) => e.id === 'veille-statuts')?.active).toBe(true);

    const off = await applyExtensionAdminAction(rt, prisma, scope, 'free', { action: 'toggle', id: 'veille-statuts', enabled: false });
    expect(off.ok).toBe(true);
    expect((await listExtensionLifecycle(rt, prisma, scope)).find((e) => e.id === 'veille-statuts')?.active).toBe(false);

    const on = await applyExtensionAdminAction(rt, prisma, scope, 'free', { action: 'toggle', id: 'veille-statuts', enabled: true });
    expect(on.ok).toBe(true);
    const removed = await applyExtensionAdminAction(rt, prisma, scope, 'free', { action: 'remove', id: 'veille-statuts' });
    expect(removed.ok).toBe(true);
    expect((await listExtensionLifecycle(rt, prisma, scope)).find((e) => e.id === 'veille-statuts')?.installed).toBe(false);
    expect(audits.map((a) => a.action)).toEqual(expect.arrayContaining(['extension.lifecycle.install', 'extension.lifecycle.disable', 'extension.lifecycle.enable', 'extension.lifecycle.remove']));
  });

  it('refuse la suppression et le statut indisponible sur une extension socle', async () => {
    const rt = runtime();
    const { prisma } = memoryPrisma();
    const remove = await applyExtensionAdminAction(rt, prisma, scope, 'free', { action: 'remove', id: 'blacklist-n0mit-api' });
    expect(remove.ok).toBe(false);
    expect(remove.code).toBe('protected');
    const unavailable = await applyExtensionAdminAction(rt, prisma, scope, 'free', { action: 'unavailable', id: 'faq-auto', unavailable: true });
    expect(unavailable.ok).toBe(false);
    expect(unavailable.code).toBe('protected');
  });

  it('marque indisponible puis remet disponible une extension non socle', async () => {
    const rt = runtime();
    const { prisma } = memoryPrisma();
    await applyExtensionAdminAction(rt, prisma, scope, 'free', { action: 'install', id: 'veille-statuts' });
    const marked = await applyExtensionAdminAction(rt, prisma, scope, 'free', { action: 'unavailable', id: 'veille-statuts', unavailable: true });
    expect(marked.ok).toBe(true);
    const hidden = (await listExtensionLifecycle(rt, prisma, scope)).find((e) => e.id === 'veille-statuts');
    expect(hidden?.unavailable).toBe(true);
    expect(hidden?.active).toBe(false);
    const restored = await applyExtensionAdminAction(rt, prisma, scope, 'free', { action: 'unavailable', id: 'veille-statuts', unavailable: false });
    expect(restored.ok).toBe(true);
    expect((await listExtensionLifecycle(rt, prisma, scope)).find((e) => e.id === 'veille-statuts')?.unavailable).toBe(false);
  });

  it('rejette sans session puis sans CSRF et expose une route admin bornee', async () => {
    const rt = runtime();
    const { prisma } = memoryPrisma();
    const base = { method: 'POST', path: '/api/admin/extensions/action', body: { botId: 'bot-1', guildId: scope.guildId, action: 'toggle', id: 'faq-auto', enabled: false }, session: true, csrf: true, runtime: rt, prisma };
    expect((await handleExtensionAdminRequest({ ...base, session: false }))?.status).toBe(403);
    expect((await handleExtensionAdminRequest({ ...base, csrf: false }))?.status).toBe(403);
    const list = await handleExtensionAdminRequest({ method: 'GET', path: '/api/admin/extensions', query: new URLSearchParams({ botId: 'bot-1', guildId: scope.guildId }), session: true, csrf: false, runtime: rt, prisma });
    expect(list?.status).toBe(200);
    expect((list?.body.entries as any[]).length).toBeGreaterThan(3);
    const blocked = await handleExtensionAdminRequest({ ...base, body: { ...base.body, action: 'remove', id: 'faq-auto' } });
    expect(blocked?.status).toBe(409);
  });

  it('expose les boutons par extension et le panneau API sans permission implicite', async () => {
    const rt = runtime();
    const { prisma } = memoryPrisma();
    await applyExtensionAdminAction(rt, prisma, scope, 'free', { action: 'install', id: 'veille-statuts' });
    const payload = buildExtensionsPanel(rt, { plan: 'free', scope });
    const json = JSON.stringify(payload);
    expect(json).toContain('ext:toggle:veille-statuts');
    expect(json).toContain('ext:api');
    expect(json).toContain('ext:api:test:ai');
    expect(canManageExtensions(null, 'random', 'owner', 'bot')).toBe(false);
  });

  it('masque les secrets dans le statut API bot', async () => {
    const rt = runtime();
    const { prisma, settings } = memoryPrisma();
    settings.set('123456789012345678|bot-1:ai-assistant', { settings: { enabled: true, provider: 'groq', model: 'llama-3.1-8b-instant', apiKeyEncrypted: 'gsk_live_super_secret_value', apiKeyMasked: 'gsk_••••••••1234' } });
    const status = await collectBotApiStatus(rt, prisma, scope);
    const text = botApiStatusText(status);
    expect(text).toContain('IA BYOK');
    expect(text).not.toContain('gsk_live_super_secret_value');
    expect(JSON.stringify(status)).not.toContain('gsk_live_super_secret_value');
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
    expect(read('apps/bot/src/http.ts')).toContain('/api/admin/extensions');
  });
});
