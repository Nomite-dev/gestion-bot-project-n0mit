/** Garde-fous de mise en forme des embeds Discord : purs, sans Discord ni dépendance au core. */
import { cleanMultiline, cleanSingleLine, defuseDiscordMentions, truncateExperienceText } from './text';
import { experienceColor, isExperienceTone, type ExperienceTone } from './tone';

export const EMBED_GUARD_LIMITS = {
  title: 256,
  description: 4096,
  author: 256,
  footer: 2048,
  fieldName: 256,
  fieldValue: 1024,
  fields: 25,
  totalCharacters: 6000,
} as const;

export interface RawEmbedFieldInput {
  name?: unknown;
  value?: unknown;
  inline?: unknown;
}

export interface RawEmbedInput {
  title?: unknown;
  description?: unknown;
  color?: unknown;
  author?: unknown;
  footer?: unknown;
  fields?: unknown;
  timestamp?: unknown;
  tone?: ExperienceTone | null;
}

export interface GuardedEmbedField {
  name: string;
  value: string;
  inline: boolean;
}

export interface GuardedEmbed {
  title: string;
  description: string;
  color: number | null;
  author: string;
  footer: string;
  fields: GuardedEmbedField[];
  timestamp: string | null;
}

export interface EmbedGuardIssue {
  code: string;
  severity: 'fixed' | 'warning' | 'error';
  field?: string;
  message: string;
}

export interface EmbedGuardResult {
  ok: boolean;
  embed: GuardedEmbed;
  issues: EmbedGuardIssue[];
  changed: boolean;
  characterCount: number;
}

export interface EmbedPreset {
  id: string;
  label: string;
  description: string;
  tone: ExperienceTone;
  color: number;
  title: string;
  footer: string;
}

