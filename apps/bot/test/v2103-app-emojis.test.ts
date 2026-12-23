import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

vi.mock('@nomite/database', () => ({
  prisma: new Proxy({}, { get: () => ({ findMany: vi.fn(async () => []), findUnique: vi.fn(async () => null), findFirst: vi.fn(async () => null), create: vi.fn(async () => ({})), upsert: vi.fn(async () => ({})), update: vi.fn(async () => ({})), delete: vi.fn(async () => true), deleteMany: vi.fn(async () => ({ count: 0 })), count: vi.fn(async () => 0) }) }),
  sanctionEvents: { on: () => {} },
}));

import { AppEmojiResolver, appEmojiSyncEnabled, loadAppEmojiManifest, parseAppEmojiManifest, sanitizeAppEmojiError, syncApplicationEmojis, type AppEmojiManifest } from '../src/app-emojis';
import { EMBED_DOMAINS } from '../src/embed-charter';
import { REGISTRY, SLASH_JSON } from '../src/commands';
import { planSlashSync } from '../src/slash-sync';

const ROOT = process.cwd();
const manifestPath = join(ROOT, 'apps/bot/assets/app-emojis/manifest.json');
const assetsDir = dirname(manifestPath);

function fakeApplication(options: { failFetch?: unknown; failCreateTimes?: number; failCreateError?: unknown } = {}) {
  const store = new Map<string, { id: string; name: string }>();
  let createCalls = 0;
  let fetchCalls = 0;
  let failuresLeft = options.failCreateTimes ?? 0;
  const app = {
    emojis: {
      async fetch() {
        fetchCalls += 1;
        if (options.failFetch) throw options.failFetch;
        return new Map([...store.entries()].map(([name, value]) => [value.id, value]));
      },
      async create(input: { name: string; attachment: string }) {
        createCalls += 1;
        if (!input.attachment.startsWith('data:image/png;base64,')) throw new Error('image non conforme');
        if (failuresLeft > 0) {
          failuresLeft -= 1;
          throw options.failCreateError ?? new Error('creation refusee');
        }
        const id = String(100000000000000000n + BigInt(createCalls));
        const value = { id, name: input.name };
        store.set(input.name, value);
        return value;
      },
    },
  };
  return { app, store, stats: () => ({ createCalls, fetchCalls }) };
}

