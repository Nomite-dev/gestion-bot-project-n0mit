/**
 * V2-104 - etat partage des emojis d'application actifs pour les vues Discord.
 * Module sans dependance : il ne stocke que des entrees deja resolues par app-emojis.
 * Toute lecture est bornee a 25 entrees et tolerante aux valeurs invalides.
 */
export interface ActiveAppEmojiEntry {
  key: string;
  domain: string;
  name: string;
  emoji: string;
  unicode: string;
  source: 'custom' | 'unicode';
}

export const ACTIVE_APP_EMOJI_MAX_ENTRIES = 25;
const CUSTOM_MENTION_RE = /^<a?:[a-z0-9_]{2,32}:\d{5,25}>$/;

let activeEntries: ActiveAppEmojiEntry[] = [];

function isEntry(value: unknown): value is ActiveAppEmojiEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Record<string, unknown>;
  return typeof entry.key === 'string' && typeof entry.domain === 'string' && typeof entry.name === 'string'
    && typeof entry.emoji === 'string' && typeof entry.unicode === 'string'
    && (entry.source === 'custom' || entry.source === 'unicode');
}

/** Publie les entrees resolues issues de la synchronisation (ou vide l'etat). */
export function publishAppEmojiEntries(entries: readonly unknown[] | null | undefined): number {
  const clean: ActiveAppEmojiEntry[] = [];
  for (const candidate of Array.isArray(entries) ? entries : []) {
    if (clean.length >= ACTIVE_APP_EMOJI_MAX_ENTRIES) break;
    if (!isEntry(candidate)) continue;
    const source = candidate.source === 'custom' && CUSTOM_MENTION_RE.test(candidate.emoji) ? 'custom' : 'unicode';
    clean.push({
      key: candidate.key.slice(0, 32),
      domain: candidate.domain.slice(0, 32),
      name: candidate.name.slice(0, 32),
      emoji: source === 'custom' ? candidate.emoji.slice(0, 80) : candidate.unicode.slice(0, 16),
      unicode: candidate.unicode.slice(0, 16),
      source,
    });
  }
  activeEntries = clean;
  return clean.length;
}

export function activeAppEmojiEntries(): readonly ActiveAppEmojiEntry[] {
  return activeEntries;
}

export function findActiveAppEmoji(key: string): ActiveAppEmojiEntry | undefined {
  const needle = String(key ?? '').trim().toLowerCase();
  if (!needle) return undefined;
  return activeEntries.find((entry) => entry.key === needle || entry.domain === needle || entry.name === needle);
}

export function activeCustomAppEmojiCount(): number {
  return activeEntries.filter((entry) => entry.source === 'custom').length;
}

export function resetActiveAppEmojis(): void {
  activeEntries = [];
}