export const EMBED_PRESETS: readonly EmbedPreset[] = [
  {
    id: 'annonce',
    label: 'Annonce',
    description: 'Ton neutre et lisible pour une information serveur.',
    tone: 'info',
    color: experienceColor('info'),
    title: 'Annonce',
    footer: 'n0mit GestionBot -Ext',
  },
  {
    id: 'confirmation',
    label: 'Confirmation',
    description: 'Met en avant une action réussie ou une validation.',
    tone: 'success',
    color: experienceColor('success'),
    title: 'Confirmation',
    footer: 'n0mit GestionBot -Ext',
  },
  {
    id: 'avertissement',
    label: 'Avertissement',
    description: 'Signale un point d’attention sans dramatiser.',
    tone: 'warn',
    color: experienceColor('warn'),
    title: 'Point d’attention',
    footer: 'n0mit GestionBot -Ext',
  },
  {
    id: 'incident',
    label: 'Incident',
    description: 'Cadre une erreur ou un incident technique.',
    tone: 'error',
    color: experienceColor('error'),
    title: 'Incident signalé',
    footer: 'n0mit GestionBot -Ext',
  },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function prepareText(value: unknown, max: number, multiline: boolean): { text: string; changed: boolean; truncated: boolean } {
  const raw = multiline ? cleanMultiline(value, 100000) : cleanSingleLine(value, 100000);
  const truncated = raw.length > max;
  const text = truncateExperienceText(defuseDiscordMentions(raw), max);
  const original = typeof value === 'string' ? value : '';
  return { text, changed: original !== text || truncated, truncated };
}

function normaliseEmbedColor(value: unknown): { color: number | null; issue: EmbedGuardIssue | null; changed: boolean } {
  if (value === null || value === undefined || value === '') return { color: null, issue: null, changed: false };
  if (typeof value === 'number' && Number.isFinite(value)) {
    const rounded = Math.round(value);
    if (rounded >= 0 && rounded <= 0xffffff) return { color: rounded, issue: null, changed: rounded !== value };
    return {
      color: null,
      issue: { code: 'invalid_color', severity: 'fixed', field: 'color', message: 'Couleur hors de la plage Discord 0x000000-0xFFFFFF.' },
      changed: true,
    };
  }
  if (typeof value === 'string') {
    const match = /^#?([0-9a-f]{6})$/i.exec(value.trim());
    if (match && match[1]) return { color: parseInt(match[1], 16), issue: null, changed: true };
  }
  return {
    color: null,
    issue: { code: 'invalid_color', severity: 'fixed', field: 'color', message: 'Couleur invalide : code hexadécimal à 6 chiffres attendu.' },
    changed: true,
  };
}

function normaliseTimestamp(value: unknown): { timestamp: string | null; issue: EmbedGuardIssue | null; changed: boolean } {
  if (value === null || value === undefined || value === '') return { timestamp: null, issue: null, changed: false };
  const time = value instanceof Date ? value.getTime() : typeof value === 'string' ? Date.parse(value) : NaN;
  if (!Number.isFinite(time)) {
    return {
      timestamp: null,
      issue: { code: 'invalid_timestamp', severity: 'fixed', field: 'timestamp', message: 'Horodatage invalide : date ISO attendue.' },
      changed: true,
    };
  }
  const timestamp = new Date(time).toISOString();
  return { timestamp, issue: null, changed: typeof value !== 'string' || value !== timestamp };
}

/** Nettoie, borne et sécurise un embed avant envoi : limites Discord, champs vides, couleurs et mentions. */
export function guardEmbed(input: RawEmbedInput | null | undefined): EmbedGuardResult {
  const source: RawEmbedInput = isRecord(input) ? (input as RawEmbedInput) : {};
  const issues: EmbedGuardIssue[] = [];
  let changed = false;

  const title = prepareText(source.title, EMBED_GUARD_LIMITS.title, false);
  if (title.truncated) issues.push({ code: 'title_truncated', severity: 'fixed', field: 'title', message: 'Titre tronqué à 256 caractères.' });
  changed = changed || title.changed;

  const description = prepareText(source.description, EMBED_GUARD_LIMITS.description, true);
  if (description.truncated) issues.push({ code: 'description_truncated', severity: 'fixed', field: 'description', message: 'Description tronquée à 4096 caractères.' });
  changed = changed || description.changed;

  const author = prepareText(source.author, EMBED_GUARD_LIMITS.author, false);
  if (author.truncated) issues.push({ code: 'author_truncated', severity: 'fixed', field: 'author', message: 'Auteur tronqué à 256 caractères.' });
  changed = changed || author.changed;

  const footer = prepareText(source.footer, EMBED_GUARD_LIMITS.footer, false);
  if (footer.truncated) issues.push({ code: 'footer_truncated', severity: 'fixed', field: 'footer', message: 'Pied de page tronqué à 2048 caractères.' });
  changed = changed || footer.changed;

  const colorResult = normaliseEmbedColor(source.color);
  if (colorResult.issue) issues.push(colorResult.issue);
  let color = colorResult.color;
  changed = changed || colorResult.changed;
  if (source.color === undefined && isExperienceTone(source.tone)) {
    color = experienceColor(source.tone);
  }

  const timestampResult = normaliseTimestamp(source.timestamp);
  if (timestampResult.issue) issues.push(timestampResult.issue);
  changed = changed || timestampResult.changed;

  const rawFields = Array.isArray(source.fields) ? source.fields : [];
  const fields: GuardedEmbedField[] = [];
  let fieldsLimitedReported = false;
  let emptyFields = 0;

  for (const rawField of rawFields) {
    if (!isRecord(rawField)) {
      emptyFields += 1;
      changed = true;
      continue;
    }
    if (fields.length >= EMBED_GUARD_LIMITS.fields) {
      if (!fieldsLimitedReported) {
        issues.push({ code: 'fields_limited', severity: 'fixed', field: 'fields', message: 'Embed limité à 25 champs.' });
        fieldsLimitedReported = true;
      }
      changed = true;
      continue;
    }
    const field = rawField as RawEmbedFieldInput;
    const name = prepareText(field.name, EMBED_GUARD_LIMITS.fieldName, false);
    const value = prepareText(field.value, EMBED_GUARD_LIMITS.fieldValue, true);
    if (!name.text || !value.text) {
      emptyFields += 1;
      changed = true;
      continue;
    }
    if (name.truncated) issues.push({ code: 'field_name_truncated', severity: 'fixed', field: 'fields', message: 'Nom de champ tronqué à 256 caractères.' });
    if (value.truncated) issues.push({ code: 'field_value_truncated', severity: 'fixed', field: 'fields', message: 'Valeur de champ tronquée à 1024 caractères.' });
    changed = changed || name.changed || value.changed;
    const inline = typeof field.inline === 'boolean' ? field.inline : false;
    if (field.inline !== undefined && typeof field.inline !== 'boolean') changed = true;
    fields.push({ name: name.text, value: value.text, inline });
  }
  if (emptyFields > 0) {
    issues.push({ code: 'empty_fields_removed', severity: 'fixed', field: 'fields', message: emptyFields + ' champ(s) vide(s) ou invalide(s) retiré(s).' });
  }

  const countCharacters = (desc: string): number => {
    let total = title.text.length + desc.length + author.text.length + footer.text.length;
    for (const field of fields) total += field.name.length + field.value.length;
    return total;
  };

  let finalDescription = description.text;
  let characterCount = countCharacters(finalDescription);
  if (characterCount > EMBED_GUARD_LIMITS.totalCharacters) {
    const excess = characterCount - EMBED_GUARD_LIMITS.totalCharacters;
    const nextMax = Math.max(0, finalDescription.length - excess);
    finalDescription = truncateExperienceText(finalDescription, nextMax);
    changed = true;
    issues.push({ code: 'total_characters_trimmed', severity: 'fixed', field: 'description', message: 'Contenu ajusté pour respecter la limite globale de 6000 caractères.' });
    characterCount = countCharacters(finalDescription);
  }
  if (characterCount > EMBED_GUARD_LIMITS.totalCharacters) {
    for (let index = fields.length - 1; index >= 0 && characterCount > EMBED_GUARD_LIMITS.totalCharacters; index -= 1) {
      const field = fields[index];
      if (!field) continue;
      const excess = characterCount - EMBED_GUARD_LIMITS.totalCharacters;
      if (field.value.length <= excess) {
        fields.splice(index, 1);
      } else {
        const nextMax = field.value.length - excess;
        fields[index] = { ...field, value: truncateExperienceText(field.value, nextMax) };
      }
      characterCount = countCharacters(finalDescription);
    }
  }

  const embed: GuardedEmbed = {
    title: title.text,
    description: finalDescription,
    color,
    author: author.text,
    footer: footer.text,
    fields,
    timestamp: timestampResult.timestamp,
  };
  const ok = Boolean(embed.title || embed.description || embed.fields.length > 0);
  if (!ok) issues.push({ code: 'embed_empty', severity: 'error', message: 'Embed vide : ajoute un titre, une description ou un champ.' });
  return { ok, embed, issues, changed: changed || finalDescription !== description.text, characterCount };
}

export function getEmbedPreset(id: string): EmbedPreset | undefined {
  return EMBED_PRESETS.find((preset) => preset.id === id);
}

export function applyEmbedPreset(id: string, input: RawEmbedInput = {}): EmbedGuardResult {
  const preset = getEmbedPreset(id);
  if (!preset) return guardEmbed(input);
  return guardEmbed({
    ...input,
    title: input.title === undefined ? preset.title : input.title,
    footer: input.footer === undefined ? preset.footer : input.footer,
    color: input.color === undefined ? preset.color : input.color,
    tone: input.tone ?? preset.tone,
  });
}
