import { describe, expect, it } from 'vitest';
import { REGISTRY } from './commands';
import { SUBGROUPS } from './help';

describe('aide — couverture et recherche', () => {
  it('rattache chaque commande du registre à une sous-famille de sa catégorie', () => {
    const missing = REGISTRY.all().flatMap((c) => {
      const groups = SUBGROUPS[c.category] ?? [];
      return groups.some((g) => g.names.includes(c.name)) ? [] : [c.name + ' (' + c.category + ')'];
    });
    expect(missing).toEqual([]);
  });
  it('ne référence aucun nom inconnu du registre', () => {
    const known = new Set(REGISTRY.all().map((c) => c.name));
    const unknown = Object.values(SUBGROUPS).flatMap((groups) => groups.flatMap((g) => g.names.filter((n) => !known.has(n))));
    expect(unknown).toEqual([]);
  });
});
