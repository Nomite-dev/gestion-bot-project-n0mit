import { chooseWinners } from './helpers';

export const GIVEAWAY_JOIN_PREFIX = 'giveaway:join:';
export const GIVEAWAY_REROLL_PREFIX = 'giveaway:reroll:';

export function giveawayJoinId(id: string): string { return GIVEAWAY_JOIN_PREFIX + id; }
export function giveawayRerollId(id: string): string { return GIVEAWAY_REROLL_PREFIX + id; }
export function parseGiveawayId(customId: string, prefix: string): string | null {
  if (!customId.startsWith(prefix)) return null;
  const id = customId.slice(prefix.length).trim();
  return /^\d{5,30}$/.test(id) ? id : null;
}
export function normalizeEntries(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.map((v) => String(v)).filter((v) => /^\d{5,30}$/.test(v)))];
}
export function normalizeWinnerIds(raw: unknown): string[] {
  return normalizeEntries(raw);
}
export function addEntry(raw: unknown, userId: string): { added: boolean; entries: string[] } {
  const entries = normalizeEntries(raw);
  if (!/^\d{5,30}$/.test(userId)) return { added: false, entries };
  if (entries.includes(userId)) return { added: false, entries };
  entries.push(userId);
  return { added: true, entries };
}
export function pickPersistedWinners(raw: unknown, count: number, rng: () => number = Math.random): string[] {
  return chooseWinners(normalizeEntries(raw), count, rng);
}
