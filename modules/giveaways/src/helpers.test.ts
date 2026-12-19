import { describe, expect, it } from 'vitest';
import { chooseWinners, giveawayEndsAt, normalizePrize, parseDurationMinutes, timeLeftLabel } from './helpers';

describe('module giveaways — fonctions pures', () => {
  it('valide le lot', () => {
    expect(normalizePrize('  Nitro   Gaming  ')).toEqual({ ok: true, value: 'Nitro Gaming' });
    expect(normalizePrize('x').ok).toBe(false);
    expect(normalizePrize('x'.repeat(121)).ok).toBe(false);
  });
  it('lit les durées courtes', () => {
    expect(parseDurationMinutes('30m')).toBe(30);
    expect(parseDurationMinutes('2h')).toBe(120);
    expect(parseDurationMinutes('1j')).toBe(1440);
    expect(parseDurationMinutes('0m')).toBeNull();
    expect(parseDurationMinutes('abc')).toBeNull();
  });
  it('calcule la date de fin', () => {
    expect(giveawayEndsAt(0, 60)).toBe('1970-01-01T01:00:00.000Z');
  });
  it('choisit des gagnants uniques sans dépasser les participants', () => {
    const winners = chooseWinners(['a', 'b', 'a', 'c'], 2, () => 0);
    expect(winners).toEqual(['a', 'b']);
    expect(chooseWinners(['a'], 5, () => 0)).toEqual(['a']);
    expect(chooseWinners([], 3)).toEqual([]);
  });
  it('affiche le temps restant', () => {
    const now = Date.parse('2026-01-01T00:00:00Z');
    expect(timeLeftLabel('2026-01-01T02:30:00Z', now)).toBe('2h 30min');
    expect(timeLeftLabel('2025-12-31T20:00:00Z', now)).toBe('terminé');
  });
});
