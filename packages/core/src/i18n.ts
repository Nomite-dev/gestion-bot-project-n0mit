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
    'logs.footer': 'Journal',
    'logs.member.updated': 'Membre modifié',
    'logs.member.roles_added': 'Rôles ajoutés :',
    'logs.member.roles_removed': 'Rôles retirés :',
    'logs.member.nickname': 'Pseudo :',
    'logs.ban.added': 'Bannissement',
    'logs.ban.removed': 'Débannissement',
    'logs.ban.by': 'Par :',
    'logs.ban.reason': 'Raison :',
    'logs.bulk_deleted': 'Suppression en masse',
    'logs.bulk_deleted_desc': '{count} messages supprimés dans {channel}.',
    'logs.permission.manage_guild': 'Il faut la permission « Gérer le serveur ».',
    'sanctions.auto.title': 'Sanction automatique',
    'sanctions.auto.footer': 'Paliers',
    'sanctions.permission.missing': 'Il faut la permission « {permission} ».',
    'sanctions.record.empty': 'Le dossier de {user} est vide.',
    'sanctions.record.title': 'Dossier de {user}',
    'sanctions.record.not_found': 'Aucune sanction unique ne correspond à cet identifiant.',
    'sanctions.record.removed': 'Sanction « {type} » de {user} retirée du dossier.',
    'sanctions.auto.status_title': 'Sanctions automatiques',
    'tickets.only_guild': 'Commande réservée à un serveur.',
    'tickets.permission.manage_guild': 'Il faut la permission « Gérer le serveur ».',
    'tickets.config.bad_category': 'La catégorie des tickets doit être une catégorie Discord.',
    'tickets.config.bad_archive': 'L’archive des tickets doit être une catégorie Discord.',
    'tickets.config.no_change': 'Choisis au moins une option à modifier.',
    'tickets.config.saved': 'Tickets configurés : catégorie {category}, staff {staff}, maximum {max} par membre.',
    'tickets.status.title': 'Tickets',
    'tickets.status.open': 'Ouverts',
    'tickets.status.closed': 'Fermés',
    'tickets.status.max': 'Maximum par membre',
    'tickets.status.category': 'Catégorie',
    'tickets.status.staff': 'Rôle staff',
    'tickets.status.unset_category': 'non définie',
    'tickets.status.unset_staff': 'non défini',
    'tickets.limit': 'Tu as déjà {opened} ticket(s) ouvert(s) (maximum {max}). Ferme-le avant d’en ouvrir un autre.',
    'tickets.open.title': 'Ticket ouvert',
    'tickets.create_failed': 'Impossible d’ouvrir le ticket : permissions ou configuration à vérifier.',
    'tickets.not_open': 'Ce salon n’est pas un ticket ouvert.',
    'tickets.close_forbidden': 'Seul l’auteur du ticket ou le staff peut le fermer.',
    'tickets.close_failed': 'Impossible de fermer le ticket pour le moment.',
    'tickets.closed_reply': 'Ticket fermé ({status}) : {reason}.',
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
    'logs.footer': 'Logs',
    'logs.member.updated': 'Member updated',
    'logs.member.roles_added': 'Roles added:',
    'logs.member.roles_removed': 'Roles removed:',
    'logs.member.nickname': 'Nickname:',
    'logs.ban.added': 'Ban',
    'logs.ban.removed': 'Unban',
    'logs.ban.by': 'By:',
    'logs.ban.reason': 'Reason:',
    'logs.bulk_deleted': 'Bulk deletion',
    'logs.bulk_deleted_desc': '{count} messages deleted in {channel}.',
    'logs.permission.manage_guild': 'You need the "Manage Server" permission.',
    'sanctions.auto.title': 'Automatic sanction',
    'sanctions.auto.footer': 'Escalation steps',
    'sanctions.permission.missing': 'You need the "{permission}" permission.',
    'sanctions.record.empty': '{user} has no moderation record.',
    'sanctions.record.title': '{user} moderation record',
    'sanctions.record.not_found': 'No unique sanction matches this identifier.',
    'sanctions.record.removed': 'Sanction "{type}" for {user} removed from the record.',
    'sanctions.auto.status_title': 'Automatic sanctions',
    'tickets.only_guild': 'This command can only be used in a server.',
    'tickets.permission.manage_guild': 'You need the "Manage Server" permission.',
    'tickets.config.bad_category': 'The ticket category must be a Discord category.',
    'tickets.config.bad_archive': 'The ticket archive must be a Discord category.',
    'tickets.config.no_change': 'Choose at least one option to change.',
    'tickets.config.saved': 'Tickets configured: category {category}, staff {staff}, maximum {max} per member.',
    'tickets.status.title': 'Tickets',
    'tickets.status.open': 'Open',
    'tickets.status.closed': 'Closed',
    'tickets.status.max': 'Maximum per member',
    'tickets.status.category': 'Category',
    'tickets.status.staff': 'Staff role',
    'tickets.status.unset_category': 'not set',
    'tickets.status.unset_staff': 'not set',
    'tickets.limit': 'You already have {opened} open ticket(s) (maximum {max}). Close it before opening another.',
    'tickets.open.title': 'Ticket opened',
    'tickets.create_failed': 'Unable to open the ticket: check permissions or configuration.',
    'tickets.not_open': 'This channel is not an open ticket.',
    'tickets.close_forbidden': 'Only the ticket author or staff can close it.',
    'tickets.close_failed': 'Unable to close the ticket right now.',
    'tickets.closed_reply': 'Ticket closed ({status}): {reason}.',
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
