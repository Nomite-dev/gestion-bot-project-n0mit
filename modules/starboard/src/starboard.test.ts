import { describe, expect, it } from 'vitest';
import {
  normalizeStarboardEmoji,
  normalizeStarboardThreshold,
  planStarboardUpdate,
  qualifiedStarUserIds,
  setStarboardMessageId,
  STARBOARD_DEFAULT_THRESHOLD,
  STARBOARD_DEFAULT_EMOJI,
  STARBOARD_MAX_ENTRIES,
  type StarboardEntry,
} from './core';

describe('V2-62 — module starboard', () => {
  it('normalise l’emoji et borne le seuil', () => {
    expect(normalizeStarboardEmoji('')).toBe(STARBOARD_DEFAULT_EMOJI);
    expect(normalizeStarboardEmoji(' ⭐ ')).toBe('⭐');
    expect(normalizeStarboardThreshold(0)).toBe(1);
    expect(normalizeStarboardThreshold(999)).toBe(20);
    expect(normalizeStarboardThreshold('x')).toBe(STARBOARD_DEFAULT_THRESHOLD);
  });

  it('exclut les bots, l’auteur et les doublons du comptage', () => {
    const users = [
      { id: 'a', bot: false }, { id: 'a', bot: false }, { id: 'autor', bot: false }, { id: 'bot', bot: true }, { id: 'b', bot: false },
    ];
    expect(qualifiedStarUserIds(users, 'autor')).toEqual(['a', 'b']);
  });

  it('publie au seuil puis met à jour, sans action sous le seuil', () => {
    const base = { messageId: 'm1', channelId: 'c1', authorId: 'u1', now: 100 };
    const below = planStarboardUpdate([], { ...base, stars: 2, threshold: 3 });
    expect(below.action).toBe('none');
    const post = planStarboardUpdate([], { ...base, stars: 3, threshold: 3 });
    expect(post.action).toBe('post');
    expect(post.entry).toMatchObject({ messageId: 'm1', stars: 3, starboardMessageId: null });
    const withId = setStarboardMessageId(post.entries, 'm1', 'sb1', 110);
    const update = planStarboardUpdate(withId, { ...base, stars: 5, threshold: 3, now: 120 });
    expect(update.action).toBe('update');
    expect(update.entry).toMatchObject({ stars: 5, starboardMessageId: 'sb1' });
  });

  it('retire le message starboard quand les étoiles repassent sous le seuil', () => {
    const entries: StarboardEntry[] = [{ messageId: 'm1', channelId: 'c1', authorId: 'u1', starboardMessageId: 'sb1', stars: 4, updatedAt: 100 }];
    const out = planStarboardUpdate(entries, { messageId: 'm1', channelId: 'c1', authorId: 'u1', stars: 1, threshold: 3, now: 200 });
    expect(out.action).toBe('remove');
    expect(out.entry?.starboardMessageId).toBe('sb1');
    expect(out.entries).toEqual([]);
  });

  it('borne la réserve d’entrées à 300 messages', () => {
    let entries: StarboardEntry[] = [];
    for (let i = 0; i < STARBOARD_MAX_ENTRIES + 5; i += 1) {
      entries = planStarboardUpdate(entries, { messageId: 'm' + i, channelId: 'c', authorId: 'u', stars: 3, threshold: 3, now: i, starboardMessageId: 'sb' + i }).entries;
    }
    expect(entries).toHaveLength(STARBOARD_MAX_ENTRIES);
    expect(entries[0]!.messageId).toBe('m5');
  });
});