describe('V2-103 emojis application et audit composants V2', () => {
  it('charge un manifeste coherent aligne sur les domaines de la charte et des PNG 128x128 sous licence ISC', () => {
    const manifest = loadAppEmojiManifest(manifestPath);
    expect(loadAppEmojiManifest().icons).toHaveLength(12);
    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.library.license).toBe('ISC');
    expect(manifest.icons).toHaveLength(12);
    expect(manifest.icons.map((icon) => icon.domain).sort()).toEqual([...EMBED_DOMAINS].sort());
    expect(manifest.icons.every((icon) => icon.source.startsWith('lucide:'))).toBe(true);
    expect(manifest.icons.every((icon) => icon.license === 'ISC')).toBe(true);
    for (const icon of manifest.icons) {
      expect(icon.name).toMatch(/^[a-z0-9_]{2,32}$/);
      expect(icon.fallback.length).toBeGreaterThan(0);
      const file = join(assetsDir, icon.file);
      const png = readFileSync(file);
      expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
      expect(png.readUInt32BE(16)).toBe(128);
      expect(png.readUInt32BE(20)).toBe(128);
      expect(statSync(file).size).toBeLessThanOrEqual(256 * 1024);
    }
    const license = readFileSync(join(assetsDir, manifest.library.licenseFile), 'utf8');
    expect(license).toContain('ISC License');
    expect(license).toContain('MIT');
    expect(license).toContain('Feather');
    expect(JSON.stringify(manifest)).not.toMatch(/sk_live_|gsk_|Bearer\s|postgres:\/\/|NT-[0-9A-F]{4}-/i);
  });

  it('resout les emojis par cle, nom ou domaine et bascule en Unicode sans identifiant', () => {
    const manifest = loadAppEmojiManifest(manifestPath);
    const resolver = new AppEmojiResolver(manifest, new Map([['nomite_moderation', '123456789012345678']]));
    expect(resolver.resolve('moderation')).toBe('<:nomite_moderation:123456789012345678>');
    expect(resolver.resolve('nomite_moderation')).toBe('<:nomite_moderation:123456789012345678>');
    expect(resolver.resolveDomain('moderation')).toBe('<:nomite_moderation:123456789012345678>');
    expect(resolver.custom('moderation')).toBe('<:nomite_moderation:123456789012345678>');
    expect(resolver.resolveDomain('tickets')).toBe('🎫');
    expect(resolver.resolve('nomite_tickets')).toBe('🎫');
    expect(resolver.custom('tickets')).toBeNull();
    expect(resolver.resolve('inconnu')).toBe('❔');
  });

  it('synchronise de facon idempotente et bornee les seuls emojis manquants', async () => {
    const manifest = loadAppEmojiManifest(manifestPath);
    const fake = fakeApplication();
    const logs: string[] = [];
    const logger = { info: (m: string) => logs.push(m), warn: (m: string) => logs.push(m) };
    const first = await syncApplicationEmojis({ application: fake.app, manifestPath, logger, scope: 'test' });
    expect(first.status).toBe('synced');
    expect(first.ok).toBe(true);
    expect(first.fallback).toBe(false);
    expect(first.created).toBe(manifest.icons.length);
    expect(first.existing).toBe(0);
    expect(first.entries.every((entry) => entry.source === 'custom' && entry.emoji.startsWith('<:nomite_'))).toBe(true);
    expect(fake.stats()).toEqual({ createCalls: 12, fetchCalls: 1 });
    const second = await syncApplicationEmojis({ application: fake.app, manifestPath, logger, scope: 'test' });
    expect(second.status).toBe('synced');
    expect(second.created).toBe(0);
    expect(second.existing).toBe(manifest.icons.length);
    expect(second.fallback).toBe(false);
    expect(fake.stats()).toEqual({ createCalls: 12, fetchCalls: 2 });
    expect(logs.filter((line) => line === 'Emojis application synchronises')).toHaveLength(2);
  });

  it('desactive la synchronisation sur opt-out et ne bloque jamais le boot si API absente', async () => {
    const manifest = loadAppEmojiManifest(manifestPath);
    const fake = fakeApplication();
    expect(appEmojiSyncEnabled('off')).toBe(false);
    expect(appEmojiSyncEnabled('0')).toBe(false);
    expect(appEmojiSyncEnabled(undefined)).toBe(true);
    const disabled = await syncApplicationEmojis({ application: fake.app, manifestPath, envValue: 'off' });
    expect(disabled.status).toBe('disabled');
    expect(disabled.ok).toBe(true);
    expect(disabled.fallback).toBe(true);
    expect(disabled.entries.every((entry) => entry.source === 'unicode')).toBe(true);
    expect(disabled.entries.find((entry) => entry.key === 'moderation')?.emoji).toBe('🛡️');
    expect(fake.stats()).toEqual({ createCalls: 0, fetchCalls: 0 });
    const absent = await syncApplicationEmojis({ application: {}, manifestPath });
    expect(absent.status).toBe('unavailable');
    expect(absent.fallback).toBe(true);
    expect(absent.entries).toHaveLength(manifest.icons.length);
    expect(absent.entries.every((entry) => entry.source === 'unicode')).toBe(true);
  });

  it('replie en Unicode sans throw en cas de rate-limit ou erreur de creation et redige les secrets', async () => {
    const manifest = loadAppEmojiManifest(manifestPath);
    const warnings: string[] = [];
    const logger = { info: (m: string) => warnings.push(m), warn: (m: string, meta?: Record<string, unknown>) => warnings.push(m + ' ' + JSON.stringify(meta ?? {})) };
    const rateLimit = Object.assign(new Error('429 rate limit Bearer top.secret.token.abcdef123456'), { status: 429 });
    const failedFetch = fakeApplication({ failFetch: rateLimit });
    const fetchResult = await syncApplicationEmojis({ application: failedFetch.app, manifestPath, logger });
    expect(fetchResult.status).toBe('fallback');
    expect(fetchResult.ok).toBe(false);
    expect(fetchResult.fallback).toBe(true);
    expect(fetchResult.created).toBe(0);
    expect(fetchResult.entries.find((entry) => entry.key === 'tickets')?.emoji).toBe('🎫');
    expect(warnings.join(' ')).not.toContain('top.secret.token.abcdef123456');
    expect(warnings.join(' ')).toContain('[redacted]');
    const failedCreate = fakeApplication({ failCreateTimes: 1, failCreateError: rateLimit });
    const createResult = await syncApplicationEmojis({ application: failedCreate.app, manifestPath });
    expect(createResult.status).toBe('fallback');
    expect(createResult.failed).toBe(1);
    expect(createResult.skipped).toBe(manifest.icons.length - 1);
    expect(createResult.created).toBe(0);
    expect(failedCreate.stats().createCalls).toBe(1);
    expect(createResult.entries.every((entry) => entry.source === 'unicode')).toBe(true);
    const sanitized = sanitizeAppEmojiError(new Error('Bearer abc.def.ghi sk_live_123456789 postgres://u:p@h/db NT-ABCD-EF01-2345-6789'));
    expect(sanitized).not.toContain('abc.def.ghi');
    expect(sanitized).not.toContain('sk_live_123456789');
    expect(sanitized).not.toContain('postgres://u:p@h/db');
    expect(sanitized).not.toContain('NT-ABCD-EF01-2345-6789');
  });

  it('rejette un manifeste invalide sans casser le boot', async () => {
    const manifest = loadAppEmojiManifest(manifestPath);
    expect(() => parseAppEmojiManifest({ ...manifest, schemaVersion: 2 })).toThrow(/schema/);
    expect(() => parseAppEmojiManifest({ ...manifest, icons: [...manifest.icons, manifest.icons[0]] })).toThrow(/duplique/);
    expect(() => parseAppEmojiManifest({ ...manifest, icons: [{ ...manifest.icons[0], file: '../evil.png' }] })).toThrow(/file/);
    const result = await syncApplicationEmojis({ manifest: { schemaVersion: 99 }, manifestPath });
    expect(result.status).toBe('invalid-manifest');
    expect(result.ok).toBe(false);
    expect(result.entries).toEqual([]);
  });

  it('conserve les invariants slash 435 / 223 / 23 et les 25 migrations', () => {
    const rappelPayload = { name: 'rappel', description: 'Creer, lister ou annuler un rappel personnel borne.', options: [{ type: 3, name: 'action', description: 'Action', required: true, choices: [{ name: 'Creer', value: 'creer' }] }] };
    const autresModules = Array.from({ length: 19 }, (_, i) => ({ name: 'module-neutre-' + String(i + 1).padStart(2, '0'), description: 'Commande de module existante' }));
    const plan = planSlashSync({ moduleCommands: [rappelPayload, ...autresModules], botCommands: SLASH_JSON });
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
