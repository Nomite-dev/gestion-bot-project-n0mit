import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { publishAppEmojiEntries } from './app-emoji-registry';

/** Manifeste et synchroniseur des emojis d'application (charte unifiee V2-103). */
export const APP_EMOJI_MANIFEST_SCHEMA = 1;
export const APP_EMOJI_MAX_ENTRIES = 25;
export const APP_EMOJI_MAX_IMAGE_BYTES = 256 * 1024;
export const APP_EMOJI_SYNC_TIMEOUT_MS = 6000;
const APP_EMOJI_NAME_RE = /^[a-z0-9_]{2,32}$/;
const APP_EMOJI_DOMAIN_RE = /^[a-z0-9_-]{2,32}$/;
const DEFAULT_MANIFEST_PATH = fileURLToPath(new URL('../assets/app-emojis/manifest.json', import.meta.url));

export interface AppEmojiManifestIcon {
  key: string;
  domain: string;
  name: string;
  fallback: string;
  file: string;
  source: string;
  sourceUrl?: string;
  license: string;
}

export interface AppEmojiManifest {
  schemaVersion: number;
  updatedAt: string;
  library: { name: string; url: string; license: string; licenseFile: string; note?: string };
  image?: { format?: string; width?: number; height?: number; maxBytes?: number; background?: string; foreground?: string };
  icons: AppEmojiManifestIcon[];
}

export interface AppEmojiResolverEntry {
  key: string;
  domain: string;
  name: string;
  emoji: string;
  unicode: string;
  source: 'custom' | 'unicode';
}

export type AppEmojiSyncStatus = 'disabled' | 'invalid-manifest' | 'unavailable' | 'fallback' | 'partial' | 'synced';

export interface AppEmojiSyncResult {
  status: AppEmojiSyncStatus;
  ok: boolean;
  enabled: boolean;
  total: number;
  existing: number;
  created: number;
  failed: number;
  skipped: number;
  fallback: boolean;
  entries: AppEmojiResolverEntry[];
}

export interface AppEmojiLogger {
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
}

export interface AppEmojiApplicationLike {
  emojis?: {
    fetch?: () => Promise<unknown>;
    create?: (options: { name: string; attachment: string }) => Promise<unknown>;
  } | null;
}

