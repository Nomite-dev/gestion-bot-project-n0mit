import { describe, expect, it } from 'vitest';
import { REGISTRY } from './commands';
import { SUBGROUPS, buildHelp } from './help';
import { botCommandCatalog } from './command-catalog';
import { commandVisibility } from '@nomite/core';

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
  it('garde les convertisseurs et jeux dans le registre mais les replie hors de l aide principale', () => {
    expect(REGISTRY.get('km-miles')).toBeTruthy();
    expect(REGISTRY.get('pileouface')).toBeTruthy();
    expect(commandVisibility({ name: 'km-miles', category: 'Outils' })).toBe('secondary');
    expect(commandVisibility({ name: 'ban', category: 'Moderation' })).toBe('primary');
    const catalog = botCommandCatalog();
    const primary = catalog.filter((e) => e.visibility === 'primary').map((e) => e.name);
    for (const useful of ['ban', 'ticket', 'rolemenu', 'niveau', 'sondage', 'giveaway', 'automod']) expect(primary).toContain(useful);
    expect(primary).not.toContain('km-miles');
    const ctx = { prefix: '!', plan: 'free', licence: 'NT-TEST', member: null, enabledCategories: new Set(['Outils', 'Jeux', 'Moderation', 'Tickets', 'Administration', 'Activite', 'Automod', 'Tirages']) };
    const home = buildHelp(ctx);
    const embed = home.embeds[0]!.toJSON();
    expect(String(embed.description)).toContain('autres commandes');
    expect(String(embed.title)).not.toContain('437');
    const folded = buildHelp(ctx, 'secondaire');
    expect(String(folded.embeds[0]!.toJSON().title)).toContain('Autres commandes');
    const direct = buildHelp(ctx, 'Outils');
    expect(String(direct.embeds[0]!.toJSON().title)).toContain('Outils');
  });
});
