/** Fonctions pures du module suggestions. */

export type SuggestionStatus = 'open' | 'in_progress' | 'accepted' | 'rejected';

export const SUGGESTION_COOLDOWN_MS = 10 * 60_000;
export const SUGGESTION_DUPLICATE_WINDOW_MS = 24 * 60 * 60_000;

export function normalizeSuggestionContent(raw: string | null | undefined): { ok: true; value: string } | { ok: false; message: string } {
  const value = String(raw ?? '').trim().replace(/\r\n/g, '\n');
  if (value.length < 5) return { ok: false, message: 'La suggestion doit contenir au moins 5 caractères.' };
  if (value.length > 1000) return { ok: false, message: 'La suggestion ne peut pas dépasser 1000 caractères.' };
  return { ok: true, value };
}

export function suggestionTitle(id: string): string {
  return `Suggestion #${id.slice(-4).toUpperCase()}`;
}

export function suggestionFooter(authorId: string, anonymous: boolean): string {
  return anonymous ? 'Auteur anonyme' : `Proposé par <@${authorId}>`;
}

export function suggestionStatusLabel(status: string): string {
  if (status === 'accepted') return 'acceptée';
  if (status === 'rejected') return 'refusée';
  if (status === 'in_progress') return 'en cours';
  if (status === 'open') return 'ouverte';
  return status;
}

export function suggestionColor(status: string): number {
  if (status === 'accepted') return 0x2ecc71;
  if (status === 'rejected') return 0xe74c3c;
  if (status === 'in_progress') return 0xf39c12;
  return 0x5865f2;
}

export function matchSuggestionBySuffix<T extends { id: string }>(items: readonly T[], suffix: string): T | null {
  const clean = suffix.trim().toLowerCase();
  if (!clean) return null;
  return items.find((item) => item.id.toLowerCase().endsWith(clean)) ?? null;
}

export function decisionFromChoice(choice: string): SuggestionStatus | null {
  if (choice === 'acceptee') return 'accepted';
  if (choice === 'refusee') return 'rejected';
  if (choice === 'en-cours') return 'in_progress';
  if (choice === 'ouverte') return 'open';
  return null;
}

export function normalizeSuggestionComment(raw: string | null | undefined): { ok: true; value: string } | { ok: false; message: string } {
  const value = String(raw ?? '').trim().replace(/\r\n/g, '\n');
  if (value.length < 3) return { ok: false, message: 'Le commentaire doit contenir au moins 3 caractères.' };
  if (value.length > 300) return { ok: false, message: 'Le commentaire ne peut pas dépasser 300 caractères.' };
  return { ok: true, value };
}

export interface SuggestionHistoryItem {
  authorId: string;
  content: string;
  createdAt: Date | string | number;
}

function timeValue(value: Date | string | number): number {
  const time = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(time) ? time : 0;
}

function comparableContent(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function suggestionAntiFarmDecision(input: {
  authorId: string;
  content: string;
  existing: readonly SuggestionHistoryItem[];
  now?: number;
}): { allowed: true } | { allowed: false; reason: 'cooldown' | 'duplicate'; message: string } {
  const now = input.now ?? Date.now();
  const own = input.existing
    .filter((item) => item.authorId === input.authorId)
    .map((item) => ({ ...item, at: timeValue(item.createdAt) }))
    .filter((item) => item.at > 0 && item.at <= now);
  const comparable = comparableContent(input.content);
  if (own.some((item) => now - item.at < SUGGESTION_DUPLICATE_WINDOW_MS && comparableContent(item.content) === comparable)) {
    return { allowed: false, reason: 'duplicate', message: 'Une suggestion identique a déjà été publiée récemment. Modifie-la ou attends avant de la renvoyer.' };
  }
  if (own.some((item) => now - item.at < SUGGESTION_COOLDOWN_MS)) {
    return { allowed: false, reason: 'cooldown', message: 'Tu as déjà publié une suggestion récemment. Patiente quelques minutes avant d’en proposer une nouvelle.' };
  }
  return { allowed: true };
}