export interface AppEmojiSyncOptions {
  application?: AppEmojiApplicationLike | null;
  logger?: AppEmojiLogger;
  scope?: string;
  manifest?: unknown;
  manifestPath?: string;
  assetDir?: string;
  enabled?: boolean;
  envValue?: string;
  timeoutMs?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function requiredText(value: unknown, label: string, max = 500): string {
  if (typeof value !== 'string') throw new Error(label + ' manquant');
  const out = value.trim();
  if (!out || out.length > max) throw new Error(label + ' invalide');
  return out;
}

/** Valide le manifeste sans charger d'image ni exposer de donnee sensible. */
export function parseAppEmojiManifest(raw: unknown): AppEmojiManifest {
  if (!isRecord(raw)) throw new Error('manifeste emojis invalide');
  if (raw.schemaVersion !== APP_EMOJI_MANIFEST_SCHEMA) throw new Error('schema manifeste emojis non supporte');
  const library = raw.library;
  if (!isRecord(library)) throw new Error('bibliotheque manifeste emojis manquante');
  const lib = {
    name: requiredText(library.name, 'bibliotheque nom', 80),
    url: requiredText(library.url, 'bibliotheque url', 300),
    license: requiredText(library.license, 'bibliotheque licence', 80),
    licenseFile: requiredText(library.licenseFile, 'bibliotheque fichier licence', 120),
    ...(typeof library.note === 'string' && library.note.trim() ? { note: library.note.trim().slice(0, 500) } : {}),
  };
  if (!Array.isArray(raw.icons)) throw new Error('liste emojis manquante');
  if (raw.icons.length < 1 || raw.icons.length > APP_EMOJI_MAX_ENTRIES) {
    throw new Error('nombre emojis hors limite');
  }
  const keys = new Set<string>();
  const domains = new Set<string>();
  const names = new Set<string>();
  const icons: AppEmojiManifestIcon[] = raw.icons.map((item, index) => {
    if (!isRecord(item)) throw new Error('emoji manifeste invalide #' + index);
    const key = requiredText(item.key, 'emoji key', 32);
    const domain = requiredText(item.domain, 'emoji domain', 32);
    const name = requiredText(item.name, 'emoji name', 32);
    const fallback = requiredText(item.fallback, 'emoji fallback', 16);
    const file = requiredText(item.file, 'emoji file', 80);
    const source = requiredText(item.source, 'emoji source', 120);
    const license = requiredText(item.license, 'emoji licence', 80);
    const sourceUrl = typeof item.sourceUrl === 'string' && item.sourceUrl.trim() ? item.sourceUrl.trim().slice(0, 300) : undefined;
    if (!APP_EMOJI_NAME_RE.test(name)) throw new Error('emoji name invalide: ' + name);
    if (!APP_EMOJI_DOMAIN_RE.test(domain)) throw new Error('emoji domain invalide: ' + domain);
    if (basename(file) !== file || !file.endsWith('.png')) throw new Error('emoji file invalide: ' + file);
    if (keys.has(key) || domains.has(domain) || names.has(name)) throw new Error('emoji manifeste duplique: ' + key);
    keys.add(key); domains.add(domain); names.add(name);
    return { key, domain, name, fallback, file, source, ...(sourceUrl ? { sourceUrl } : {}), license };
  });
  const image = isRecord(raw.image)
    ? {
        ...(typeof raw.image.format === 'string' ? { format: raw.image.format.slice(0, 12) } : {}),
        ...(typeof raw.image.width === 'number' ? { width: raw.image.width } : {}),
        ...(typeof raw.image.height === 'number' ? { height: raw.image.height } : {}),
        ...(typeof raw.image.maxBytes === 'number' ? { maxBytes: raw.image.maxBytes } : {}),
        ...(typeof raw.image.background === 'string' ? { background: raw.image.background.slice(0, 32) } : {}),
        ...(typeof raw.image.foreground === 'string' ? { foreground: raw.image.foreground.slice(0, 32) } : {}),
      }
    : undefined;
  return { schemaVersion: APP_EMOJI_MANIFEST_SCHEMA, updatedAt: String(raw.updatedAt ?? '').slice(0, 40), library: lib, ...(image ? { image } : {}), icons };
}

export function appEmojiManifestPath(): string {
  return DEFAULT_MANIFEST_PATH;
}

/** Charge et valide le manifeste JSON local. */
export function loadAppEmojiManifest(path = DEFAULT_MANIFEST_PATH): AppEmojiManifest {
  return parseAppEmojiManifest(JSON.parse(readFileSync(path, 'utf8')));
}

/** Desactivation explicite possible par APP_EMOJIS_SYNC=0/false/off ; synchronisation bornee active par defaut. */
export function appEmojiSyncEnabled(value: string | undefined = process.env.APP_EMOJIS_SYNC): boolean {
  const normalized = String(value ?? '').trim().toLowerCase();
  return !['0', 'false', 'off', 'non', 'no', 'disabled'].includes(normalized);
}

/** Resout un emoji d'application par cle, nom ou domaine, avec repli Unicode si absent. */
export class AppEmojiResolver {
  private readonly entries: AppEmojiResolverEntry[];

  constructor(manifest: AppEmojiManifest, synced: ReadonlyMap<string, string> = new Map()) {
    this.entries = manifest.icons.map((icon) => {
      const id = synced.get(icon.name);
      return {
        key: icon.key,
        domain: icon.domain,
        name: icon.name,
        emoji: id ? '<:' + icon.name + ':' + id + '>' : icon.fallback,
        unicode: icon.fallback,
        source: id ? 'custom' : 'unicode',
      };
    });
  }

