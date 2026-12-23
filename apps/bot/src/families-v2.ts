/**
 * V2-114 - lot consolide des six familles restantes en Components V2 :
 * partenariats, automatisations, economie/boutique, tirages-sondages-suggestions,
 * niveaux et assistant IA.
 *
 * Le socle V2-105/106 reste la seule source du payload : conteneur type 17 +
 * texte type 10 borne a 4000 caracteres, le flag V2 restant confine dans
 * components-v2-compat. Chaque vue conserve son embed historique comme repli
 * automatique via sendSpecWithV2Fallback : aucune commande ne perd son rendu
 * si le client Discord refuse le payload V2.
 *
 * Les commandes des familles sont branchees en un seul point (bots.ts) via
 * withFamilyV2Text : les specs produites par les modules existants ne sont pas
 * reecrites, elles gagnent seulement un rendu texte V2.
 */
import { redactSecrets } from '@nomite/core';
import { appEmoji } from './app-emoji-views';
import { COMPONENTS_V2_MAX_TEXT_LENGTH, truncateComponentsV2Text } from './components-v2-compat';
import { EMBED_CHARTER, EMBED_DOMAINS } from './embed-charter';
import type { EmbedSpec } from './commands';

/** Nombre d'icones de la charte reprises en pied de conteneur. */
export const FAMILY_V2_CHARTER_ICONS = 12;

/** Familles couvertes par le lot V2-114. */
export type FamilyV2Key =
  | 'partenariats'
  | 'automatisations'
  | 'economie'
  | 'animations'
  | 'niveaux'
  | 'assistant';

/** Domaines de charte des six familles (12 domaines disponibles, aucun nouveau domaine). */
export const FAMILY_V2_DOMAINS: Record<FamilyV2Key, string> = {
  partenariats: 'general',
  automatisations: 'administration',
  economie: 'jeux',
  animations: 'jeux',
  niveaux: 'activite',
  assistant: 'outils',
};

/** Libelles lisibles des familles, utilises en sous-titre des vues. */
export const FAMILY_V2_LABELS: Record<FamilyV2Key, string> = {
  partenariats: 'Partenariats',
  automatisations: 'Automatisations',
  economie: 'Économie et boutique',
  animations: 'Tirages, sondages et suggestions',
  niveaux: 'Niveaux et progression',
  assistant: 'Assistant IA',
};

/**
 * Commandes rattachees a chaque famille. Seules les commandes portant une vue
 * (EmbedSpec) sont listees : les surfaces purement web ou mention ne sont pas
 * concernees par le rendu Discord.
 */
export const FAMILY_V2_COMMANDS: Record<string, FamilyV2Key> = {
  partenariat: 'partenariats',
  solde: 'economie',
  daily: 'economie',
  payer: 'economie',
  riche: 'economie',
  boutique: 'economie',
  'boutique-ajouter': 'economie',
  'boutique-acheter': 'economie',
  'aide-economie': 'economie',
  giveaway: 'animations',
  tirage: 'animations',
  sondage: 'animations',
  poll: 'animations',
  niveau: 'niveaux',
  topniveau: 'niveaux',
  classement: 'niveaux',
  level: 'niveaux',
  rank: 'niveaux',
  'stats-messages': 'niveaux',
  'ma-fiche': 'niveaux',
};

