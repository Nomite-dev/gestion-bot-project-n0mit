/**
 * V2-82 - retours d'action Discord bornes et exploitables.
 * Transforme les echecs Discord en embeds clairs (permissions, hierarchie, cible)
 * sans exposer de message brut ni de secret.
 */
import type { EmbedSpec } from './commands';
import { appEmojiPrefix } from './app-emoji-views';

const MAX_TITLE = 100;
const MAX_DESCRIPTION = 900;
const MAX_FIELD_VALUE = 900;
const MAX_FIELDS = 8;

export type ActionAttempt<T> =
  | { ok: true; value: T }
  | { ok: false; error: unknown };

export function clipActionText(value: unknown, max: number): string {
  const text = typeof value === 'string' ? value.trim() : value === null || value === undefined ? '' : String(value).trim();
  if (text.length <= max) return text;
  return text.slice(0, Math.max(0, max - 1)) + '…';
}

export function discordErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'number' && Number.isFinite(code)) return String(code);
    if (typeof code === 'string' && /^\d{3,6}$/.test(code.trim())) return code.trim();
  }
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const match = message.match(/(?:code\s*[:=]?\s*|\(\s*)(\d{3,6})\)?/i);
  return match?.[1] ?? '';
}

export function describeDiscordFailure(error: unknown, _action = 'action'): string {
  const code = discordErrorCode(error);
  const message = (error instanceof Error ? error.message : typeof error === 'string' ? error : '').toLowerCase();
  if (code === '50013' || message.includes('missing permissions')) {
    return 'Permissions insuffisantes : verifie les droits du bot et sa position dans la hierarchie des roles.';
  }
  if (code === '50007' || message.includes('cannot execute action on a')) {
    return 'Hierarchie insuffisante : le role du bot doit etre au-dessus du membre ou du role cible.';
  }
  if (code === '10007' || message.includes('unknown member')) return 'Membre introuvable sur ce serveur.';
  if (code === '10003' || message.includes('unknown channel')) return 'Salon introuvable ou deja supprime.';
  if (code === '10013' || message.includes('unknown user')) return 'Utilisateur introuvable.';
  if (code === '10008' || message.includes('unknown message')) return 'Message introuvable.';
  if (code === '50034' || message.includes('under 14 days') || message.includes('bulk delete')) return 'Messages trop anciens : Discord ne supprime en masse que les messages de moins de 14 jours.';
  if (code === '50035' || message.includes('invalid form body')) return 'Parametres invalides : verifie le nom, la duree ou le salon.';
  if (code === '429' || message.includes('rate limit')) return 'Discord limite temporairement les requetes : reessaie dans quelques secondes.';
  if (message.includes('timeout') || message.includes('timed out')) return 'Discord n a pas repondu a temps : reessaie.';
  return 'Action Discord refusee' + (code ? ' (code ' + code + ')' : '') + ' : verifie les permissions et la cible.';
}

export async function attemptDiscordAction<T>(operation: () => Promise<T>): Promise<ActionAttempt<T>> {
  try {
    return { ok: true, value: await operation() };
  } catch (error) {
    return { ok: false, error };
  }
}

export function failureEmbed(title: string, error: unknown, options: { action?: string; target?: string } = {}): EmbedSpec {
  const reason = describeDiscordFailure(error, options.action);
  const target = options.target ? ' Cible : ' + clipActionText(options.target, 120) + '.' : '';
  return {
    title: clipActionText(appEmojiPrefix('moderation') + (title || 'Action impossible'), MAX_TITLE),
    description: clipActionText(reason + target, MAX_DESCRIPTION),
    footer: 'n0mit GestionBot -Ext',
  };
}

export function successEmbed(
  title: string,
  description: string,
  fields?: Array<{ name: string; value: string; inline?: boolean }>,
): EmbedSpec {
  const safeFields = (fields ?? []).slice(0, MAX_FIELDS).map((field) => ({
    name: clipActionText(field.name, 120) || 'Detail',
    value: clipActionText(field.value, MAX_FIELD_VALUE) || '-',
    inline: field.inline === true,
  }));
  return {
    title: clipActionText(appEmojiPrefix('general') + (title || 'Action effectuee'), MAX_TITLE),
    description: clipActionText(description, MAX_DESCRIPTION),
    ...(safeFields.length ? { fields: safeFields } : {}),
    footer: 'n0mit GestionBot -Ext',
  };
}
