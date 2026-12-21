import { describe, expect, it } from 'vitest';
import { SLASH_JSON } from './commands';
import { planSlashSync } from './slash-sync';

describe('idempotence de la synchronisation slash', () => {
  it('produit exactement le meme plan pour les memes entrees', () => {
    const input = {
      moduleCommands: [{ name: 'progression', description: 'x' }, { name: 'ping', description: 'module' }],
      botCommands: SLASH_JSON,
    };
    const first = planSlashSync(input);
    const second = planSlashSync(input);
    expect(second).toEqual(first);
  });

  it('reste stable sur cent recalculs et ne perd ni ne duplique aucune commande', () => {
    const reference = planSlashSync({ moduleCommands: [], botCommands: SLASH_JSON });
    for (let i = 0; i < 100; i += 1) {
      expect(planSlashSync({ moduleCommands: [], botCommands: SLASH_JSON })).toEqual(reference);
    }
    const all = [
      ...reference.global.map((item) => (item as { name: string }).name),
      ...reference.perGuild.map((item) => (item as { name: string }).name),
      ...reference.skipped.map((item) => item.name),
    ];
    expect(all).toHaveLength(reference.counts.unique);
    expect(reference.counts.global + reference.counts.perGuild + reference.counts.skipped).toBe(reference.counts.unique);
    expect(new Set(all).size).toBe(all.length);
  });
});
