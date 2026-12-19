import { describe, expect, it } from 'vitest';
import { canAssignRole, isPanelReactionMatch, normalizeRoleEmoji, rolePanelText } from './helpers';

describe('module roles — fonctions pures', () => {
  it('normalise l’emoji du panneau', () => {
    expect(normalizeRoleEmoji('')).toEqual({ ok: true, value: '✅' });
    expect(normalizeRoleEmoji(' 🎉 ')).toEqual({ ok: true, value: '🎉' });
    expect(normalizeRoleEmoji('x'.repeat(65)).ok).toBe(false);
  });
  it('produit le texte du panneau', () => {
    expect(rolePanelText('123', '🎉')).toBe('Réagis avec 🎉 pour obtenir <@&123>.');
  });
  it('reconnaît la réaction attendue', () => {
    expect(isPanelReactionMatch('🎉', '🎉')).toBe(true);
    expect(isPanelReactionMatch('✅', '🎉')).toBe(false);
    expect(isPanelReactionMatch(null, '🎉')).toBe(false);
  });
  it('vérifie la hiérarchie pour attribuer un rôle', () => {
    const base = { hasManageRoles: true, rolePosition: 2, actorTopPosition: 5, botTopPosition: 4 };
    expect(canAssignRole(base)).toBe(true);
    expect(canAssignRole({ ...base, hasManageRoles: false })).toBe(false);
    expect(canAssignRole({ ...base, rolePosition: 8 })).toBe(false);
    expect(canAssignRole({ ...base, botTopPosition: 2 })).toBe(false);
  });
});
