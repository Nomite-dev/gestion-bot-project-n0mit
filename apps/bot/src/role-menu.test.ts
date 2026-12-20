import { describe, expect, it } from 'vitest';
import { planRoleToggle, roleMenuRoles, ROLE_MENU_MAX_OPTIONS, ROLE_MENU_MAX_SELECT } from './role-menu';

const role = (id: string, name: string, position: number, managed = false) => ({ id, name, position, managed });

describe('menu de rôles à sélection', () => {
  it('exclut @everyone et les rôles gérés, trie par position décroissante et plafonne à 25 options', () => {
    const input = [
      role('g', '@everyone', 0),
      role('b1', 'Botte', 30),
      role('a', 'Anim', 10, true),
      ...Array.from({ length: 30 }, (_, i) => role('r' + i, 'Role ' + i, i + 1)),
    ];
    const out = roleMenuRoles(input, 'g');
    expect(out).toHaveLength(ROLE_MENU_MAX_OPTIONS);
    expect(out[0]?.id).toBe('b1');
    expect(out.some((r) => r.id === 'g' || r.id === 'a')).toBe(false);
    expect(out.map((r) => r.position)).toEqual([...out.map((r) => r.position)].sort((x, y) => y - x));
  });

  it('sélectionne au maximum 5 rôles et les ajoute ou les retire selon le port actuel', () => {
    const plan = planRoleToggle(['role-2', 'role-4'], ['role-1', 'role-2', 'role-3', 'role-4', 'role-5', 'role-6']);
    expect(ROLE_MENU_MAX_SELECT).toBe(5);
    expect(plan).toEqual({ toAdd: ['role-1', 'role-3', 'role-5'], toRemove: ['role-2', 'role-4'] });
  });

  it('ignore les doublons et les identifiants vides', () => {
    expect(planRoleToggle([], ['', 'role-1', 'role-1', 'role-2'])).toEqual({ toAdd: ['role-1', 'role-2'], toRemove: [] });
  });
});