  private find(key: string): AppEmojiResolverEntry | undefined {
    return this.entries.find((entry) => entry.key === key || entry.name === key || entry.domain === key);
  }

  resolve(key: string): string {
    return this.find(key)?.emoji ?? '❔';
  }

  resolveDomain(domain: string): string {
    return this.entries.find((entry) => entry.domain === domain)?.emoji ?? '❔';
  }

  custom(key: string): string | null {
    const entry = this.find(key);
    return entry?.source === 'custom' ? entry.emoji : null;
  }

  snapshot(): AppEmojiResolverEntry[] {
    return this.entries.map((entry) => ({ ...entry }));
  }
}

function extractApplicationEmojis(fetched: unknown): Map<string, string> {
  let values: unknown[] = [];
  if (fetched instanceof Map) values = [...fetched.values()];
  else if (Array.isArray(fetched)) values = fetched;
  else if (isRecord(fetched) && typeof fetched.values === 'function') {
    const iterable = (fetched.values as () => Iterable<unknown>)();
    values = Array.from(iterable);
  } else if (isRecord(fetched)) values = Object.values(fetched);
  const out = new Map<string, string>();
  for (const item of values) {
    if (!isRecord(item)) continue;
    if (typeof item.name === 'string' && typeof item.id === 'string' && item.name && item.id) out.set(item.name, item.id);
  }
  return out;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((_, reject) => {
    timer = setTimeout(() => reject(new Error('delai depasse: ' + label)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function isRateLimitError(error: unknown): boolean {
  if (!isRecord(error)) return /rate.?limit|429/i.test(String(error ?? ''));
  const status = typeof error.status === 'number' ? error.status : undefined;
  const code = typeof error.code === 'number' ? error.code : undefined;
  return status === 429 || code === 429 || /rate.?limit|429/i.test(String(error.message ?? ''));
}

/** Retire tout secret plausible des messages d'erreur journalises. */
export function sanitizeAppEmojiError(error: unknown): string {
  const raw = error instanceof Error
    ? error.message
    : typeof error === 'string'
      ? error
      : isRecord(error) && typeof error.message === 'string'
        ? error.message
        : 'erreur inconnue';
  return raw
    .replace(/\b(?:mfa\.[\w-]{20,}|[\w-]{20,}\.[\w-]{6,}\.[\w-]{20,})\b/g, '[redacted]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]')
    .replace(/(?:sk_live_|gsk_|gh[pousr]_|vhp_)[A-Za-z0-9_-]+/g, '[redacted]')
    .replace(/NT-[0-9A-F]{4}(?:-[0-9A-F]{4}){3}/gi, '[redacted]')
    .replace(/postgres:\/\/[^\s"']+/gi, 'postgres://[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240) || 'erreur inconnue';
}

function unicodeResult(manifest: AppEmojiManifest, status: AppEmojiSyncStatus, enabled: boolean, ok: boolean): AppEmojiSyncResult {
  return {
    status,
    ok,
    enabled,
    total: manifest.icons.length,
    existing: 0,
    created: 0,
    failed: 0,
    skipped: 0,
    fallback: true,
    entries: new AppEmojiResolver(manifest).snapshot(),
  };
}

/** Synchronisation idempotente, bornee et non bloquante pour le boot : une lecture, creations des seuls manquants, repli Unicode. */
async function runAppEmojiSync(options: AppEmojiSyncOptions = {}): Promise<AppEmojiSyncResult> {
  const scope = options.scope ?? 'app';
  const enabled = options.enabled ?? appEmojiSyncEnabled(options.envValue);
  let manifest: AppEmojiManifest;
  try {
    manifest = options.manifest !== undefined ? parseAppEmojiManifest(options.manifest) : loadAppEmojiManifest(options.manifestPath);
  } catch (error) {
    options.logger?.warn('Manifeste des emojis application invalide', { scope, error: sanitizeAppEmojiError(error) });
    return { status: 'invalid-manifest', ok: false, enabled, total: 0, existing: 0, created: 0, failed: 0, skipped: 0, fallback: true, entries: [] };
  }
  if (!enabled) return unicodeResult(manifest, 'disabled', false, true);
  const emojis = options.application?.emojis;
  if (!emojis || typeof emojis.fetch !== 'function' || typeof emojis.create !== 'function') {
    options.logger?.warn('Emojis application indisponibles, repli Unicode', { scope, status: 'unavailable', total: manifest.icons.length });
    return unicodeResult(manifest, 'unavailable', true, false);
  }
  const timeoutMs = Math.max(100, Math.min(30000, options.timeoutMs ?? APP_EMOJI_SYNC_TIMEOUT_MS));
  let synced: Map<string, string>;
  try {
    const fetched = await withTimeout(Promise.resolve(emojis.fetch()), timeoutMs, 'liste des emojis');
    synced = extractApplicationEmojis(fetched);
  } catch (error) {
    options.logger?.warn('Emojis application indisponibles, repli Unicode', {
      scope, status: 'fallback', total: manifest.icons.length, error: sanitizeAppEmojiError(error),
    });
    return unicodeResult(manifest, 'fallback', true, false);
  }
  const assetDir = options.assetDir ?? dirname(options.manifestPath ?? DEFAULT_MANIFEST_PATH);
  let existing = 0;
  let created = 0;
  let failed = 0;
  let skipped = 0;
  let rateLimited = false;
  for (const icon of manifest.icons) {
    if (synced.has(icon.name)) { existing += 1; continue; }
    if (rateLimited) { skipped += 1; continue; }
    try {
      const image = readFileSync(join(assetDir, icon.file));
      if (image.length < 1 || image.length > APP_EMOJI_MAX_IMAGE_BYTES) throw new Error('image emoji hors limite');
      const attachment = 'data:image/png;base64,' + image.toString('base64');
      const result = await withTimeout(Promise.resolve(emojis.create({ name: icon.name, attachment })), timeoutMs, 'creation ' + icon.name);
      const id = isRecord(result) && typeof result.id === 'string' ? result.id : null;
      if (!id) throw new Error('identifiant emoji absent');
      synced.set(icon.name, id);
      created += 1;
    } catch (error) {
      failed += 1;
      if (isRateLimitError(error)) {
        rateLimited = true;
        options.logger?.warn('Emojis application limites par Discord, repli Unicode', {
          scope, restants: manifest.icons.length - existing - created - failed - skipped, error: sanitizeAppEmojiError(error),
        });
      }
    }
  }
  const entries = new AppEmojiResolver(manifest, synced).snapshot();
  const fallback = entries.some((entry) => entry.source === 'unicode');
  const status: AppEmojiSyncStatus = fallback ? (created > 0 || existing > 0 ? 'partial' : 'fallback') : 'synced';
  const result: AppEmojiSyncResult = {
    status, ok: !fallback, enabled: true, total: manifest.icons.length,
    existing, created, failed, skipped, fallback, entries,
  };
  if (fallback) {
    options.logger?.warn('Emojis application partiellement disponibles, repli Unicode', {
      scope, status, crees: created, existants: existing, indisponibles: failed, ignores: skipped, total: manifest.icons.length,
    });
  } else {
    options.logger?.info('Emojis application synchronises', {
      scope, crees: created, existants: existing, total: manifest.icons.length,
    });
  }
  return result;
}

/**
 * V2-104 : la synchronisation publie ses entrees resolues pour les vues Discord
 * (help, panneaux extensions/API, retours d'action). Le stockage est borne et
 * ne peut jamais faire echouer la synchronisation ni le boot.
 */
export async function syncApplicationEmojis(options: AppEmojiSyncOptions = {}): Promise<AppEmojiSyncResult> {
  const result = await runAppEmojiSync(options);
  try {
    publishAppEmojiEntries(result.entries);
  } catch {
    /* l affichage ne doit jamais casser la synchronisation */
  }
  return result;
}
