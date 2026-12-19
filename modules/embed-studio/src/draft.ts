/** Brouillon d'embed : fonctions pures, sans Discord, testables. */

export interface EmbedField {
  name: string;
  value: string;
  inline: boolean;
}

export interface EmbedDraft {
  title: string;
  description: string;
  color: number | null;
  author: string;
  footer: string;
  image: string;
  thumbnail: string;
  fields: EmbedField[];
}

export type TextKey = 'title' | 'description' | 'author' | 'footer' | 'image' | 'thumbnail';

/** Limites Discord, appliquées à la saisie pour qu'un envoi ne soit jamais refusé. */
export const LIMITS: Record<TextKey, number> = {
  title: 256,
  description: 4096,
  author: 256,
  footer: 2048,
  image: 1024,
  thumbnail: 1024,
};

export const MAX_FIELDS = 25;

export function emptyDraft(): EmbedDraft {
  return { title: '', description: '', color: null, author: '', footer: '', image: '', thumbnail: '', fields: [] };
}

const COLOR_NAMES: Record<string, number> = {
  rouge: 0xe74c3c,
  bleu: 0x2f62f0,
  vert: 0x2ecc71,
  or: 0xf1c40f,
  jaune: 0xf7dc6f,
  orange: 0xe67e22,
  violet: 0x9b59b6,
  rose: 0xe84393,
  noir: 0x111111,
  blanc: 0xf5f5f5,
  gris: 0x95a5a6,
  turquoise: 0x1abc9c,
};

/** Accepte un nom de couleur français ou un code hexadécimal (avec ou sans #). */
export function parseColor(input: string): number | null {
  const s = input.trim().toLowerCase();
  if (!s) return null;
  const named = COLOR_NAMES[s];
  if (named !== undefined) return named;
  const m = /^#?([0-9a-f]{6})$/.exec(s);
  if (!m || !m[1]) return null;
  return parseInt(m[1], 16);
}

export function clamp(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) : text;
}

/** Modifie un champ texte du brouillon en le tronquant à la limite Discord. */
export function setText(draft: EmbedDraft, key: TextKey, value: string): EmbedDraft {
  return { ...draft, [key]: clamp(value.trim(), LIMITS[key]) };
}

/** Ajoute un champ ; renvoie null si la limite de 25 champs est atteinte ou si un texte est vide. */
export function addField(draft: EmbedDraft, name: string, value: string): EmbedDraft | null {
  const n = clamp(name.trim(), 256);
  const v = clamp(value.trim(), 1024);
  if (!n || !v) return null;
  if (draft.fields.length >= MAX_FIELDS) return null;
  return { ...draft, fields: [...draft.fields, { name: n, value: v, inline: false }] };
}

/** Un embed est envoyable s'il a au moins un titre, une description ou un champ. */
export function canSend(draft: EmbedDraft): boolean {
  return Boolean(draft.title.trim() || draft.description.trim() || draft.fields.length);
}

/** Résumé lisible pour la confirmation d'envoi. */
export function summary(draft: EmbedDraft): string {
  const parts: string[] = [];
  if (draft.title) parts.push('titre');
  if (draft.description) parts.push('description');
  if (draft.color !== null) parts.push('couleur');
  if (draft.author) parts.push('auteur');
  if (draft.footer) parts.push('pied de page');
  if (draft.image) parts.push('image');
  if (draft.thumbnail) parts.push('miniature');
  if (draft.fields.length) parts.push(draft.fields.length + ' champ(s)');
  return parts.join(', ') || 'vide';
}
