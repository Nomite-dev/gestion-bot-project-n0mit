/**
 * Regroupement des commandes slash en commandes parentes a sous-commandes.
 *
 * Discord plafonne les commandes de chat a 100 globales + 100 par serveur.
 * Regrouper des commandes proches sous un parent (ex. /convertir <unite>)
 * libere des emplacements sans retirer aucune commande du prefixe ni de l'aide.
 * Un parent accepte au maximum 25 sous-commandes.
 */

export const SLASH_SUBCOMMAND_LIMIT = 25;

export interface SlashCommandGroup {
  readonly parent: string;
  readonly description: string;
  readonly children: readonly string[];
}

export interface SlashGroupEntry {
  name: string;
  payload: unknown;
}

export interface SlashGroupingResult {
  entries: SlashGroupEntry[];
  /** Nombre de commandes d'origine repliees en sous-commandes. */
  groupedSubcommands: number;
}

/** Lots V2-57, V2-58, V2-64 et V2-65 : conversions, texte, gestion et outils. */
export const SLASH_COMMAND_GROUPS: readonly SlashCommandGroup[] = [
  {
    parent: 'convertir',
    description: 'Convertit une valeur entre deux unites usuelles.',
    children: [
      'celsius-fahrenheit', 'fahrenheit-celsius',
      'km-miles', 'miles-km', 'cm-pouces', 'pouces-cm', 'metres-pieds', 'pieds-metres',
      'kg-livres', 'livres-kg', 'grammes-onces', 'onces-grammes',
      'litres-gallons', 'gallons-litres',
      'm2-pieds2', 'pieds2-m2', 'hectares-acres', 'acres-hectares',
      'kmh-mph', 'mph-kmh',
    ],
  },
  {
    parent: 'convertir-temps-donnees',
    description: 'Convertit durees, vitesses et volumes de donnees.',
    children: [
      'minutes-heures', 'heures-minutes', 'jours-heures', 'semaines-jours',
      'mois-jours', 'ans-jours', 'noeuds-kmh',
      'octets-ko', 'ko-mo', 'mo-go',
    ],
  },
  {
    parent: 'transformer',
    description: 'Transforme un texte : casse, espaces, comptage et mise en forme.',
    children: [
      'majuscule', 'minuscule', 'retourne', 'maj-initiale', 'url-slug',
      'compte-mots', 'compte-voyelles', 'palindrome', 'lettres-triees',
      'sans-doublons', 'inverse-mots', 'initiale-mots', 'sans-espaces',
      'espaces-simples', 'cite', 'barre', 'souligne', 'camel', 'snake',
      'kebab', 'repetition', 'lorem',
    ],
  },
  {
    parent: 'encoder',
    description: 'Encode ou decode un texte : ASCII, binaire, hexadecimal, ROT13, base64, morse.',
    children: [
      'codes-ascii', 'en-binaire', 'en-hexa', 'rot13',
      'base64-encode', 'base64-decode', 'morse',
    ],
  },  {
    parent: 'mod',
    description: 'Moderation : sanctions, avertissements, salon et moderation rapide.',
    children: [
      'ban', 'kick', 'mute', 'avertir', 'avertissements', 'slowmode', 'unmute', 'tempmute',
      'unban', 'banlist', 'purge', 'lock', 'unlock', 'renvoyer', 'debannir',
      'exclusion-temp', 'fin-exclusion', 'masquer', 'afficher', 'sanctions-recentes',
      'dernieres-sanctions', 'info-sanction', 'recidive', 'garde', 'rappel-regles',
    ],
  },
  {
    parent: 'gestion-tickets',
    description: 'Gestion des tickets et de l assistance.',
    children: [
      'ticket', 'close', 'ticket-ajouter', 'ticket-retirer', 'ticket-renommer',
      'tickets-ouverts', 'ticket-fermer2', 'comment-ticket', 'guide-tickets', 'aide-tickets',
    ],
  },
  {
    parent: 'gestion-roles',
    description: 'Gestion des roles, menus de roles et attributions.',
    children: [
      'role', 'roles', 'roleinfo', 'roleadd', 'roledel', 'temprole', 'role-temporaire',
      'rolemenu', 'roles-reaction', 'rolemenu-aide', 'liste-roles', 'creer-role',
      'supprimer-role', 'couleur-role', 'renommer-role', 'autorole', 'guide-roles',
      'aide-roles-temp', 'rolecount',
    ],
  },
  {
    parent: 'gestion-salons',
    description: 'Gestion et information des salons.',
    children: [
      'saloninfo', 'salons', 'salonsvocaux', 'creer-salon', 'supprimer-salon',
      'renommer-salon', 'sujet', 'salon-temporaire', 'guide-salons', 'saloncount', 'epingler',
    ],
  },
  {
    parent: 'configuration',
    description: 'Configuration du bot, licence, journal et diagnostic.',
    children: [
      'prefixe', 'config', 'setup', 'maintenance', 'responsable', 'modpanel', 'licence',
      'licence-info', 'licence-verifier', 'plan-changer', 'statistiques', 'etat-modules',
      'couper-module', 'relancer-bot', 'voir-journal', 'diagnostic-serveur',
      'verifier-journal', 'verifier-accueil', 'connecteur', 'sauvegarde', 'restaurer',
      'comment-configurer', 'faq-auto', 'veille-statuts',
    ],
  },
  {
    parent: 'protection',
    description: 'Automod, antiraid et regles de protection.',
    children: [
      'automod', 'automod-etat', 'automod-liens', 'automod-invitations', 'automod-mentions',
      'mot-interdit', 'mots-interdits', 'antiraid-etat', 'antiraid-activer', 'antiraid-seuil',
      'raid', 'regles-automod', 'regles-antiraid', 'guide-logs', 'aide-automod',
      'aide-antiraid', 'aide-logs', 'securite-compte',
    ],
  },
  {
    parent: 'eco',
    description: 'Economie, boutique et progression des membres.',
    children: [
      'solde', 'daily', 'payer', 'riche', 'boutique', 'boutique-ajouter', 'boutique-acheter',
      'aide-economie', 'niveau', 'topniveau', 'classement', 'stats-messages', 'ma-fiche', 'stats',
    ],
  },
  {
    parent: 'calculs',
    description: 'Calculs et outils mathematiques.',
    children: [
      'calc', 'calcul', 'moyenne', 'somme', 'pourcentage', 'tva', 'imc', 'age', 'jours-entre',
      'compte-a-rebours', 'arrondi', 'addition', 'soustraction', 'multiplication', 'division',
      'modulo', 'puissance', 'racine', 'pair', 'premier', 'pgcd', 'minimum', 'maximum',
      'factorielle', 'signe',
    ],
  },
  {
    parent: 'outils-texte',
    description: 'Outils de texte, encodage et empreintes.',
    children: [
      'majuscules', 'minuscules', 'inverse', 'titre', 'slug', 'mots', 'voyelles', 'tri',
      'unique', 'ascii', 'binaire', 'hexa', 'initiale', 'compte-lettre', 'mot-inverse',
      'base64', 'unbase64', 'sha256', 'cesar', 'camel-case', 'snake-case', 'initiales',
      'doublons', 'acronyme', 'anagramme',
    ],
  },
  {
    parent: 'outils-finance',
    description: 'Calculs financiers simples : pourboire, partage, variation et remise.',
    children: ['pourboire', 'partage', 'variation', 'remise'],
  },
  {
    parent: 'outils-dates',
    description: 'Outils de dates : échéance, semaine et rappel personnel borné.',
    children: ['echeance', 'semaine', 'rappel'],
  },
  {
    parent: 'outils-nombres',
    description: 'Calculs et conversions numériques : aléatoire, min/max, parité, bases, médiane.',
    children: ['aleatoire', 'min', 'max', 'parite', 'bases', 'mediane', 'min-max'],
  },
];

