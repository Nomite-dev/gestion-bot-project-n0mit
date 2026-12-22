/**
 * V2-84 - qualité réelle du deuxième lot de commandes historiques.
 * Helpers purs, bornés et testables : sanctions récentes, mots interdits,
 * tickets ouverts et résolution d'un ticket à fermer.
 */
import type { EmbedSpec } from './commands';
import { clipActionText, successEmbed } from './action-feedback';
import { formatSanctionDate } from './command-quality';

export const RECENT_SANCTIONS_LIMIT = 15;
export const OPEN_TICKETS_LIMIT = 10;
export const FORBIDDEN_WORDS_MAX = 200;
const FIELD_MAX = 900;

export interface RecentSanctionLike {
  userId?: unknown;
  type?: unknown;
  reason?: unknown;
  caseNumber?: unknown;
  createdAt?: unknown;
}

function boundedTotal(total: unknown, fallback: number): number {
  return typeof total === 'number' && Number.isFinite(total) && total >= 0 ? Math.trunc(total) : fallback;
}

function discordId(value: unknown): string {
  if (typeof value === 'string') return value.trim().slice(0, 32);
  if (typeof value === 'number' && Number.isFinite(value)) return String(Math.trunc(value)).slice(0, 32);
  return '';
}

function mentionOr(value: unknown, fallback: string): string {
  const id = discordId(value);
  return id ? '<@' + id + '>' : fallback;
}

/** Dernières sanctions du serveur : total réel, 15 lignes maximum, valeurs bornées. */
export function buildRecentSanctionsEmbed(rows: RecentSanctionLike[], total: number): EmbedSpec {
  const list = Array.isArray(rows) ? rows.slice(0, RECENT_SANCTIONS_LIMIT) : [];
  const safeTotal = Math.max(boundedTotal(total, list.length), list.length);
  const fields: Array<{ name: string; value: string; inline?: boolean }> = [
    { name: 'Total', value: String(safeTotal), inline: true },
  ];
  list.forEach((row) => {
    const caseNumber = typeof row.caseNumber === 'number' && Number.isFinite(row.caseNumber) && row.caseNumber > 0
      ? Math.trunc(row.caseNumber)
      : null;
    const type = clipActionText(row.type ?? 'sanction', 40) || 'sanction';
    const date = formatSanctionDate(row.createdAt);
    const reason = row.reason ? '\n' + clipActionText(row.reason, 500) : '';
    fields.push({
      name: clipActionText('Cas #' + (caseNumber ?? '?'), 120),
      value: clipActionText(type + ' · ' + mentionOr(row.userId, 'membre inconnu') + ' · ' + date + reason, FIELD_MAX),
      inline: false,
    });
  });
  const shown = list.length;
  return {
    title: 'Sanctions récentes',
    description: safeTotal === 0 && shown === 0
      ? 'Aucune sanction enregistrée.'
      : safeTotal > shown
        ? safeTotal + ' sanctions enregistrées ; ' + shown + ' dernières affichées.'
        : 'Dernières sanctions enregistrées sur ce serveur.',
    fields: fields.slice(0, RECENT_SANCTIONS_LIMIT + 1),
    footer: '15 dernières sanctions maximum',
  };
}

/** Nettoie et déduplique les mots interdits stockés dans les réglages automod. */
export function normalizeForbiddenWords(settings: unknown): string[] {
  if (!settings || typeof settings !== 'object' || !('words' in settings)) return [];
  const raw = (settings as { words?: unknown }).words;
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const cleaned = clipActionText(item.replace(/\s+/g, ' '), 80);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= FORBIDDEN_WORDS_MAX) break;
  }
  return out;
}

function joinWithin(words: string[], max: number): { text: string; shown: number } {
  let text = '';
  let shown = 0;
  for (const word of words) {
    const sep = text ? ', ' : '';
    if (text.length + sep.length + word.length > max) break;
    text += sep + word;
    shown++;
  }
  return { text, shown };
}

