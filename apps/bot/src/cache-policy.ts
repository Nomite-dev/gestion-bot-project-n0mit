export interface BoundedCacheOptions {
  name: string;
  ttlMs: number;
  maxEntries: number;
  now?: () => number;
  /** false pour les instances de test ou ephemeres non exposees dans /health. */
  register?: boolean;
}

export interface CacheStats {
  name: string;
  entries: number;
  maxEntries: number;
  ttlMs: number;
  hits: number;
  misses: number;
  evictions: number;
  expiredEvictions: number;
  sizeEvictions: number;
  utilization: number;
}

export interface CacheHealthReport {
  ok: boolean;
  caches: number;
  totals: {
    entries: number;
    maxEntries: number;
    hits: number;
    misses: number;
    evictions: number;
    expiredEvictions: number;
    sizeEvictions: number;
  };
  items: CacheStats[];
}

interface CacheEntry<V> {
  value: V;
  expiresAt: number;
}

const DEFAULT_TTL_MS = 60_000;
const DEFAULT_MAX_ENTRIES = 1000;
const MAX_TTL_MS = 24 * 60 * 60_000;
const MAX_ENTRIES_CAP = 100_000;
const MAX_REGISTERED_CACHES = 100;
const MAX_REPORTED_CACHES = 50;

const registry = new Map<string, BoundedCache<unknown>>();

export function normalizeCacheTtl(value: number, fallback = DEFAULT_TTL_MS): number {
  const n = Number.isFinite(value) ? Math.floor(value) : fallback;
  return Math.max(1, Math.min(MAX_TTL_MS, n));
}

export function normalizeCacheLimit(value: number, fallback = DEFAULT_MAX_ENTRIES): number {
  const n = Number.isFinite(value) ? Math.floor(value) : fallback;
  return Math.max(1, Math.min(MAX_ENTRIES_CAP, n));
}

/**
 * Cache memoire borne : TTL, taille maximale, eviction de la cle la plus ancienne
 * (LRU) et compteurs d'evictions. Le rapport ne contient ni cle ni valeur.
 */
export class BoundedCache<V> {
  readonly name: string;
  readonly ttlMs: number;
  readonly maxEntries: number;
  private readonly store = new Map<string, CacheEntry<V>>();
  private readonly now: () => number;
  private hits = 0;
  private misses = 0;
  private expiredEvictions = 0;
  private sizeEvictions = 0;

  constructor(options: BoundedCacheOptions) {
    this.name = String(options.name ?? 'cache').trim().slice(0, 80) || 'cache';
    this.ttlMs = normalizeCacheTtl(options.ttlMs, DEFAULT_TTL_MS);
    this.maxEntries = normalizeCacheLimit(options.maxEntries, DEFAULT_MAX_ENTRIES);
    this.now = options.now ?? (() => Date.now());
    if (options.register !== false) registerBoundedCache(this.name, this as unknown as BoundedCache<unknown>);
  }

  get size(): number {
    return this.store.size;
  }

  private pruneExpired(now: number): number {
    let removed = 0;
    for (const [key, entry] of this.store) {
      if (entry.expiresAt <= now) {
        this.store.delete(key);
        this.expiredEvictions += 1;
        removed += 1;
      }
    }
    return removed;
  }

  get(key: string, now: number = this.now()): V | undefined {
    const entry = this.store.get(key);
    if (!entry) {
      this.misses += 1;
      return undefined;
    }
    if (entry.expiresAt <= now) {
      this.store.delete(key);
      this.expiredEvictions += 1;
      this.misses += 1;
      return undefined;
    }
    this.hits += 1;
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key: string, value: V, now: number = this.now()): void {
    if (!this.store.has(key) && this.store.size >= this.maxEntries) {
      this.pruneExpired(now);
      while (this.store.size >= this.maxEntries) {
        const oldest = this.store.keys().next();
        if (oldest.done) break;
        this.store.delete(oldest.value);
        this.sizeEvictions += 1;
      }
    }
    this.store.delete(key);
    this.store.set(key, { value, expiresAt: now + this.ttlMs });
  }

  delete(key: string): boolean {
    return this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  keys(now: number = this.now()): IterableIterator<string> {
    this.pruneExpired(now);
    return this.store.keys();
  }

  stats(now: number = this.now()): CacheStats {
    this.pruneExpired(now);
    const entries = this.store.size;
    const evictions = this.expiredEvictions + this.sizeEvictions;
    return {
      name: this.name,
      entries,
      maxEntries: this.maxEntries,
      ttlMs: this.ttlMs,
      hits: this.hits,
      misses: this.misses,
      evictions,
      expiredEvictions: this.expiredEvictions,
      sizeEvictions: this.sizeEvictions,
      utilization: this.maxEntries > 0 ? entries / this.maxEntries : 0,
    };
  }
}

export function registerBoundedCache(name: string, cache: BoundedCache<unknown>): void {
  const clean = String(name ?? '').trim().slice(0, 80);
  if (!clean) return;
  if (registry.size >= MAX_REGISTERED_CACHES && !registry.has(clean)) return;
  registry.set(clean, cache);
}

export function resetCacheRegistryForTests(): void {
  registry.clear();
}

export function cacheHealthReport(now: number = Date.now()): CacheHealthReport {
  const all = [...registry.values()]
    .map((cache) => cache.stats(now))
    .sort((a, b) => a.name.localeCompare(b.name));
  const totals = all.reduce(
    (acc, item) => {
      acc.entries += item.entries;
      acc.maxEntries += item.maxEntries;
      acc.hits += item.hits;
      acc.misses += item.misses;
      acc.evictions += item.evictions;
      acc.expiredEvictions += item.expiredEvictions;
      acc.sizeEvictions += item.sizeEvictions;
      return acc;
    },
    { entries: 0, maxEntries: 0, hits: 0, misses: 0, evictions: 0, expiredEvictions: 0, sizeEvictions: 0 },
  );
  const items = all.slice(0, MAX_REPORTED_CACHES);
  return {
    ok: all.every((item) => item.entries <= item.maxEntries && item.ttlMs > 0),
    caches: all.length,
    totals,
    items,
  };
}