const FIELD_MAX = 400;
const DESCRIPTION_MAX = 1200;
const FIELDS_MAX = 10;
const FOOTER_MAX = 200;
const LICENCE_KEY = /\bNT-[0-9A-F]{4}(?:-[0-9A-F]{4}){3}\b/gi;
const SECRET_ASSIGNMENT = /\b([A-Za-z0-9_-]*(?:token|secret|password|passwd|key|authorization|bearer|licence)[A-Za-z0-9_-]*)\s*[:=]\s*([^\s,;]+)/gi;
const BARE_SECRET = /\bsk-[A-Za-z0-9_-]{6,}/gi;
const DISCORD_TOKEN = /[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{20,}/g;
const DISCORD_ID = /\b\d{17,20}\b/g;
// Les mentions de salon, de role et de membre portent la fonction de la vue : elles restent intactes.
const MENTION = /<[#@][!&]?\d{17,20}>|<@&\d{17,20}>/g;

/** Masque les identifiants Discord hors mentions, en gardant les quatre derniers chiffres. */
export function maskFamilyId(value: string): string {
  const mentions: string[] = [];
  const protectedText = String(value ?? '').replace(MENTION, (match) => {
    mentions.push(match);
    return '\u0000' + (mentions.length - 1) + '\u0000';
  });
  const masked = protectedText.replace(DISCORD_ID, (id) => '…' + id.slice(-4));
  return masked.replace(/\u0000(\d+)\u0000/g, (_all, index) => mentions[Number(index)] ?? '');
}

/** Neutralise jetons, cles, licences et identifiants avant tout rendu de famille. */
export function maskFamilyText(raw: unknown, max = 240): string {
  const text = String(raw ?? '').replace(/[\r\n\t]+/g, ' ').trim();
  const guarded = redactSecrets(text)
    .replace(LICENCE_KEY, '[licence masquee]')
    .replace(DISCORD_TOKEN, '[masque]')
    .replace(BARE_SECRET, '[masque]')
    .replace(SECRET_ASSIGNMENT, '$1=[masque]');
  return maskFamilyId(guarded).slice(0, Math.max(1, max));
}

function domainEmoji(family: FamilyV2Key): string {
  const domain = FAMILY_V2_DOMAINS[family];
  const entry = EMBED_CHARTER[domain as keyof typeof EMBED_CHARTER] ?? EMBED_CHARTER.general;
  return appEmoji(domain, entry.emoji);
}

function charterFooter(): string {
  const icons = EMBED_DOMAINS.slice(0, FAMILY_V2_CHARTER_ICONS).map((domain) => appEmoji(domain, EMBED_CHARTER[domain].emoji));
  return 'Domaines de la charte : ' + icons.join(' ');
}

/** Champ d'une vue de famille (equivalent d'un field d'embed). */
export interface FamilyV2Field {
  name: string;
  value: string;
  inline?: boolean;
}

/** Vue de famille : titre, description, champs et pied, comme un EmbedSpec. */
export interface FamilyV2View {
  title: string;
  description?: string | null;
  fields?: ReadonlyArray<FamilyV2Field> | null;
  footer?: string | null;
}

/** Rendu texte V2 generique d'une vue de famille (borne 4000 caracteres). */
export function buildFamilyV2Text(
  family: FamilyV2Key,
  view: FamilyV2View,
  maxLength: number = COMPONENTS_V2_MAX_TEXT_LENGTH,
): string {
  const label = FAMILY_V2_LABELS[family] ?? 'Nomite';
  const title = maskFamilyText(view.title, 100) || label;
  const lines = [domainEmoji(family) + ' **' + title + '**', maskFamilyText(label, 80)];
  const description = maskFamilyText(view.description, DESCRIPTION_MAX);
  if (description) lines.push(description);
  const fields = Array.isArray(view.fields) ? view.fields.slice(0, FIELDS_MAX) : [];
  for (const field of fields) {
    const name = maskFamilyText(field?.name, 80);
    const value = maskFamilyText(field?.value, FIELD_MAX);
    if (!name && !value) continue;
    lines.push('• **' + (name || 'Détail') + '** : ' + (value || 'non renseigné'));
  }
  const footer = maskFamilyText(view.footer, FOOTER_MAX);
  if (footer) lines.push('> ' + footer);
  lines.push(charterFooter());
  return truncateComponentsV2Text(lines.join('\n'), maxLength);
}

/** Famille d'une commande, ou null si la commande n'appartient pas au lot V2-114. */
export function familyForCommand(name: string): FamilyV2Key | null {
  return FAMILY_V2_COMMANDS[String(name ?? '').trim()] ?? null;
}

/**
 * Ajoute le rendu V2 d'une commande de famille a sa spec, sans toucher a l'embed
 * de repli ni aux vues deja migrees (tickets, aide, structure, diagnostics...).
 */
export function withFamilyV2Text(name: string, spec: EmbedSpec): EmbedSpec {
  if (!spec || typeof spec !== 'object') return spec;
  if (typeof spec.v2Text === 'string' && spec.v2Text.trim()) return spec;
  const family = familyForCommand(name);
  if (!family) return spec;
  return {
    ...spec,
    v2Text: buildFamilyV2Text(family, {
      title: spec.title,
      description: spec.description,
      fields: spec.fields,
      footer: spec.footer,
    }),
  };
}

/** Embed minimal lu dans un PanelPayload (panneau interactif partenariats). */
export interface PanelEmbedLike {
  data?: {
    title?: string | null;
    description?: string | null;
    fields?: ReadonlyArray<{ name?: string | null; value?: string | null }> | null;
    footer?: { text?: string | null } | null;
  } | null;
}

/** Panneau minimal lu par buildPartnersPanelV2Text. */
export interface PanelPayloadLike {
  embeds?: ReadonlyArray<PanelEmbedLike> | null;
}

/** Rendu V2 du panneau partenariats, construit depuis l'embed conserve en repli. */
export function buildPartnersPanelV2Text(
  panel: PanelPayloadLike,
  maxLength: number = COMPONENTS_V2_MAX_TEXT_LENGTH,
): string {
  const data = panel?.embeds?.[0]?.data;
  const fields = Array.isArray(data?.fields)
    ? data!.fields!.map((field) => ({ name: String(field?.name ?? ''), value: String(field?.value ?? '') }))
    : [];
  return buildFamilyV2Text(
    'partenariats',
    {
      title: data?.title ?? 'Partenariats',
      description: data?.description ?? undefined,
      fields,
      footer: data?.footer?.text ?? undefined,
    },
    maxLength,
  );
}
