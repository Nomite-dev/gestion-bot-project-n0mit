import { describe, expect, it } from 'vitest';
import {
  decisionFromChoice,
  matchSuggestionBySuffix,
  normalizeSuggestionContent,
  suggestionColor,
  suggestionFooter,
  suggestionStatusLabel,
  suggestionTitle,
} from './helpers';

describe('module suggestions — fonctions pures', () => {
  it('valide et borne le contenu', () => {
    expect(normalizeSuggestionContent('  améliorer le salon  ')).toEqual({ ok: true, value: 'améliorer le salon' });
    expect(normalizeSuggestionContent('non').ok).toBe(false);
    expect(normalizeSuggestionContent('x'.repeat(1001)).ok).toBe(false);
  });
  it('formate le titre et le pied de l’embed', () => {
    expect(suggestionTitle('clx1234abcd')).toBe('Suggestion #ABCD');
    expect(suggestionFooter('42', false)).toBe('Proposé par <@42>');
    expect(suggestionFooter('42', true)).toBe('Auteur anonyme');
  });
  it('traduit les statuts et les couleurs', () => {
    expect(suggestionStatusLabel('open')).toBe('ouverte');
    expect(suggestionStatusLabel('accepted')).toBe('acceptée');
    expect(suggestionStatusLabel('rejected')).toBe('refusée');
    expect(suggestionColor('accepted')).toBe(0x2ecc71);
    expect(suggestionColor('rejected')).toBe(0xe74c3c);
    expect(suggestionColor('open')).toBe(0x5865f2);
  });
  it('retrouve une suggestion par la fin de son identifiant', () => {
    const rows = [{ id: 'abc123A1B2' }, { id: 'def456C3D4' }];
    expect(matchSuggestionBySuffix(rows, 'a1b2')?.id).toBe('abc123A1B2');
    expect(matchSuggestionBySuffix(rows, 'zzzz')).toBeNull();
    expect(matchSuggestionBySuffix(rows, ' ')).toBeNull();
  });
  it('convertit les choix de décision', () => {
    expect(decisionFromChoice('acceptee')).toBe('accepted');
    expect(decisionFromChoice('refusee')).toBe('rejected');
    expect(decisionFromChoice('autre')).toBeNull();
  });
});
