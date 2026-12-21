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

/** Premier lot V2-57 : conversions d'unites et transformations de texte. */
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
