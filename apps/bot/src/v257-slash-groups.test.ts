import { describe, expect, it } from 'vitest';
import { SLASH_JSON } from './commands';
import { SLASH_SUBCOMMAND_LIMIT, SLASH_COMMAND_GROUPS, applySlashGroups, flattenSlashOptions, resolveGroupedSlashCommand } from './slash-groups';
import { planSlashSync } from './slash-sync';

const payload = (name: string, extra: Record<string, unknown> = {}) => ({ name, description: 'Description de ' + name, ...extra });
const names = (list: readonly unknown[]) => list.map((item) => (item as { name: string }).name);

describe('regroupement slash V2-57', () => {
  it('declare des parents et sous-commandes compatibles avec les limites Discord', () => {
    const parents = SLASH_COMMAND_GROUPS.map((group) => group.parent);
    const children = SLASH_COMMAND_GROUPS.flatMap((group) => group.children);
    expect(new Set(parents).size).toBe(parents.length);
    expect(new Set(children).size).toBe(children.length);
    for (const group of SLASH_COMMAND_GROUPS) {
      expect(group.parent.length).toBeLessThanOrEqual(32);
      expect(group.description.length).toBeLessThanOrEqual(100);
      expect(group.children.length).toBeLessThanOrEqual(SLASH_SUBCOMMAND_LIMIT);
    }
  });

  it('replie les enfants derriere leur parent a la position du premier enfant', () => {
    const input = [
      { name: 'ping', payload: payload('ping') },
      { name: 'km-miles', payload: payload('km-miles', { options: [{ name: 'valeur', description: 'x', type: 10, required: true }] }) },
      { name: 'celsius-fahrenheit', payload: payload('celsius-fahrenheit') },
      { name: 'commande-libre', payload: payload('commande-libre') },
    ];
    const result = applySlashGroups(input);
    expect(result.groupedSubcommands).toBe(2);
    expect(result.entries.map((entry) => entry.name)).toEqual(['ping', 'convertir', 'commande-libre']);
    const parent = result.entries[1]!.payload as { options: Array<{ name: string; type: number; options?: unknown[] }> };
    expect(parent.options.map((option) => option.name)).toEqual(['celsius-fahrenheit', 'km-miles']);
    expect(parent.options.every((option) => option.type === 1)).toBe(true);
    expect(parent.options[1]!.options).toEqual([{ name: 'valeur', description: 'x', type: 10, required: true }]);
  });

  it('ne remplace jamais un parent deja enregistre et reste deterministe', () => {
    const input = [
      { name: 'convertir', payload: payload('convertir') },
      { name: 'km-miles', payload: payload('km-miles') },
      { name: 'miles-km', payload: payload('miles-km') },
    ];
    const result = applySlashGroups(input);
    expect(result.groupedSubcommands).toBe(0);
    expect(result.entries.map((entry) => entry.name)).toEqual(['convertir', 'km-miles', 'miles-km']);
    expect(applySlashGroups(input)).toEqual(result);
  });

  it('resout parent + sous-commande et aplatit les options imbriquees', () => {
    expect(resolveGroupedSlashCommand('convertir', 'km-miles')).toBe('km-miles');
    expect(resolveGroupedSlashCommand('convertir-temps-donnees', 'mo-go')).toBe('mo-go');
    expect(resolveGroupedSlashCommand('encoder', 'morse')).toBe('morse');
    expect(resolveGroupedSlashCommand('convertir', 'inconnue')).toBeNull();
    expect(resolveGroupedSlashCommand('ping', 'x')).toBeNull();
    const flat = flattenSlashOptions([
      { type: 1, name: 'km-miles', options: [{ type: 3, name: 'valeur', value: '12' }] },
      { type: 3, name: 'direct', value: 'ok' },
    ]);
    expect(flat.map((option) => option.name)).toEqual(['valeur', 'direct']);
  });

  it('fait baisser les commandes ignorees sans regression des compteurs global et serveur', () => {
    const plan = planSlashSync({ moduleCommands: [], botCommands: SLASH_JSON });
    const listed = [...names(plan.global), ...names(plan.perGuild), ...plan.skipped.map((item) => item.name)];
    expect(plan.counts.available).toBe(415);
    expect(plan.counts.global).toBe(100);
    expect(plan.counts.perGuild).toBe(100);
    expect(plan.counts.skipped).toBe(plan.counts.unique - 200);
    expect(plan.counts.skipped).toBeLessThan(215);
    expect(plan.counts.unique).toBeLessThan(415);
    expect(listed).toHaveLength(plan.counts.global + plan.counts.perGuild + plan.counts.skipped);
    expect(new Set(listed).size).toBe(listed.length);
    expect(listed).toContain('convertir');
    expect(listed).not.toContain('km-miles');
    expect(listed).not.toContain('morse');
  });
});
