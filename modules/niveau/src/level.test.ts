import { describe, expect, it } from 'vitest';
import { formatLevelProgress, levelFromXp, levelProgress, rankLevels, xpForLevel } from './level';

describe('module niveau — calcul XP, paliers et classement', () => {
  it('calcule les paliers et le niveau depuis l’XP', () => {
    expect(xpForLevel(1)).toBe(0);
    expect(xpForLevel(2)).toBe(100);
    expect(xpForLevel(3)).toBe(300);
    expect(levelFromXp(0)).toBe(1);
    expect(levelFromXp(99)).toBe(1);
    expect(levelFromXp(100)).toBe(2);
    expect(levelFromXp(299)).toBe(2);
    expect(levelFromXp(300)).toBe(3);
    expect(levelFromXp(-50)).toBe(1);
  });

  it('calcule la progression et les pourcentages bornés', () => {
    const p = levelProgress(150);
    expect(p).toMatchObject({ level: 2, currentLevelXp: 100, nextLevelXp: 300, xpIntoLevel: 50, xpNeeded: 150, percent: 25 });
    expect(levelProgress(0).percent).toBe(0);
    expect(levelProgress(1000).percent).toBeGreaterThanOrEqual(0);
    expect(formatLevelProgress('42', 150)).toContain('niveau 2');
  });

  it('trie le classement et gère les ex æquo par identifiant', () => {
    const ranked = rankLevels([{ userId: 'b', xp: 300 }, { userId: 'a', xp: 300 }, { userId: 'c', xp: 50 }]);
    expect(ranked.map((r) => [r.rank, r.userId, r.level])).toEqual([[1, 'a', 3], [2, 'b', 3], [3, 'c', 1]]);
  });
});
