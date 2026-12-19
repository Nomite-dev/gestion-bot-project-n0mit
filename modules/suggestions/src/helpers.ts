/** Fonctions pures du module suggestions. */

export type SuggestionStatus = 'open' | 'accepted' | 'rejected';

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
  if (status === 'open') return 'ouverte';
  return status;
}

export function suggestionColor(status: string): number {
  if (status === 'accepted') return 0x2ecc71;
  if (status === 'rejected') return 0xe74c3c;
  return 0x5865f2;
}

export function matchSuggestionBySuffix<T extends { id: string }>(items: readonly T[], suffix: string): T | null {
  const clean = suffix.trim().toLowerCase();
  if (!clean) return null;
  return items.find((item) => item.id.toLowerCase().endsWith(clean)) ?? null;
}

export function decisionFromChoice(choice: string): 'accepted' | 'rejected' | null {
  if (choice === 'acceptee') return 'accepted';
  if (choice === 'refusee') return 'rejected';
  return null;
}
