import { describe, expect, it } from 'vitest';
import { SLASH_JSON } from './commands';
import { SLASH_COMMAND_GROUPS, SLASH_SUBCOMMAND_LIMIT, resolveGroupedSlashCommand } from './slash-groups';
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
const names = (list: readonly unknown[]) => list.map((item, index) => {
  const value = item && typeof item === 'object' ? (item as { name?: unknown }).name : undefined;
  return typeof value === 'string' ? value : 'sans-nom-' + (index + 1);
});

describe('V2-66 — stabilité slash de outils-finance et outils-nombres', () => {
  it('conserve 23 commandes ignorées avec les modules actifs et documente les deux parents', () => {
    const plan = planSlashSync({ moduleCommands: [rappelPayload, ...autresModules], botCommands: SLASH_JSON });
    expect(plan.counts.available).toBe(435);
    expect(plan.counts.unique).toBe(223);
    expect(plan.counts.skipped).toBe(23);
    const skipped = plan.skipped.map((item) => item.name);
    expect(skipped).toContain('outils-finance');
    expect(skipped).toContain('outils-nombres');
    expect(skipped).not.toContain('outils-dates');
    const listed = [...names(plan.global), ...names(plan.perGuild), ...skipped];
    for (const child of ['pourboire', 'partage', 'variation', 'remise', 'aleatoire', 'min', 'max', 'parite', 'bases', 'mediane', 'min-max']) {
      expect(listed).not.toContain(child);
    }
    expect(resolveGroupedSlashCommand('outils-finance', 'pourboire')).toBe('pourboire');
    expect(resolveGroupedSlashCommand('outils-nombres', 'mediane')).toBe('mediane');
  });

  it('prouve que le repli dans calculs est impossible sans dépasser 25 sous-commandes', () => {
    const calculs = SLASH_COMMAND_GROUPS.find((group) => group.parent === 'calculs');
    const finance = SLASH_COMMAND_GROUPS.find((group) => group.parent === 'outils-finance');
    const nombres = SLASH_COMMAND_GROUPS.find((group) => group.parent === 'outils-nombres');
    expect(calculs?.children.length).toBe(SLASH_SUBCOMMAND_LIMIT);
    expect(finance?.children.length).toBe(4);
    expect(nombres?.children.length).toBe(7);
    expect((calculs?.children.length ?? 0) + (finance?.children.length ?? 0) + (nombres?.children.length ?? 0)).toBeGreaterThan(SLASH_SUBCOMMAND_LIMIT);
    expect(SLASH_COMMAND_GROUPS.every((group) => group.children.length <= SLASH_SUBCOMMAND_LIMIT)).toBe(true);
  });
});
