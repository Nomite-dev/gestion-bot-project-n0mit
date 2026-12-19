export const SUPPORTED_LOCALES = ['fr', 'en'] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'fr';

export const MESSAGES: Record<Locale, Record<string, string>> = {
  fr: {
    'common.yes': 'Oui',
    'common.no': 'Non',
    'common.enabled': 'Activé',
    'common.disabled': 'Désactivé',
    'common.error': 'Une erreur est survenue. Réessaie dans un instant.',
    'common.none': 'Aucun',
    'permission.missing': 'Permissions manquantes : {list}',
    'module.disabled': 'Ce module est désactivé sur ce serveur.',
    'tickets.opened': 'Ticket ouvert dans {channel}.',
    'tickets.closed': 'Ticket fermé : {reason}.',
    'welcome.default': 'Bienvenue {user} sur {server} !',
    'roles.reaction': 'Réagis avec {emoji} pour obtenir {role}.',
    'giveaways.started': 'Tirage lancé pour {prize}.',
    'giveaways.winner': 'Gagnant : {winner}.',
    'suggestions.submitted': 'Suggestion envoyée.',
    'manager.reconnecting': 'Reconnexion au manager en cours (tentative {attempt}).',
    'manager.revoked': 'Clé révoquée : action requise.',
    'manager.healthy': 'Manager opérationnel.',
  },
  en: {
    'common.yes': 'Yes',
    'common.no': 'No',
    'common.enabled': 'Enabled',
    'common.disabled': 'Disabled',
    'common.error': 'Something went wrong. Please try again shortly.',
    'common.none': 'None',
    'permission.missing': 'Missing permissions: {list}',
    'module.disabled': 'This module is disabled on this server.',
    'tickets.opened': 'Ticket opened in {channel}.',
    'tickets.closed': 'Ticket closed: {reason}.',
    'welcome.default': 'Welcome {user} to {server}!',
    'roles.reaction': 'React with {emoji} to get {role}.',
    'giveaways.started': 'Giveaway started for {prize}.',
    'giveaways.winner': 'Winner: {winner}.',
    'suggestions.submitted': 'Suggestion submitted.',
    'manager.reconnecting': 'Reconnecting to manager (attempt {attempt}).',
    'manager.revoked': 'Key revoked: action required.',
    'manager.healthy': 'Manager is healthy.',
  },
};

export function normalizeLocale(raw: string | null | undefined): Locale {
  const value = String(raw ?? '').trim().toLowerCase();
  if (value === 'en' || value.startsWith('en-') || value.startsWith('en_')) return 'en';
  return DEFAULT_LOCALE;
}

export function hasTranslationKey(key: string, locale: Locale = DEFAULT_LOCALE): boolean {
  return Object.prototype.hasOwnProperty.call(MESSAGES[locale], key);
}

export function translate(locale: Locale | string | null | undefined, key: string, params: Record<string, string | number | boolean | null | undefined> = {}): string {
  const loc = normalizeLocale(locale);
  const template = MESSAGES[loc][key] ?? MESSAGES[DEFAULT_LOCALE][key] ?? key;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined || value === null ? match : String(value);
  });
}

export function missingTranslationKeys(locale: Locale): string[] {
  if (locale === DEFAULT_LOCALE) return [];
  return Object.keys(MESSAGES[DEFAULT_LOCALE]).filter((key) => !hasTranslationKey(key, locale));
}

export function placeholdersOf(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? '').filter(Boolean).sort();
}
