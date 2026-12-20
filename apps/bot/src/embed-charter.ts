export type EmbedDomain =
  | 'general'
  | 'administration'
  | 'moderation'
  | 'membres'
  | 'serveur'
  | 'accueil'
  | 'automod'
  | 'tickets'
  | 'jeux'
  | 'activite'
  | 'outils'
  | 'owner';

export interface EmbedCharterEntry {
  label: string;
  emoji: string;
  color: number;
}

/** Charte d'embeds : une couleur et un pictogramme lisibles par domaine. */
export const EMBED_CHARTER: Record<EmbedDomain, EmbedCharterEntry> = {
  general: { label: 'Général', emoji: '📘', color: 0x6b7280 },
  administration: { label: 'Administration', emoji: '⚙️', color: 0x4f46e5 },
  moderation: { label: 'Modération', emoji: '🛡️', color: 0xd93f3f },
  membres: { label: 'Membres', emoji: '👥', color: 0x8b5cf6 },
  serveur: { label: 'Serveur', emoji: '🏠', color: 0x2f62f0 },
  accueil: { label: 'Accueil', emoji: '👋', color: 0x2e9e5b },
  automod: { label: 'Automod', emoji: '🤖', color: 0xea580c },
  tickets: { label: 'Tickets', emoji: '🎫', color: 0x0891b2 },
  jeux: { label: 'Jeux', emoji: '🎲', color: 0xe0a800 },
  activite: { label: 'Activité', emoji: '📊', color: 0x0d9488 },
  outils: { label: 'Outils', emoji: '🧰', color: 0x64748b },
  owner: { label: 'Propriétaire', emoji: '🔑', color: 0xbe185d },
};

export const EMBED_DOMAINS = Object.keys(EMBED_CHARTER) as EmbedDomain[];

function flatten(input: unknown): string {
  return String(input ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const ALIASES: Record<string, EmbedDomain> = {
  general: 'general',
  info: 'general',
  informations: 'general',
  neutre: 'general',
  neutral: 'general',
  administration: 'administration',
  admin: 'administration',
  config: 'administration',
  configuration: 'administration',
  journal: 'administration',
  logs: 'administration',
  permissions: 'administration',
  prefixe: 'administration',
  panneau: 'administration',
  moderation: 'moderation',
  mod: 'moderation',
  sanctions: 'moderation',
  sanction: 'moderation',
  membres: 'membres',
  membre: 'membres',
  profils: 'membres',
  profil: 'membres',
  serveur: 'serveur',
  server: 'serveur',
  guild: 'serveur',
  statistiques: 'serveur',
  infos: 'serveur',
  accueil: 'accueil',
  depart: 'accueil',
  departs: 'accueil',
  arrivee: 'accueil',
  arrivees: 'accueil',
  bienvenue: 'accueil',
  reglement: 'accueil',
  partenariat: 'accueil',
  partnerships: 'accueil',
  automod: 'automod',
  antiraid: 'automod',
  tickets: 'tickets',
  ticket: 'tickets',
  support: 'tickets',
  assistance: 'tickets',
  modmail: 'tickets',
  formulaires: 'tickets',
  jeux: 'jeux',
  jeu: 'jeux',
  fun: 'jeux',
  tirages: 'jeux',
  tirage: 'jeux',
  giveaway: 'jeux',
  giveaways: 'jeux',
  sondages: 'jeux',
  sondage: 'jeux',
  economie: 'jeux',
  boutique: 'jeux',
  activite: 'activite',
  activity: 'activite',
  niveaux: 'activite',
  niveau: 'activite',
  xp: 'activite',
  outils: 'outils',
  outil: 'outils',
  utilite: 'outils',
  utilitaires: 'outils',
  conversions: 'outils',
  calculs: 'outils',
  references: 'outils',
  aide: 'outils',
  help: 'outils',
  owner: 'owner',
  proprietaire: 'owner',
  licence: 'owner',
  premium: 'owner',
  plan: 'owner',
};

/** Résout le domaine d'embed depuis une catégorie, un nom de domaine ou un titre. */
export function resolveEmbedDomain(input?: string | null): EmbedDomain {
  const key = flatten(input);
  if (!key) return 'general';
  const exact = ALIASES[key];
  if (exact) return exact;
  if (/(owner|proprietaire|licence|premium)/.test(key)) return 'owner';
  if (/(moderation|sanction|bann|expuls|kick|mute|avert|purge|verrou|slowmode|message)/.test(key)) return 'moderation';
  if (/(ticket|assistance|support|modmail|formulaire)/.test(key)) return 'tickets';
  if (/(automod|antiraid|anti raid|spam)/.test(key)) return 'automod';
  if (/(partenariat|reglement|accueil|bienvenue|arrivee|depart|autorole)/.test(key)) return 'accueil';
  if (/(administration|admin|config|role|salon|permission|prefixe|journal|panneau)/.test(key)) return 'administration';
  if (/(membre|profil|avatar|banniere|utilisateur)/.test(key)) return 'membres';
  if (/(serveur|guild|statistique)/.test(key)) return 'serveur';
  if (/(activite|niveau|classement|xp)/.test(key)) return 'activite';
  if (/(jeu|fun|giveaway|tirage|sondage|economie|boutique|monnaie|piece)/.test(key)) return 'jeux';
  if (/(outil|utilite|conversion|calcul|texte|reference|aide)/.test(key)) return 'outils';
  return 'general';
}

export function embedCharterEntry(domain?: string | null): EmbedCharterEntry {
  return EMBED_CHARTER[resolveEmbedDomain(domain)];
}

export function embedCharterColor(domain?: string | null): number {
  return embedCharterEntry(domain).color;
}

/** Ajoute le pictogramme du domaine au titre, sans le doubler si le titre en a déjà un. */
export function embedCharterTitle(domain: string | null | undefined, text: string): string {
  const clean = String(text ?? '').trim();
  if (!clean) return '';
  if (/^[^\p{L}\p{N}]+/u.test(clean)) return clean;
  return embedCharterEntry(domain).emoji + ' ' + clean;
}
