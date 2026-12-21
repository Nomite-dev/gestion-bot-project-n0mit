import { describe, expect, it } from 'vitest';
import { REGISTRY } from './commands';
import { commandVisibility, isInformativeCommand } from '@nomite/core';

describe('V2-59 — tri des commandes informatives et panels', () => {
  it('relègue guides et commandes purement informatives hors vue principale sans casser leur accès', () => {
    const names = ['guide-roles', 'comment-ticket', 'bonnes-pratiques', 'regles-automod', 'permissions-recommandees', 'commandes-utiles'];
    for (const name of names) {
      expect(REGISTRY.get(name)).toBeTruthy();
      expect(isInformativeCommand(name)).toBe(true);
      expect(commandVisibility({ name, category: name === 'guide-roles' ? 'Administration' : name === 'comment-ticket' ? 'Tickets' : 'Outils' })).toBe('secondary');
    }
    expect(commandVisibility({ name: 'ban', category: 'Moderation' })).toBe('primary');
    expect(commandVisibility({ name: 'rolemenu', category: 'Administration' })).toBe('primary');
  });
});
