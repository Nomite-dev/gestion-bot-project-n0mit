export const STARBOARD_MAX_ENTRIES = 300;
export const STARBOARD_DEFAULT_EMOJI = '⭐';
export const STARBOARD_DEFAULT_THRESHOLD = 3;

export interface StarboardEntry {
  messageId: string;
  channelId: string;
  authorId: string;
  starboardMessageId?: string | null;
  stars: number;
  updatedAt: number;
}

export function normalizeStarboardEmoji(raw: unknown): string {
  const value = String(raw ?? '').trim();
  if (!value) return STARBOARD_DEFAULT_EMOJI;
  return Array.from(value).slice(0, 8).join('');
}

export function normalizeStarboardThreshold(raw: unknown): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return STARBOARD_DEFAULT_THRESHOLD;
  return Math.min(20, Math.max(1, Math.floor(num)));
}

/** Compte les étoiles utiles : ni bots, ni auto-étoiles, ni doublons. */
export function qualifiedStarUserIds(users: ReadonlyArray<{ id: string; bot?: boolean }>, authorId: string): string[] {
  const ids = new Set<string>();
  for (const user of users) {
    if (!user?.id || user.bot) continue;
    if (user.id === authorId) continue;
    ids.add(user.id);
  }
  return [...ids];
}

export interface StarboardUpdatePlan {
  entries: StarboardEntry[];
  action: 'post' | 'update' | 'remove' | 'none';
  entry?: StarboardEntry;
}

/** Décide l'action starboard à partir du nombre d'étoiles et des entrées bornées. */
export function planStarboardUpdate(
  entries: readonly StarboardEntry[],
  input: { messageId: string; channelId: string; authorId: string; stars: number; threshold: number; now: number; starboardMessageId?: string | null },
): StarboardUpdatePlan {
  const stars = Math.max(0, Math.floor(Number(input.stars) || 0));
  const threshold = normalizeStarboardThreshold(input.threshold);
  const existing = entries.find((e) => e.messageId === input.messageId);
  if (stars >= threshold) {
    const entry: StarboardEntry = {
      messageId: input.messageId,
      channelId: input.channelId,
      authorId: input.authorId,
      starboardMessageId: input.starboardMessageId ?? existing?.starboardMessageId ?? null,
      stars,
      updatedAt: input.now,
    };
    const others = entries.filter((e) => e.messageId !== input.messageId);
    const next = [...others, entry].sort((a, b) => a.updatedAt - b.updatedAt).slice(-STARBOARD_MAX_ENTRIES);
    return { entries: next, action: entry.starboardMessageId ? 'update' : 'post', entry };
  }
  if (existing?.starboardMessageId) {
    const entry: StarboardEntry = { ...existing, stars, updatedAt: input.now };
    return { entries: entries.filter((e) => e.messageId !== input.messageId), action: 'remove', entry };
  }
  return { entries: [...entries], action: 'none' };
}

export function setStarboardMessageId(entries: readonly StarboardEntry[], messageId: string, starboardMessageId: string, now: number): StarboardEntry[] {
  return entries.map((e) => (e.messageId === messageId ? { ...e, starboardMessageId, updatedAt: now } : e));
}