/** Liste des mots interdits bornée à 900 caractères, avec total et reliquat explicite. */
export function buildForbiddenWordsEmbed(settings: unknown): EmbedSpec {
  const words = normalizeForbiddenWords(settings);
  if (!words.length) {
    return {
      ...successEmbed('Mots interdits', 'Aucun mot interdit configuré.', [{ name: 'Total', value: '0', inline: true }]),
      footer: 'n0mit GestionBot -Ext · automod',
    };
  }
  const joined = joinWithin(words, 780);
  const remaining = words.length - joined.shown;
  const listValue = clipActionText(joined.text + (remaining > 0 ? '\n… et ' + remaining + ' autre(s) mot(s) non affiché(s).' : ''), FIELD_MAX);
  return {
    ...successEmbed('Mots interdits', words.length + ' mot(s) interdit(s) configuré(s).', [
      { name: 'Total', value: String(words.length), inline: true },
      { name: 'Liste', value: listValue, inline: false },
    ]),
    footer: 'n0mit GestionBot -Ext · automod',
  };
}

export interface OpenTicketLike {
  id?: unknown;
  channelId?: unknown;
  userId?: unknown;
  subject?: unknown;
}

/** Tickets ouverts : total réel, 10 tickets maximum, salon et sujet bornés. */
export function buildOpenTicketsEmbed(rows: OpenTicketLike[], total: number, prefix = '!'): EmbedSpec {
  const list = Array.isArray(rows) ? rows.slice(0, OPEN_TICKETS_LIMIT) : [];
  const safeTotal = Math.max(boundedTotal(total, list.length), list.length);
  const fields: Array<{ name: string; value: string; inline?: boolean }> = [
    { name: 'Total', value: String(safeTotal), inline: true },
  ];
  const p = clipActionText(prefix || '!', 10) || '!';
  if (!list.length) {
    fields.push({ name: 'Ouvrir', value: clipActionText(p + 'ticket', 120), inline: true });
  } else {
    list.forEach((row, i) => {
      const channelId = discordId(row.channelId);
      const channel = channelId ? '<#' + channelId + '>' : 'salon inconnu';
      const who = mentionOr(row.userId, 'membre inconnu');
      const subject = row.subject ? '\nSujet : ' + clipActionText(row.subject, 160) : '';
      fields.push({
        name: 'Ticket ' + (i + 1),
        value: clipActionText(channel + ' · ' + who + subject, FIELD_MAX),
        inline: false,
      });
    });
  }
  const shown = list.length;
  const description = safeTotal === 0 && shown === 0
    ? 'Aucun ticket ouvert.'
    : safeTotal > shown
      ? safeTotal + ' ticket(s) ouvert(s) ; ' + shown + ' affiché(s).'
      : safeTotal + ' ticket(s) ouvert(s) sur ce serveur.';
  return {
    title: 'Tickets ouverts',
    description,
    fields: fields.slice(0, OPEN_TICKETS_LIMIT + 2),
    footer: '10 derniers tickets maximum',
  };
}

export interface OpenTicketChoice {
  id?: unknown;
  channelId?: unknown;
}

export type TicketMatch<T extends OpenTicketChoice> =
  | { ok: true; ticket: T }
  | { ok: false; reason: 'not_found' | 'ambiguous' };

/** Retrouve un ticket ouvert unique par identifiant, suffixe ou mention de salon. */
export function matchOpenTicket<T extends OpenTicketChoice>(rows: T[], wanted: string): TicketMatch<T> {
  const raw = String(wanted ?? '').trim();
  if (!raw) return { ok: false, reason: 'not_found' };
  const clean = raw.replace(/^#/, '').toLowerCase();
  const channelWanted = raw.replace(/[<#>]/g, '').toLowerCase();
  const hits = (Array.isArray(rows) ? rows : []).filter((row) => {
    const id = String(row.id ?? '').toLowerCase();
    const channelId = String(row.channelId ?? '').toLowerCase();
    return (!!clean && (id === clean || id.endsWith(clean))) || (!!channelWanted && channelId === channelWanted);
  });
  if (hits.length === 1) return { ok: true, ticket: hits[0] as T };
  return { ok: false, reason: hits.length > 1 ? 'ambiguous' : 'not_found' };
}
