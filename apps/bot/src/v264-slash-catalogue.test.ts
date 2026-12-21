import { describe, expect, it } from 'vitest';
import { REGISTRY, SLASH_JSON } from './commands';
import { SLASH_COMMAND_GROUPS, resolveGroupedSlashCommand } from './slash-groups';
import { planSlashSync } from './slash-sync';

const names = (list: readonly unknown[]) => list.map((item, index) => {
  const value = item && typeof item === 'object' ? (item as { name?: unknown }).name : undefined;
  return typeof value === 'string' ? value : 'sans-nom-' + (index + 1);
});

describe('V2-64 — slash : moins de 30 commandes ignorées', () => {
  it('replie les outils orphelins sous des parents dédiés sans perte', () => {
    const plan = planSlashSync({ moduleCommands: [], botCommands: SLASH_JSON });
    const listed = [...names(plan.global), ...names(plan.perGuild), ...plan.skipped.map((item) => item.name)];
    expect(plan.counts.skipped).toBeLessThan(30);
    for (const parent of ['outils-finance', 'outils-dates', 'outils-nombres']) expect(listed).toContain(parent);
    for (const child of ['pourboire', 'partage', 'variation', 'remise', 'echeance', 'semaine', 'aleatoire', 'min', 'max', 'parite', 'bases', 'mediane', 'min-max']) {
      expect(listed).not.toContain(child);
      expect(REGISTRY.get(child)).toBeTruthy();
    }
    expect(resolveGroupedSlashCommand('outils-finance', 'pourboire')).toBe('pourboire');
    expect(resolveGroupedSlashCommand('outils-dates', 'semaine')).toBe('semaine');
    expect(resolveGroupedSlashCommand('outils-nombres', 'mediane')).toBe('mediane');
    expect(SLASH_COMMAND_GROUPS.every((group) => group.children.length <= 25)).toBe(true);
  });

  it('garde /antiraid garde dans son parent et le legacy garde dans mod', () => {
    const antiraid = { name: 'antiraid', description: 'Protection', options: [{ type: 1, name: 'garde', description: 'Garde ciblée' }] };
    const plan = planSlashSync({ moduleCommands: [antiraid], botCommands: SLASH_JSON });
    const emitted = [...plan.global, ...plan.perGuild] as Array<{ name: string; options?: Array<{ name: string }> }>;
    const antiraidPayload = emitted.find((item) => item.name === 'antiraid');
    expect(antiraidPayload?.options?.map((option) => option.name)).toContain('garde');
    expect(names(plan.global)).not.toContain('garde');
    expect(names(plan.perGuild)).not.toContain('garde');
    expect(resolveGroupedSlashCommand('mod', 'garde')).toBe('garde');
    expect(REGISTRY.get('garde')).toBeTruthy();
  });
});
