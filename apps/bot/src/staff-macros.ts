import type { EmbedSpec } from './commands';

/**
 * V2-125 - macros staff reutilisables pour les tickets et le support (0.7.0-B).
 * Module pur : validation, variables echappees, rendu texte et apercu Components V2.
 * Aucune ecriture Discord : le rendu est ensuite envoye par l'appelant.
 */

export type StaffMacroCategory = 'ticket' | 'support' | 'moderation' | 'accueil';

export const STAFF_MACRO_CATEGORIES: readonly StaffMacroCategory[] = ['ticket', 'support', 'moderation', 'accueil'];

export const STAFF_MACRO_MAX_NAME = 80;
export const STAFF_MACRO_MAX_BODY = 1800;
export const STAFF_MACRO_RENDER_MAX = 1900;
export const STAFF_MACRO_MAX_VARIABLES = 12;
export const STAFF_MACRO_VARIABLES: readonly string[] = ['membre', 'staff', 'serveur', 'ticket', 'sujet', 'raison', 'date', 'modele'];

export interface StaffMacro {
  id: string;
  name: string;
  category: StaffMacroCategory;
  body: string;
  description?: string;
  builtin?: boolean;
}

export interface StaffMacroValidation {
  ok: boolean;
  errors: string[];
  variables: string[];
}

export interface StaffMacroValidationOptions {
  allowedVariables?: readonly string[];
  existingIds?: readonly string[];
}

export interface RenderedStaffMacro {
  macroId: string;
  text: string;
  missing: string[];
  used: string[];
  truncated: boolean;
}

export interface StaffMacroRenderOptions {
  maxChars?: number;
}

const ZERO_WIDTH_SPACE = String.fromCharCode(0x200b);
const MACRO_VARIABLE_RE = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;
const MACRO_ID_RE = /^[a-z0-9][a-z0-9-]{1,31}$/;

