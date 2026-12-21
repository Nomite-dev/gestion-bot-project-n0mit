import { describe, expect, it } from 'vitest';
import { SLASH_JSON } from './commands';
import { SLASH_COMMAND_GROUPS, resolveGroupedSlashCommand } from './slash-groups';
import { checkSlashParentCoherence, V264_SLASH_PARENTS } from './slash-coherence';
import { planSlashSync } from './slash-sync';

const rappelPayload = {
  name: 'rappel',
  description: 'Créer, lister ou annuler un rappel personnel borné.',
  options: [
    { type: 3, name: 'action', description: 'Action', required: true, choices: [{ name: 'Créer', value: 'creer' }] },
    { type: 3, name: 'duree', description: 'Durée' },
    { type: 3, name: 'texte', description: 'Texte' },
    { type: 3, name: 'identifiant', description: 'Identifiant' },
  ],
};
const names = (list: readonly unknown[]) => list.map((item, index) => {
  const value = item && typeof item === 'object' ? (item as { name?: unknown }).name : undefined;
  return typeof value === 'string' ? value : 'sans-nom-' + (index + 1);
});

describe('V2-65 — cohérence des parents slash et écart des 23 ignorées', () => {
  it('publie outils-dates avec rappel sans dépasser 23 commandes ignorées', () => {
    const autresModules = Array.from({ length: 19 }, (_, i) => ({
      name: 'module-neutre-' + String(i + 1).padStart(2, '0'),
      description: 'Commande de module existante',
    }));
    const plan = planSlashSync({ moduleCommands: [rappelPayload, ...autresModules], botCommands: SLASH_JSON });
    expect(plan.counts.available).toBe(435);
    expect(plan.counts.unique).toBe(223);
    expect(plan.counts.global).toBe(100);
    expect(plan.counts.perGuild).toBe(100);
    expect(plan.counts.skipped).toBe(23);
    expect(plan.counts.skipped).toBeLessThan(30);
    const emitted = [...plan.global, ...plan.perGuild] as Array<{ name: string; options?: Array<{ name: string }> }>;
    const dates = emitted.find((item) => item.name === 'outils-dates');
    expect(dates).toBeTruthy();
    expect(dates?.options?.map((option) => option.name)).toEqual(['echeance', 'semaine', 'rappel']);
    expect(plan.skipped.map((item) => item.name)).not.toContain('outils-dates');
    expect(names([...plan.global, ...plan.perGuild])).not.toContain('rappel');
    expect(resolveGroupedSlashCommand('outils-dates', 'rappel')).toBe('rappel');
    const report = checkSlashParentCoherence(plan);
    expect(report.ok).toBe(true);
    expect(report.skippedCount).toBe(23);
    expect(report.parents).toHaveLength(3);
    expect(report.parents.find((item) => item.parent === 'outils-dates')).toMatchObject({ present: true, emitted: true, skipped: false, optionsEmitted: 3 });
    for (const parent of ['outils-finance', 'outils-nombres']) {
      expect(report.parents.find((item) => item.parent === parent)).toMatchObject({ present: true, emitted: false, skipped: true });
    }
  });

  it('contrôle aussi le plan bot seul avec les trois parents présents', () => {
    const plan = planSlashSync({ moduleCommands: [], botCommands: SLASH_JSON });
    expect(plan.counts.available).toBe(415);
    expect(plan.counts.unique).toBe(204);
    expect(plan.counts.skipped).toBe(4);
    const report = checkSlashParentCoherence(plan);
    expect(report.ok).toBe(true);
    expect(report.parents.map((item) => item.parent)).toEqual([...V264_SLASH_PARENTS]);
    expect(report.parents.every((item) => item.present)).toBe(true);
    expect(report.parents.find((item) => item.parent === 'outils-dates')).toMatchObject({ emitted: false, skipped: true });
    for (const group of SLASH_COMMAND_GROUPS.filter((item) => V264_SLASH_PARENTS.includes(item.parent as (typeof V264_SLASH_PARENTS)[number]))) {
      expect(group.children.length).toBeLessThanOrEqual(25);
    }
  });

  it('signale un parent absent, dupliqué, une option invalide ou un enfant fuité', () => {
    const bad = {
      global: [{ name: 'outils-dates', description: '', options: [{ name: 'rappel', description: 'x', type: 1 }, { name: 'rappel', description: 'x', type: 1 }] }],
      perGuild: [],
      skipped: [{ name: 'outils-dates', reason: 'limite Discord' }, { name: 'semaine', reason: 'limite Discord' }],
    };
    const report = checkSlashParentCoherence(bad);
    expect(report.ok).toBe(false);
    const codes = report.issues.map((item) => item.code);
    expect(codes).toContain('absent');
    expect(codes).toContain('doublon');
    expect(codes).toContain('description-vide');
    expect(codes).toContain('option-doublon');
    expect(codes).toContain('enfant-fuite');
  });
});