const GROUP_BY_PARENT = new Map<string, SlashCommandGroup>(
  SLASH_COMMAND_GROUPS.map((group) => [group.parent, group] as const),
);
const GROUP_BY_CHILD = new Map<string, SlashCommandGroup>();
for (const group of SLASH_COMMAND_GROUPS) {
  for (const child of group.children) {
    if (!GROUP_BY_CHILD.has(child)) GROUP_BY_CHILD.set(child, group);
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/**
 * Replie les commandes connues derriere leur parent, a la position du premier
 * enfant rencontre. Un parent deja present dans les entrees n'est jamais ecrase.
 */
export function applySlashGroups(input: readonly SlashGroupEntry[]): SlashGroupingResult {
  const byName = new Map<string, SlashGroupEntry>(input.map((entry) => [entry.name, entry] as const));
  const groups = SLASH_COMMAND_GROUPS.filter(
    (group) => group.children.length <= SLASH_SUBCOMMAND_LIMIT && !byName.has(group.parent),
  );
  const activeGroups = new Map<string, SlashCommandGroup>(
    groups.map((group) => [group.parent, group] as const),
  );
  const emitted = new Set<string>();
  const entries: SlashGroupEntry[] = [];
  let groupedSubcommands = 0;

  for (const entry of input) {
    const group = GROUP_BY_CHILD.get(entry.name);
    const active = group ? activeGroups.get(group.parent) : undefined;
    if (!active) {
      entries.push(entry);
      continue;
    }
    groupedSubcommands += 1;
    if (emitted.has(active.parent)) continue;
    emitted.add(active.parent);
    const options = active.children.flatMap((childName) => {
      const child = byName.get(childName);
      if (!child) return [];
      const payload = asRecord(child.payload);
      const rawDescription = payload?.description;
      const description = typeof rawDescription === 'string' && rawDescription.trim()
        ? rawDescription.trim().slice(0, 100)
        : childName;
      const childOptions = Array.isArray(payload?.options) && payload.options.length
        ? { options: payload.options }
        : {};
      return [{ name: child.name.slice(0, 32), description, type: 1, ...childOptions }];
    });
    if (!options.length) continue;
    entries.push({
      name: active.parent,
      payload: { name: active.parent, description: active.description.slice(0, 100), options },
    });
  }

  return { entries, groupedSubcommands };
}

/** Retrouve la commande reelle derriere /parent sous-commande. */
export function resolveGroupedSlashCommand(parent: string, subcommand: string | null | undefined): string | null {
  if (!subcommand) return null;
  const group = GROUP_BY_PARENT.get(parent);
  if (!group || !group.children.includes(subcommand)) return null;
  return subcommand;
}

/** Aplatit les options d'un parent/sous-commande comme celles d'une commande simple. */
export function flattenSlashOptions<T extends { type?: number; options?: readonly T[] }>(data: readonly T[]): T[] {
  const out: T[] = [];
  for (const item of data) {
    if ((item.type === 1 || item.type === 2) && Array.isArray(item.options)) {
      out.push(...flattenSlashOptions(item.options));
    } else {
      out.push(item);
    }
  }
  return out;
}
