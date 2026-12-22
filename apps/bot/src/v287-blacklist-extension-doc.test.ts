import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { BotRunner } from './bots';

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
  return new Proxy({}, { get: () => table });
});

vi.mock('@nomite/database', () => ({ prisma: db, sanctionEvents: { on: () => {} } }));

import {
  BLACKLIST_DOC_PATH,
  BLACKLIST_DOC_PRINT_PATH,
  BLACKLIST_EXTENSION_ID,
  blacklistExtensionOnboardingField,
  blacklistExtensionView,
  renderBlacklistDocHtml,
} from '@nomite/core';
import { ExtensionRegistry, ExtensionRuntime } from './extension-registry';
import { MemoryExtensionStateStore } from './extension-state-store';
import { setupEmbed } from './onboarding';
import { startServer } from './http';
import { resetCacheRegistryForTests } from './cache-policy';
import { CHANGELOG, VERSION } from './changelog';
import { REGISTRY, SLASH_JSON } from './commands';
import { planSlashSync } from './slash-sync';

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');
const SCOPE = { botId: 'bot-v287', guildId: 'guild-v287' };
const ADMIN = 'admin-token-v287-test';
const FAKE_KEY = 'blk_v287_sensitive_key_123456';
const FAKE_HMAC = 'hmac_v287_sensitive_secret_123456';
const servers: Server[] = [];

beforeEach(() => { resetCacheRegistryForTests(); });
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
  vi.restoreAllMocks();
});