/** Neutralise les mentions de masse et les mentions de membres, roles ou salons. */
export function defuseStaffMacroMentions(value: string): string {
  return String(value ?? '')
    .replace(/@(everyone|here)(?![\w])/gi, (_match: string, word: string) => '@' + ZERO_WIDTH_SPACE + word)
    .replace(/<(@[!&]?|#)(\d{5,25})>/g, (_match: string, prefix: string, id: string) => '<' + prefix + ZERO_WIDTH_SPACE + id + '>');
}

function stripControlChars(value: string): string {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
}

/** Valeur de variable sure : une ligne, sans caractere de controle, mentions neutralisees, bornee. */
export function escapeMacroValue(value: unknown, max: number = 300): string {
  const raw = typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';
  const clean = defuseStaffMacroMentions(stripControlChars(raw).replace(/\s+/g, ' ').trim());
  const limit = Math.max(1, Math.min(1000, Math.trunc(Number.isFinite(max) ? max : 300)));
  return clean.length <= limit ? clean : clean.slice(0, limit - 1) + '\u2026';
}

/** Identifiant technique normalise : minuscules, sans accent, tirets. */
export function normalizeMacroId(input: string): string {
  const base = String(input ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base.slice(0, 32).replace(/-+$/g, '');
}

/** Variables presentes dans le corps, dans l'ordre d'apparition et sans doublon. */
export function extractMacroVariables(body: string): string[] {
  const out: string[] = [];
  const re = new RegExp(MACRO_VARIABLE_RE.source, 'g');
  const text = String(body ?? '');
  let match = re.exec(text);
  while (match !== null) {
    const name = String(match[1] ?? '').toLowerCase();
    if (name.length > 0 && !out.includes(name)) out.push(name);
    match = re.exec(text);
  }
  return out;
}

/** Valide une macro avant enregistrement : identifiant, libelle, corps, variables. */
export function validateStaffMacro(macro: StaffMacro, options: StaffMacroValidationOptions = {}): StaffMacroValidation {
  const allowed = options.allowedVariables ?? STAFF_MACRO_VARIABLES;
  const errors: string[] = [];
  const variables = extractMacroVariables(macro.body);
  if (!MACRO_ID_RE.test(String(macro.id ?? ''))) errors.push('identifiant_invalide');
  if (Array.isArray(options.existingIds) && options.existingIds.includes(macro.id)) errors.push('identifiant_deja_utilise');
  const name = typeof macro.name === 'string' ? macro.name.trim() : '';
  if (name.length === 0) errors.push('nom_vide');
  if (name.length > STAFF_MACRO_MAX_NAME) errors.push('nom_trop_long');
  if (!STAFF_MACRO_CATEGORIES.includes(macro.category)) errors.push('categorie_inconnue');
  const body = typeof macro.body === 'string' ? macro.body.trim() : '';
  if (body.length === 0) errors.push('corps_vide');
  if (body.length > STAFF_MACRO_MAX_BODY) errors.push('corps_trop_long');
  if (variables.length > STAFF_MACRO_MAX_VARIABLES) errors.push('trop_de_variables');
  for (const variable of variables) {
    if (!allowed.includes(variable)) errors.push('variable_inconnue:' + variable);
  }
  return { ok: errors.length === 0, errors, variables };
}

/**
 * Rend une macro : chaque variable connue est remplacee par sa valeur echappee,
 * une variable absente devient [nom] et reste listee dans missing.
 */
export function renderStaffMacro(
  macro: StaffMacro,
  context: Record<string, unknown> = {},
  options: StaffMacroRenderOptions = {},
): RenderedStaffMacro {
  const used = extractMacroVariables(macro.body);
  const missing: string[] = [];
  const resolved = new Map<string, string>();
  for (const variable of used) {
    const provided = Object.prototype.hasOwnProperty.call(context, variable) ? context[variable] : undefined;
    const escaped = escapeMacroValue(provided, 300);
    if (escaped.length === 0) missing.push(variable);
    resolved.set(variable, escaped.length > 0 ? escaped : '[' + variable + ']');
  }
  const replaced = String(macro.body ?? '').replace(MACRO_VARIABLE_RE, (_match: string, rawName: string) => {
    const name = String(rawName ?? '').toLowerCase();
    return resolved.get(name) ?? '[' + name + ']';
  });
  const safe = defuseStaffMacroMentions(stripControlChars(replaced).trim());
  const requested = options.maxChars === undefined ? STAFF_MACRO_RENDER_MAX : options.maxChars;
  const limit = Math.max(1, Math.min(STAFF_MACRO_RENDER_MAX, Math.trunc(Number.isFinite(requested) ? requested : STAFF_MACRO_RENDER_MAX)));
  const truncated = safe.length > limit;
  const text = truncated ? safe.slice(0, limit - 1) + '\u2026' : safe;
  return { macroId: macro.id, text, missing, used, truncated };
}

/** Retrouve une macro par identifiant exact ou par libelle insensible a la casse. */
export function findStaffMacro(macros: readonly StaffMacro[], query: string): StaffMacro | undefined {
  const needle = String(query ?? '').trim().toLowerCase();
  if (needle.length === 0) return undefined;
  return macros.find((macro) => macro.id === needle || macro.name.trim().toLowerCase() === needle);
}

/** Recherche plein texte simple sur identifiant, libelle, description et corps. */
export function searchStaffMacros(macros: readonly StaffMacro[], query: string): StaffMacro[] {
  const needle = String(query ?? '').trim().toLowerCase();
  if (needle.length === 0) return [...macros];
  return macros.filter((macro) =>
    [macro.id, macro.name, macro.description ?? '', macro.body].join(' ').toLowerCase().includes(needle),
  );
}

/** Macros d'exemple pretes a l'emploi, valides par le moteur. */
export const BUILTIN_STAFF_MACROS: readonly StaffMacro[] = [
  {
    id: 'accuse-reception',
    name: 'Accuse de reception',
    category: 'ticket',
    builtin: true,
    description: 'Confirme la prise en charge du ticket.',
    body: 'Bonjour {{membre}}, ton ticket {{ticket}} est bien enregistre sur {{serveur}}. {{staff}} te repond des que possible.',
  },
  {
    id: 'attente-information',
    name: 'Attente information',
    category: 'support',
    builtin: true,
    description: 'Demande un complement sans fermer le ticket.',
    body: 'Bonjour {{membre}}, peux-tu preciser {{sujet}} pour que {{staff}} poursuive le ticket {{ticket}} ?',
  },
  {
    id: 'escalade',
    name: 'Escalade',
    category: 'support',
    builtin: true,
    description: 'Annonce le transfert vers un responsable.',
    body: 'Bonjour {{membre}}, {{ticket}} est transmis a {{staff}} pour un traitement approfondi le {{date}}.',
  },
  {
    id: 'fermeture',
    name: 'Fermeture',
    category: 'moderation',
    builtin: true,
    description: 'Cloture le ticket avec un motif lisible.',
    body: 'Bonjour {{membre}}, {{ticket}} est ferme. Motif : {{raison}}. Tu peux rouvrir une demande si besoin.',
  },
];

export const STAFF_MACRO_PREVIEW_MAX = 4000;

function truncatePreview(text: string, max: number = STAFF_MACRO_PREVIEW_MAX): string {
  const limit = Math.max(1, max);
  return text.length <= limit ? text : text.slice(0, limit - 1) + '\u2026';
}

/** Apercu Components V2 (texte borne a 4 000 caracteres) et embed de repli d'une macro rendue. */
export function buildStaffMacroSpec(
  rendered: RenderedStaffMacro,
  macro: StaffMacro,
  options: { title?: string } = {},
): EmbedSpec {
  const title = typeof options.title === 'string' && options.title.trim().length > 0
    ? options.title.trim().slice(0, 200)
    : 'Macro staff : ' + macro.name.slice(0, 120);
  const variables = rendered.used.length > 0 ? rendered.used.join(', ') : 'aucune';
  const missing = rendered.missing.length > 0 ? rendered.missing.join(', ') : 'aucune';
  const lines = [
    '### ' + title,
    '**Categorie** : ' + macro.category + ' · **Identifiant** : ' + macro.id,
    '**Variables** : ' + variables + ' · **Manquantes** : ' + missing,
    '',
    rendered.text,
  ];
  return {
    title,
    domain: 'tickets',
    description: rendered.text.slice(0, 200),
    fields: [
      { name: 'Macro', value: macro.id, inline: true },
      { name: 'Categorie', value: macro.category, inline: true },
      { name: 'Variables', value: variables.slice(0, 300) },
      { name: 'Manquantes', value: missing.slice(0, 300) },
    ],
    footer: 'Macro staff' + (rendered.truncated ? ' · tronquee a 1900 caracteres' : ''),
    v2Text: truncatePreview(lines.join('\n')),
  };
}
