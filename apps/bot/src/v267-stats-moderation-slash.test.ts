import { describe, expect, it } from 'vitest';
import { SLASH_JSON } from './commands';
import { SLASH_COMMAND_GROUPS, SLASH_SUBCOMMAND_LIMIT } from './slash-groups';
import { planSlashSync } from './slash-sync';

const rappelPayload = {
  name: 'rappel',
  description: 'Créer, lister ou annuler un rappel personnel borné.',
  options: [{ type: 3, name: 'action', description: 'Action', required: true }],
};
const autresModules = Array.from({ length: 19 }, (_, i) => ({
  name: 'module-neutre-' + String(i + 1).padStart(2, '0'),
  description: 'Commande de module existante',
}));

describe('V2-67 — les statistiques de modération ne créent aucune slash orpheline', () => {
  it('conserve exactement 435 disponibles, 223 uniques et 23 ignorées', () => {
    const plan = planSlashSync({ moduleCommands: [rappelPayload, ...autresModules], botCommands: SLASH_JSON });
    expect(plan.counts.available).toBe(435);
    expect(plan.counts.unique).toBe(223);
    expect(plan.counts.skipped).toBe(23);
    const names = new Set(plan.skipped.map((item) => item.name));
    expect(names.has('outils-finance')).toBe(true);
    expect(names.has('outils-nombres')).toBe(true);
    expect(names.has('outils-dates')).toBe(false);
    expect(names.has('stats-moderation')).toBe(false);
    expect(names.has('modstats-stats')).toBe(false);
  });

  it('laisse le parent dossiers hors regroupement et les groupes sous la limite de 25', () => {
    expect(SLASH_COMMAND_GROUPS.some((group) => group.parent === 'dossiers')).toBe(false);
    expect(SLASH_COMMAND_GROUPS.every((group) => group.children.length <= SLASH_SUBCOMMAND_LIMIT)).toBe(true);
  });
});
