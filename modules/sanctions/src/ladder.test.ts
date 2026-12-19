import { describe, expect, it } from 'vitest';
import { DEFAULT_LADDER, describeStep, findByShortId, formatMinutes, normalizeLadder, removeStep, shortId, stepFor, upsertStep } from './ladder';

describe('stepFor', () => {
  it('ne déclenche que sur un seuil exact', () => {
    expect(stepFor(DEFAULT_LADDER, 2)).toEqual(null);
    expect(stepFor(DEFAULT_LADDER, 3)?.action).toBe('timeout');
    expect(stepFor(DEFAULT_LADDER, 4)).toEqual(null);
    expect(stepFor(DEFAULT_LADDER, 5)?.action).toBe('kick');
    expect(stepFor(DEFAULT_LADDER, 7)?.action).toBe('ban');
    expect(stepFor(DEFAULT_LADDER, 8)).toEqual(null);
  });
  it('ne fait rien avec une échelle vide', () => {
    expect(stepFor([], 3)).toEqual(null);
  });
});

describe('normalizeLadder', () => {
  it('trie les paliers et garde le dernier par seuil', () => {
    const out = normalizeLadder([
      { warns: 5, action: 'kick' },
      { warns: 3, action: 'timeout', minutes: 10 },
      { warns: 5, action: 'ban' },
    ]);
    expect(out.map((s) => s.warns)).toEqual([3, 5]);
    expect(out[1]?.action).toBe('ban');
  });
  it('borne la durée et écarte les seuils invalides', () => {
    const out = normalizeLadder([
      { warns: 0, action: 'ban' },
      { warns: 2, action: 'timeout', minutes: 999999 },
      { warns: 4, action: 'timeout', minutes: -5 },
    ]);
    expect(out.length).toBe(2);
    expect(out[0]?.minutes).toBe(40320);
    expect(out[1]?.minutes).toBe(1);
  });
  it('par défaut, une exclusion dure une heure', () => {
    expect(normalizeLadder([{ warns: 2, action: 'timeout' }])[0]?.minutes).toBe(60);
  });
});

describe('upsertStep et removeStep', () => {
  it('remplace un palier existant', () => {
    const out = upsertStep(DEFAULT_LADDER, { warns: 3, action: 'kick' });
    expect(out.find((s) => s.warns === 3)?.action).toBe('kick');
    expect(out.length).toBe(3);
  });
  it('ajoute puis retire', () => {
    const added = upsertStep(DEFAULT_LADDER, { warns: 10, action: 'ban' });
    expect(added.length).toBe(4);
    expect(removeStep(added, 10).length).toBe(3);
  });
});

describe('affichage', () => {
  it('décrit un palier', () => {
    expect(describeStep({ warns: 3, action: 'timeout', minutes: 90 })).toBe('3 avertissements → exclusion temporaire de 90 min');
    expect(describeStep({ warns: 7, action: 'ban' })).toBe('7 avertissements → bannissement');
  });
  it('formate les durées', () => {
    expect(formatMinutes(30)).toBe('30 min');
    expect(formatMinutes(120)).toBe('2 h');
    expect(formatMinutes(2880)).toBe('2 j');
  });
});

describe('identifiants courts', () => {
  const rows = [{ id: 'cm1abc123def' }, { id: 'cm1xyz987ghi' }];
  it('prend les 6 derniers caractères', () => {
    expect(shortId('cm1abc123def')).toBe('123def');
  });
  it('retrouve une sanction unique', () => {
    expect(findByShortId(rows, '123def')?.id).toBe('cm1abc123def');
    expect(findByShortId(rows, '`987GHI`')?.id).toBe('cm1xyz987ghi');
  });
  it('refuse un identifiant trop court, absent ou ambigu', () => {
    expect(findByShortId(rows, 'ef')).toEqual(null);
    expect(findByShortId(rows, 'zzzzzz')).toEqual(null);
    expect(findByShortId([{ id: 'a123456' }, { id: 'b123456' }], '123456')).toEqual(null);
  });
});
