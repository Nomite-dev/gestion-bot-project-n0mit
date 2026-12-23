/**
 * V2-104 - helper de consommation des emojis d'application dans les vues Discord.
 * Regle unique : un emoji personnalise n'est renvoye que s'il a ete synchronise
 * avec un identifiant valide ; sinon la vue conserve exactement son repli Unicode.
 */
import { resolveEmbedDomain } from './embed-charter';
import { findActiveAppEmoji } from './app-emoji-registry';

const CUSTOM_MENTION_RE = /^<a?:[a-z0-9_]{2,32}:(\d{5,25})>$/;

function customEntry(key: string): { emoji: string; id: string } | null {
  const entry = findActiveAppEmoji(key);
  if (!entry || entry.source !== 'custom') return null;
  const match = CUSTOM_MENTION_RE.exec(entry.emoji);
  if (!match || !match[1]) return null;
  return { emoji: entry.emoji, id: match[1] };
}

/** Emoji d'application resolu (mention <:nom:id>) ou repli Unicode fourni par la vue. */
export function appEmoji(key: string, fallback = '❔'): string {
  return customEntry(key)?.emoji ?? fallback ?? '❔';
}

/** Prefixe uniquement quand un emoji personnalise est disponible : vide en repli, donc zero regression. */
export function appEmojiPrefix(key: string, fallback = ''): string {
  const custom = customEntry(key);
  return custom ? custom.emoji + ' ' : fallback;
}

/** Identifiant numerique de l'emoji d'application, ou null en repli Unicode. */
export function appEmojiId(key: string): string | null {
  return customEntry(key)?.id ?? null;
}

/** Domaine de la charte correspondant a une categorie de commandes (Moderation, Outils, ...). */
export function appEmojiDomainForCategory(category: string): string | null {
  const raw = String(category ?? '').trim();
  if (!raw) return null;
  return resolveEmbedDomain(raw);
}

/** Emoji d'application d'une categorie de l'aide, avec repli Unicode exact de la categorie. */
export function appEmojiForCategory(category: string, fallback = '❔'): string {
  const domain = appEmojiDomainForCategory(category);
  return domain ? appEmoji(domain, fallback) : fallback;
}
