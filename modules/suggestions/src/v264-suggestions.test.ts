import { describe, expect, it } from 'vitest';
import {
  decisionFromChoice,
  normalizeSuggestionComment,
  SUGGESTION_COOLDOWN_MS,
  SUGGESTION_DUPLICATE_WINDOW_MS,
  suggestionAntiFarmDecision,
  suggestionColor,
  suggestionStatusLabel,
} from './helpers';

describe('V2-64 — suggestions : statut, commentaire et anti-farm', () => {
  it('gère le statut en cours et les commentaires bornés', () => {
    expect(suggestionStatusLabel('in_progress')).toBe('en cours');
    expect(suggestionColor('in_progress')).toBe(0xf39c12);
    expect(decisionFromChoice('en-cours')).toBe('in_progress');
    expect(decisionFromChoice('ouverte')).toBe('open');
    expect(decisionFromChoice('invalide')).toBeNull();
    expect(normalizeSuggestionComment('  Merci pour cette idée  ')).toEqual({ ok: true, value: 'Merci pour cette idée' });
    expect(normalizeSuggestionComment('ok').ok).toBe(false);
    expect(normalizeSuggestionComment('x'.repeat(301)).ok).toBe(false);
  });

  it('bloque les doublons récents et le cooldown sans bloquer les autres auteurs', () => {
    const now = 1_800_000_000_000;
    const recent = [
      { authorId: 'u1', content: 'Améliorer le salon', createdAt: new Date(now - 5 * 60_000) },
      { authorId: 'u2', content: 'Ajouter un événement', createdAt: new Date(now - 2 * 60_000) },
    ];
    expect(suggestionAntiFarmDecision({ authorId: 'u1', content: 'ameliorer le salon', existing: recent, now })).toMatchObject({ allowed: false, reason: 'duplicate' });
    expect(suggestionAntiFarmDecision({ authorId: 'u1', content: 'Une autre idée', existing: recent, now })).toMatchObject({ allowed: false, reason: 'cooldown' });
    expect(suggestionAntiFarmDecision({ authorId: 'u3', content: 'Une autre idée', existing: recent, now })).toEqual({ allowed: true });
    expect(suggestionAntiFarmDecision({ authorId: 'u1', content: 'Une autre idée', existing: recent, now: now + SUGGESTION_COOLDOWN_MS })).toEqual({ allowed: true });
    expect(suggestionAntiFarmDecision({ authorId: 'u1', content: 'Améliorer le salon', existing: recent, now: now + SUGGESTION_DUPLICATE_WINDOW_MS })).toEqual({ allowed: true });
  });
});
