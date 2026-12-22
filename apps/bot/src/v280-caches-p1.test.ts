import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  BoundedCache,
  cacheHealthReport,
  normalizeCacheLimit,
  normalizeCacheTtl,
  resetCacheRegistryForTests,
} from './cache-policy';
import { AlertThrottle } from './module-alerts';
import { PartnerNoticeGuard } from './partners-notices';
import { MemoryPartnerChannelSettingsStore, defaultPartnerChannelSettings } from './partners-channels';
import { CHANGELOG, VERSION } from './changelog';

const ROOT = process.cwd();
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

beforeEach(() => resetCacheRegistryForTests());
afterEach(() => resetCacheRegistryForTests());

describe('V2-80 - caches memoire P1 bornes et metriques eviction', () => {
  it('borne la taille max et evince la cle la plus ancienne', () => {
    let clock = 1000;
    const cache = new BoundedCache<string>({ name: 'test.size', ttlMs: 10_000, maxEntries: 2, now: () => clock, register: false });
    cache.set('a', 'A');
    clock += 1;
    cache.set('b', 'B');
    clock += 1;
    expect(cache.get('a')).toBe('A');
    clock += 1;
    cache.set('c', 'C');
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe('A');
    expect(cache.get('c')).toBe('C');
    const stats = cache.stats();
    expect(stats.entries).toBe(2);
    expect(stats.maxEntries).toBe(2);
    expect(stats.sizeEvictions).toBe(1);
    expect(stats.evictions).toBe(1);
    expect(stats.utilization).toBe(1);
  });

  it('expire les entrees selon le TTL et compte les evictions expirees', () => {
    let clock = 5000;
    const cache = new BoundedCache<string>({ name: 'test.ttl', ttlMs: 100, maxEntries: 10, now: () => clock, register: false });
    cache.set('k', 'v');
    clock += 99;
    expect(cache.get('k')).toBe('v');
    clock += 1;
    expect(cache.get('k')).toBeUndefined();
    const stats = cache.stats();
    expect(stats.entries).toBe(0);
    expect(stats.expiredEvictions).toBe(1);
    expect(stats.evictions).toBe(1);
    expect(stats.misses).toBe(1);
  });

  it('normalise et borne les options TTL et taille', () => {
    expect(normalizeCacheTtl(0)).toBe(1);
    expect(normalizeCacheTtl(-5)).toBe(1);
    expect(normalizeCacheTtl(Number.POSITIVE_INFINITY, 777)).toBe(777);
    expect(normalizeCacheTtl(999_999_999_999)).toBe(24 * 60 * 60_000);
    expect(normalizeCacheLimit(0)).toBe(1);
    expect(normalizeCacheLimit(999_999_999)).toBe(100_000);
    const cache = new BoundedCache<string>({ name: 'test.clamp', ttlMs: 0, maxEntries: 0, register: false });
    expect(cache.ttlMs).toBe(1);
    expect(cache.maxEntries).toBe(1);
  });

  it('expose un rapport agrege sans cle ni valeur ni secret', () => {
    let clock = 1000;
    const cache = new BoundedCache<{ token: string }>({ name: 'test.report', ttlMs: 10_000, maxEntries: 2, now: () => clock, register: true });
    cache.set('secret-key-abc', { token: 'secret-value-xyz' });
    clock += 1;
    expect(cache.get('missing', clock)).toBeUndefined();
    cache.set('b', { token: 'other' }, clock);
    cache.set('c', { token: 'third' }, clock);
    const report = cacheHealthReport(clock);
    expect(report.ok).toBe(true);
    expect(report.caches).toBe(1);
    expect(report.totals.entries).toBe(2);
    expect(report.totals.evictions).toBe(1);
    expect(report.totals.sizeEvictions).toBe(1);
    const item = report.items.find((entry) => entry.name === 'test.report');
    expect(item).toBeTruthy();
    expect(item?.entries).toBe(2);
    const raw = JSON.stringify(report);
    expect(raw).not.toContain('secret-key-abc');
    expect(raw).not.toContain('secret-value-xyz');
  });

  it('conserve le comportement de AlertThrottle avec un cache borne', () => {
    const throttle = new AlertThrottle(60_000, { name: 'test.alert', maxEntries: 2, register: false });
    expect(throttle.allow('a', 1000)).toBe(true);
    expect(throttle.allow('a', 30_000)).toBe(false);
    expect(throttle.allow('b', 30_000)).toBe(true);
    expect(throttle.allow('c', 30_000)).toBe(true);
    expect(throttle.allow('a', 61_001)).toBe(true);
    throttle.reset();
    expect(throttle.allow('a', 61_002)).toBe(true);
  });

  it('conserve la deduplication et l expiration de PartnerNoticeGuard', () => {
    let clock = 1000;
    const guard = new PartnerNoticeGuard({ windowMs: 5000, now: () => clock, name: 'test.notice', maxEntries: 2, register: false });
    expect(guard.shouldSend('g1:u1', 'Erreur 429')).toBe(true);
    clock += 10;
    expect(guard.shouldSend('g1:u1', 'Erreur 503')).toBe(false);
    clock += 4990;
    expect(guard.shouldSend('g1:u1', 'Erreur 500')).toBe(true);
    guard.clear();
    expect(guard.shouldSend('g1:u1', 'Erreur 500')).toBe(true);
  });

  it('borne le store memoire des canaux partenariats', async () => {
    const store = new MemoryPartnerChannelSettingsStore({}, { name: 'test.channels', maxEntries: 2, register: false });
    await store.save('11111', { ...defaultPartnerChannelSettings(), salon_annonces: '22222' });
    await store.save('33333', { ...defaultPartnerChannelSettings(), salon_annonces: '44444' });
    await store.save('55555', { ...defaultPartnerChannelSettings(), salon_annonces: '66666' });
    expect(store.peek('11111')).toEqual(defaultPartnerChannelSettings());
    expect(store.peek('55555').salon_annonces).toBe('66666');
  });

  it('branche les caches P1 et expose cacheHealth dans /health', () => {
    const bots = read('apps/bot/src/bots.ts');
    for (const name of [
      'bots.prefix',
      'bots.prefixPreviews',
      'bots.automod',
      'bots.modules',
      'bots.owner',
      'bots.logRoutes',
      'bots.automodRules',
      'bots.tickets',
      'bots.levels',
      'bots.journal',
      'bots.antiraid',
    ]) {
      expect(bots).toContain("name: '" + name + "'");
    }
    for (const old of [
      'const prefixCache = new Map',
      'const prefixPreviews = new Map',
      'const automodCache = new Map',
      'const moduleCache = new Map',
      'const ownerCache = new Map',
      'const logRoutesCache = new Map',
      'const ruleCache = new Map',
      'const ticketCache = new Map',
      'const levelsCache = new Map',
      'const journalCache = new Map',
      'const antiraidCache = new Map',
    ]) {
      expect(bots).not.toContain(old);
    }
    expect(read('apps/bot/src/settings.ts')).toContain('new BoundedCache<Entry>');
    expect(read('apps/bot/src/extension-registry.ts')).toContain('new BoundedCache<GuildExtensionState>');
    expect(read('apps/bot/src/extension-registry.ts')).toContain('new BoundedCache<number>');
    expect(read('apps/bot/src/partners-command.ts')).toContain("name: 'partners.profiles'");
    expect(read('apps/bot/src/partners-notices.ts')).toContain("name: options.name ?? 'partners.notices'");
    expect(read('apps/bot/src/partners-channels.ts')).toContain("name: options.name ?? 'partners.channels.memory'");
    expect(read('apps/bot/src/module-alerts.ts')).toContain("name: options.name ?? 'alerts.throttle'");
    expect(read('apps/bot/src/http.ts')).toContain('cacheHealth?: unknown;');
    expect(read('apps/bot/src/index.ts')).toContain('cacheHealth: cacheHealthReport()');
  });

  it('publie 0.3.16 dans l historique, documente la livraison et garde 25 migrations', () => {
    expect(VERSION).toBe(CHANGELOG[0]?.version);
    expect(CHANGELOG.some((entry) => entry.version === '0.3.16')).toBe(true);
    expect(read('apps/bot/src/changelog.ts')).toContain("version: '0.3.16'");
    const note = read('docs/v2-80-caches-p1.md');
    expect(note).toContain('V2-80');
    expect(note).toContain('435 / 223 / 23');
    expect(note).toContain('aucune migration');
    const migrations = readdirSync(join(ROOT, 'packages/database/prisma/migrations'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && readFileSync(join(ROOT, 'packages/database/prisma/migrations', entry.name, 'migration.sql'), 'utf8').length > 0).length;
    expect(migrations).toBe(25);
    expect(read('docs/sharding.md')).toContain('BoundedCache');
  });
});
