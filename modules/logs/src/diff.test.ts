import { describe, expect, it } from 'vitest';
import { change, clip, diffSets, isEmptyDiff, voiceMove } from './diff';

describe('diffSets', () => {
  it('repère les ajouts et les retraits', () => {
    const d = diffSets(['a', 'b'], ['b', 'c']);
    expect(d.added).toEqual(['c']);
    expect(d.removed).toEqual(['a']);
  });
  it('détecte l’absence de changement', () => {
    expect(isEmptyDiff(diffSets(['a'], ['a']))).toBe(true);
    expect(isEmptyDiff(diffSets([], ['a']))).toBe(false);
  });
});

describe('clip', () => {
  it('garde un texte court tel quel', () => {
    expect(clip('salut')).toBe('salut');
  });
  it('coupe un texte long avec une ellipse', () => {
    const out = clip('x'.repeat(500), 10);
    expect(out.length).toBe(10);
    expect(out.endsWith('…')).toBe(true);
  });
  it('remplace le vide par un repère lisible', () => {
    expect(clip('   ')).toBe('(vide)');
    expect(clip(null)).toBe('(vide)');
  });
});

describe('change', () => {
  it('affiche avant → après', () => {
    expect(change('Ancien', 'Nouveau')).toBe('Ancien → Nouveau');
  });
  it('remplace les valeurs absentes par « aucun »', () => {
    expect(change(null, 'Pseudo')).toBe('aucun → Pseudo');
    expect(change('Pseudo', '')).toBe('Pseudo → aucun');
  });
});

describe('voiceMove', () => {
  it('ignore un état sans changement de salon', () => {
    expect(voiceMove('1', '1')).toEqual(null);
    expect(voiceMove(null, null)).toEqual(null);
  });
  it('distingue arrivée, départ et déplacement', () => {
    expect(voiceMove(null, '2')).toEqual({ kind: 'join', to: '2' });
    expect(voiceMove('1', null)).toEqual({ kind: 'leave', from: '1' });
    expect(voiceMove('1', '2')).toEqual({ kind: 'move', from: '1', to: '2' });
  });
});