async function launch(): Promise<string> {
  const server = startServer({
    port: 0,
    adminToken: ADMIN,
    bots: {} as unknown as BotRunner,
    health: () => ({ ok: true, guilds: 0, pingMs: 0, modules: [] }),
    blacklistApiKey: FAKE_KEY,
    blacklistHmacSecret: FAKE_HMAC,
  });
  servers.push(server);
  await new Promise<void>((resolve, reject) => {
    if (server.listening) { resolve(); return; }
    server.once('listening', () => resolve());
    server.once('error', reject);
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('adresse serveur indisponible');
  return 'http://127.0.0.1:' + addr.port;
}

const rappelPayload = {
  name: 'rappel',
  description: 'Creer, lister ou annuler un rappel personnel borne.',
  options: [{ type: 3, name: 'action', description: 'Action', required: true, choices: [{ name: 'Creer', value: 'creer' }] }],
};
const autresModules = Array.from({ length: 19 }, (_, i) => ({ name: 'module-neutre-' + String(i + 1).padStart(2, '0'), description: 'Commande de module existante' }));
const plan = planSlashSync({ moduleCommands: [rappelPayload, ...autresModules], botCommands: SLASH_JSON });

describe('V2-87 - extension Blacklist n0mit API, onboarding et documentation partageable', () => {
  it('expose l extension activee par defaut, desactivable explicitement et persistante', async () => {
    const registry = new ExtensionRegistry();
    const entry = registry.get(BLACKLIST_EXTENSION_ID);
    expect(entry).toMatchObject({
      id: 'blacklist-n0mit-api',
      name: 'Blacklist n0mit API',
      status: 'installed_default',
      installed: true,
      hasRealHandler: true,
      free: true,
      quotaExempt: true,
      commands: [],
    });
    const store = new MemoryExtensionStateStore();
    const runtime = new ExtensionRuntime({ registry, stateStore: store });
    await runtime.loadGuild(SCOPE.botId, SCOPE.guildId, true);
    const initial = runtime.snapshot(SCOPE).find((item) => item.id === BLACKLIST_EXTENSION_ID);
    expect(initial).toMatchObject({ installed: true, active: true, status: 'installed_default', quotaExempt: true });
    expect(runtime.quota('free', SCOPE)).toMatchObject({ used: 0, limit: 1, remaining: 1 });

    const off = runtime.setEnabled(BLACKLIST_EXTENSION_ID, false, SCOPE);
    expect(off.ok).toBe(true);
    expect(off.entry?.active).toBe(false);
    await runtime.flush();
    expect(runtime.isActive(BLACKLIST_EXTENSION_ID, SCOPE)).toBe(false);
    expect(runtime.isActive('partenariats', SCOPE)).toBe(true);
    expect(runtime.health(BLACKLIST_EXTENSION_ID, SCOPE)).toMatchObject({ status: 'disabled', active: false });

    const restarted = new ExtensionRuntime({ registry: new ExtensionRegistry(), stateStore: store });
    await restarted.loadGuild(SCOPE.botId, SCOPE.guildId, true);
    expect(restarted.isActive(BLACKLIST_EXTENSION_ID, SCOPE)).toBe(false);
    expect(restarted.isActive('partenariats', SCOPE)).toBe(true);
    const on = restarted.setEnabled(BLACKLIST_EXTENSION_ID, true, SCOPE);
    expect(on.ok).toBe(true);
    expect(restarted.isActive(BLACKLIST_EXTENSION_ID, SCOPE)).toBe(true);
    expect(restarted.health(BLACKLIST_EXTENSION_ID, SCOPE)).toMatchObject({ status: 'healthy', active: true });
  });

  it('recommande fortement l extension a l arrivee et garde un repli normal si l API est absente', () => {
    const field = blacklistExtensionOnboardingField('https://bot.example.test/', { apiConfigured: false });
    expect(field.name).toContain('Blacklist n0mit API');
    expect(field.name).toContain('fortement recommande');
    expect(field.value).toContain('activee par defaut');
    expect(field.value).toContain('/extensions');
    expect(field.value).toContain('Desactivation explicite');
    expect(field.value).toContain('https://bot.example.test/blacklist-doc');
    expect(field.value).toContain('repli normal');
    expect(field.inline).toBe(false);

    expect(blacklistExtensionView({ apiConfigured: false })).toMatchObject({
      defaultEnabled: true,
      recommendedOnJoin: true,
      enabled: true,
      mode: 'fallback',
      fallbackNormal: true,
      protectionReady: false,
    });
    expect(blacklistExtensionView({ apiConfigured: true })).toMatchObject({ mode: 'ready', protectionReady: true, fallbackNormal: false });
    expect(blacklistExtensionView({ enabled: false, apiConfigured: true })).toMatchObject({ mode: 'disabled', enabled: false, protectionReady: false, fallbackNormal: false });

    const embed = setupEmbed('Nomite', 'Serveur test', 'https://bot.example.test', { blacklistApiConfigured: false }).toJSON() as { fields?: Array<{ name: string; value: string }> };
    const blacklistField = (embed.fields ?? []).find((item) => item.name.includes('Blacklist n0mit API'));
    expect(blacklistField).toBeTruthy();
    expect(blacklistField?.value).toContain('https://bot.example.test/blacklist-doc');
    expect(blacklistField?.value).toContain('repli normal');
  });

  it('documente completement admins et partenaires avec mise en page impression et sans secret', () => {
    const previousKey = process.env.BLACKLIST_API_KEY;
    const previousHmac = process.env.BLACKLIST_API_HMAC_SECRET;
    process.env.BLACKLIST_API_KEY = FAKE_KEY;
    process.env.BLACKLIST_API_HMAC_SECRET = FAKE_HMAC;
    try {
      const html = renderBlacklistDocHtml();
      for (const term of [
        'Blacklist n0mit API', 'PENDING', 'x-blacklist-key', 'x-blacklist-timestamp', 'x-blacklist-nonce', 'x-blacklist-signature',
        'HMAC-SHA256', 'nonce', 'direct_management_forbidden', '403', '409', '429', '413', '503',
        'image/png', 'image/jpeg', 'image/webp', '5 Mo', '15 Mo', '32 Ko', '5 minutes', '10 minutes', '30 requetes',
        'RGPD', 'enabledByDefault: false', 'APPROVE', 'REJECTED', 'whitelist', 'opt-in', '@media print',
        'Imprimer / Enregistrer en PDF', '/blacklist-doc/print', 'validation', 'aucun ajout direct',
      ]) expect(html, term).toContain(term);
      expect(html).not.toContain(FAKE_KEY);
      expect(html).not.toContain(FAKE_HMAC);
      expect(html).not.toContain(ADMIN);
      expect(html).toContain('rel="noopener"');
      const printHtml = renderBlacklistDocHtml({ print: true });
      expect(printHtml).toContain('window.print()');
      expect(printHtml).toContain('@media print');
      const field = blacklistExtensionOnboardingField('https://bot.example.test', { apiConfigured: true });
      expect(field.value).not.toContain(FAKE_KEY);
      expect(field.value).not.toContain(FAKE_HMAC);
    } finally {
      if (previousKey === undefined) delete process.env.BLACKLIST_API_KEY; else process.env.BLACKLIST_API_KEY = previousKey;
      if (previousHmac === undefined) delete process.env.BLACKLIST_API_HMAC_SECRET; else process.env.BLACKLIST_API_HMAC_SECRET = previousHmac;
    }
  });

  it('sert la documentation publique partageable et les liens depuis le panneau bot', async () => {
    const base = await launch();
    const doc = await fetch(base + BLACKLIST_DOC_PATH);
    expect(doc.status).toBe(200);
    expect(doc.headers.get('content-type')).toContain('text/html');
    expect(doc.headers.get('cache-control')).toContain('public');
    const html = await doc.text();
    expect(html).toContain('Blacklist n0mit API');
    expect(html).toContain('@media print');
    expect(html).toContain('RGPD');
    expect(html).toContain('direct_management_forbidden');
    expect(html).not.toContain(FAKE_KEY);
    expect(html).not.toContain(FAKE_HMAC);
    expect(html).not.toContain(ADMIN);

    const printable = await fetch(base + BLACKLIST_DOC_PRINT_PATH);
    expect(printable.status).toBe(200);
    const printText = await printable.text();
    expect(printText).toContain('window.print()');
    expect(printText).not.toContain(FAKE_KEY);

    const login = await fetch(base + '/login');
    expect(login.status).toBe(200);
    expect(await login.text()).toContain('href="/blacklist-doc"');

    const dashboard = await fetch(base + '/', { headers: { 'x-admin-token': ADMIN } });
    expect(dashboard.status).toBe(200);
    const dash = await dashboard.text();
    expect(dash).toContain('href="/blacklist-doc"');
    expect(dash).not.toContain(FAKE_KEY);
    expect(dash).not.toContain(FAKE_HMAC);
  });

  it('expose la doc dans le panneau web et les routes partageables sans secret', async () => {
    const page = read('apps/web/src/app/page.tsx');
    expect(page).toContain('Blacklist n0mit API');
    expect(page).toContain('href="/blacklist-doc"');
    expect(page).toContain('href="/blacklist-doc/print"');
    const route = await import('../../web/src/app/blacklist-doc/route');
    const response = route.GET(new Request('https://panel.example.test/blacklist-doc'));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/html');
    const body = await response.text();
    expect(body).toContain('Blacklist n0mit API');
    expect(body).toContain('RGPD');
    expect(body).not.toContain(FAKE_KEY);
    const printRoute = await import('../../web/src/app/blacklist-doc/print/route');
    const printResponse = printRoute.GET();
    expect(printResponse.status).toBe(200);
    expect(await printResponse.text()).toContain('window.print()');
  });

  it('publie 0.3.23, documente la livraison et garde slash et migrations inchanges', () => {
    expect(VERSION).toBe(CHANGELOG[0]?.version);
    expect(CHANGELOG.some((entry) => entry.version === '0.3.23')).toBe(true);
    expect(CHANGELOG.some((entry) => entry.version === '0.3.22')).toBe(true);
    const note = read('docs/v2-87-blacklist-extension-doc.md');
    expect(note).toContain('V2-87');
    expect(note).toContain('435 / 223 / 23');
    expect(note).toContain('25 inchangees');
    expect(note).toContain('/blacklist-doc/print');
    expect(REGISTRY.all()).toHaveLength(415);
    expect(SLASH_JSON).toHaveLength(415);
    expect(plan.counts.available).toBe(435);
    expect(plan.counts.unique).toBe(223);
    expect(plan.counts.skipped).toBe(23);
    const migrations = readdirSync(join(ROOT, 'packages/database/prisma/migrations'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && readFileSync(join(ROOT, 'packages/database/prisma/migrations', entry.name, 'migration.sql'), 'utf8').length > 0).length;
    expect(migrations).toBe(25);
  });
});
