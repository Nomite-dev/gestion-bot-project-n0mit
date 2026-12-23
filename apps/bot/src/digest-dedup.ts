import type { EmbedSpec } from './commands';

/** Entree de digest staff (0.6.0-C). */
export interface DigestEntry {
  key: string;
  title: string;
  detail?: string | null;
  at: string;
  severity?: 'info' | 'warning' | 'critical';
}

export interface DigestOptions {
  /** Fenetre de fraicheur, 6 h par defaut. */
  windowMs?: number;
  /** Cles deja envoyees lors des digests precedents. */
  seen?: readonly string[];
  /** Nombre maximal d entrees retenues. */
  maxEntries?: number;
  /** Instant de reference en millisecondes. */
  now?: number;
}

export type DigestSkipReason = 'deja_envoye' | 'doublon' | 'hors_fenetre' | 'limite';

export interface DigestResult {
  kept: DigestEntry[];
  skipped: { key: string; reason: DigestSkipReason }[];
  windowMs: number;
}

export const DIGEST_DEFAULT_WINDOW_MS = 6 * 60 * 60 * 1000;
export const DIGEST_DEFAULT_MAX_ENTRIES = 5;

/** Filtre anti-spam : une cle vue, un doublon, une entree trop ancienne ou un exces ne passent pas. */
export function buildStaffDigest(entries: readonly DigestEntry[], options: DigestOptions = {}): DigestResult {
  const windowMs = options.windowMs ?? DIGEST_DEFAULT_WINDOW_MS;
  const maxEntries = options.maxEntries ?? DIGEST_DEFAULT_MAX_ENTRIES;
  const now = options.now ?? Date.now();
  const seen = new Set(options.seen ?? []);
  const kept: DigestEntry[] = [];
  const skipped: { key: string; reason: DigestSkipReason }[] = [];
  const batch = new Set<string>();

  const ordered = [...entries].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  for (const entry of ordered) {
    if (seen.has(entry.key)) {
      skipped.push({ key: entry.key, reason: 'deja_envoye' });
      continue;
    }
    if (batch.has(entry.key)) {
      skipped.push({ key: entry.key, reason: 'doublon' });
      continue;
    }
    const at = Date.parse(entry.at);
    if (Number.isNaN(at) || now - at > windowMs) {
      skipped.push({ key: entry.key, reason: 'hors_fenetre' });
      continue;
    }
    if (kept.length >= maxEntries) {
      skipped.push({ key: entry.key, reason: 'limite' });
      continue;
    }
    batch.add(entry.key);
    kept.push(entry);
  }
  return { kept, skipped, windowMs };
}

export const DIGEST_V2_MAX = 4000;

function truncate(text: string, max = DIGEST_V2_MAX): string {
  return text.length <= max ? text : text.slice(0, max - 1) + '\u2026';
}

/** Embed de repli et texte Components V2 du digest, bornes a 4 000 caracteres. */
export function buildDigestSpec(result: DigestResult, title = 'Digest staff'): EmbedSpec {
  if (result.kept.length === 0) {
    const vide = 'Aucune nouveaute sur la fenetre de ' + String(Math.round(result.windowMs / 3600000)) + ' h.';
    return { title, domain: 'digest', description: vide, fields: [], footer: 'Digest deduplique', v2Text: truncate('**' + title + '**\n' + vide) };
  }
  const fields = result.kept.map((entry) => ({
    name: entry.title.slice(0, 200),
    value: (entry.detail ?? entry.at).slice(0, 300),
  }));
  const lines = result.kept.map(
    (entry) => '- **' + entry.title + '** : ' + (entry.detail ?? 'sans detail') + ' (' + entry.at + ')',
  );
  const v2Text = truncate('**' + title + '**\n' + lines.join('\n'));
  return {
    title,
    domain: 'digest',
    description: String(result.kept.length) + ' entree(s) retenue(s), ' + String(result.skipped.length) + ' ecartee(s).',
    fields,
    footer: 'Digest deduplique',
    v2Text,
  };
}
