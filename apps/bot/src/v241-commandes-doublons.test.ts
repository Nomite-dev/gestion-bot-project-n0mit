import { describe, expect, it } from 'vitest';
import { REGISTRY } from './commands';
import { SUBGROUPS } from './help';
import { commandCardPayload } from './command-cards';

describe('V2-41 — commandes uniques, alias discrets et cartes panel-kit', () => {
  it('résout les anciens noms vers le handler canonique unique', () => {
    const aliases: Array<[string, string]> = [
      ['avertir2', 'avertir'],
      ['nettoyer', 'purge'],
      ['clean', 'purge'],
      ['mode-lent', 'slowmode'],
      ['verrouiller', 'lock'],
      ['deverrouiller', 'unlock'],
      ['creer-salon', 'createchannel'],
      ['supprimer-role', 'delrole'],
      ['ticket-fermer2', 'close'],
      ['monavatar', 'avatar'],
      ['monid', 'id'],
      ['dernieres-sanctions', 'sanctions-recentes'],
      ['creer-role', 'createrole'],
      ['masquer', 'cacher'],
      ['afficher', 'montrer'],
      ['liste-roles', 'roles'],
    ];
    for (const [alias, canonical] of aliases) {
      expect(REGISTRY.has(alias)).toBe(false);
      expect(REGISTRY.get(alias)?.name).toBe(canonical);
      expect(REGISTRY.has(canonical)).toBe(true);
    }
    expect(REGISTRY.duplicates).toEqual([]);
    expect(REGISTRY.invalid).toEqual([]);
    expect(REGISTRY.aliasConflicts).toEqual([]);
  });

  it('masque les alias de l’aide et regroupe les guides redondants', () => {
    const listed = Object.values(SUBGROUPS).flatMap((groups) => groups.flatMap((group) => group.names));
    expect(listed).not.toContain('avertir2');
    expect(listed).not.toContain('nettoyer');
    expect(listed).not.toContain('monavatar');
    expect(listed).not.toContain('dernieres-sanctions');
    for (const [category, groups] of Object.entries(SUBGROUPS)) {
      const guides = groups.filter((group) => group.id === 'guides');
      const guideNames = groups.flatMap((group) => group.names).filter((name) => /^(aide-|guide-|procedure-|comment-)/.test(name));
      if (guideNames.length) {
        expect(guides, category).toHaveLength(1);
        expect(new Set(guides[0]!.names)).toEqual(new Set(guideNames));
      }
    }
  });

  it('rend les réponses de commande en cartes panel-kit', () => {
    const payload = commandCardPayload({ title: 'Test', description: 'Contenu', fields: [{ name: 'Champ', value: 'Valeur' }] }, 'Moderation');
    const embed = payload.embeds[0]!.toJSON();
    expect(embed.title).toContain('Test');
    expect(embed.description).toBe('Contenu');
    expect((embed.fields ?? []).some((field: any) => field.name === 'Champ' && field.value === 'Valeur')).toBe(true);
    expect(payload.components).toEqual([]);
  });
});
