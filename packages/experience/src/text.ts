/** Utilitaires texte purs pour les gabarits et embeds Discord. */
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function truncateExperienceText(value: string, max: number): string {
  const limit = Number.isFinite(max) ? Math.max(0, Math.floor(max)) : 0;
  if (limit === 0) return '';
  if (value.length <= limit) return value;
  if (limit === 1) return value.slice(0, 1);
  return value.slice(0, limit - 1) + '…';
}

export function cleanSingleLine(value: unknown, max: number = 256): string {
  const raw = typeof value === 'string'
    ? value
    : typeof value === 'number' || typeof value === 'boolean'
      ? String(value)
      : '';
  const clean = raw
    .replace(/\r\n?/g, '\n')
    .replace(CONTROL_CHARS, '')
    .replace(/\s+/g, ' ')
    .trim();
  return truncateExperienceText(clean, max);
}

export function cleanMultiline(value: unknown, max: number = 4096): string {
  const raw = typeof value === 'string'
    ? value
    : typeof value === 'number' || typeof value === 'boolean'
      ? String(value)
      : '';
  const clean = raw
    .replace(/\r\n?/g, '\n')
    .replace(CONTROL_CHARS, '')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .trim();
  return truncateExperienceText(clean, max);
}

export function defuseDiscordMentions(value: string): string {
  return value.replace(/@(everyone|here)(?![\w])/gi, (_match: string, word: string) => '@\u200b' + word.toLowerCase());
}

export function sanitiseTemplateValue(value: unknown, max: number = 300): string {
  return defuseDiscordMentions(cleanSingleLine(value, max));
}

export function renderExperienceTemplate(template: string, values: Record<string, unknown>): string {
  const rendered = template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_match: string, key: string) => {
    const raw = Object.prototype.hasOwnProperty.call(values, key) ? values[key] : '';
    return sanitiseTemplateValue(raw, 300);
  });
  return defuseDiscordMentions(rendered);
}
