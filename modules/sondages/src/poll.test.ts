import { describe, expect, it } from 'vitest';
import { MAX_OPTIONS, parseDuration, parseOptions, percentages, remaining, tally } from './poll';

describe('module sondages — calcul des votes et durées', () => {
  it('parse les options et borne à 10', () => {
    expect(parseOptions(' Oui | Non ; Peut-être ')).toEqual(['Oui', 'Non', 'Peut-être']);
    expect(parseOptions(Array.from({ length: 12 }, (_, i) => 'option ' + i).join('|'))).toHaveLength(MAX_OPTIONS);
  });

  it('calcule la durée et le temps restant', () => {
    expect(parseDuration(2, 1000)).toBe(1000 + 2 * 3_600_000);
    expect(parseDuration(999, 0)).toBe(168 * 3_600_000);
    expect(parseDuration(null, 0)).toBe(24 * 3_600_000);
    expect(remaining(0, 0)).toBe('terminé');
    expect(remaining(3_600_000 + 120_000, 0)).toBe('1 h 2 min');
    expect(remaining(120_000, 0)).toBe('2 min');
  });

  it('dépouille les votes et calcule les pourcentages', () => {
    expect(tally([2, 0, -3, 2])).toEqual({ counts: [2, 0, 0, 2], total: 4 });
    expect(percentages([2, 0, 2])).toEqual([50, 0, 50]);
    expect(percentages([0, 0])).toEqual([0, 0]);
  });
});
