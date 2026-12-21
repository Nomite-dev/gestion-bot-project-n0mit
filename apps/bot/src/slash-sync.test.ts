import { describe, expect, it } from 'vitest';
import { SLASH_JSON } from './commands';
import { DISCORD_SLASH_GLOBAL_LIMIT, DISCORD_SLASH_GUILD_LIMIT, planSlashSync } from './slash-sync';
import { SLASH_COMMAND_GROUPS } from './slash-groups';

const payload = (name: string) => ({ name, description: 'x' });
const names = (list: readonly unknown[]) => list.map((item, index) => {
  const name = item && typeof item === 'object' ? (item as { name?: unknown }).name : undefined;
  return typeof name === 'string' ? name : 'sans-nom-' + (index + 1);
});

describe('plan de synchronisation des commandes slash', () => {
  it('fixe les limites Discord à 100 globales et 100 par serveur', () => {
    expect(DISCORD_SLASH_GLOBAL_LIMIT).toBe(100);
    expect(DISCORD_SLASH_GUILD_LIMIT).toBe(100);
  });

  it('regroupe le premier lot et répartit les commandes réelles sans perte silencieuse', () => {
    const plan = planSlashSync({ moduleCommands: [], botCommands: SLASH_JSON });
    const rawNames = names(SLASH_JSON);
    const uniqueRaw = new Set(rawNames);
    const expectedGrouped = SLASH_COMMAND_GROUPS.reduce(
      (total, group) => total + group.children.filter((child) => uniqueRaw.has(child)).length,
      0,
    );
    const listed = [...names(plan.global), ...names(plan.perGuild), ...plan.skipped.map((s) => s.name)];
    const emittedParents = listed.filter((name) => SLASH_COMMAND_GROUPS.some((group) => group.parent === name)).length;
    expect(plan.counts.available).toBe(415);
    expect(plan.counts.duplicates).toBe(0);
    expect(plan.counts.groupedSubcommands).toBe(expectedGrouped);
    expect(plan.counts.groupedSubcommands).toBeGreaterThan(0);
    expect(plan.counts.unique).toBe(plan.counts.available - plan.counts.groupedSubcommands + emittedParents);
    expect(plan.counts.global).toBe(100);
    expect(plan.counts.perGuild).toBe(100);
    expect(plan.counts.skipped).toBe(plan.counts.unique - 200);
    expect(plan.counts.skipped).toBeLessThan(215);
    expect(plan.global).toHaveLength(100);
    expect(plan.perGuild).toHaveLength(100);
    expect(listed).toHaveLength(plan.counts.unique);
    expect(new Set(listed).size).toBe(listed.length);
    for (const group of SLASH_COMMAND_GROUPS) {
      if (!listed.includes(group.parent)) continue;
      for (const child of group.children) expect(listed).not.toContain(child);
    }
    expect(plan.skipped.every((s) => s.reason.includes('limite Discord'))).toBe(true);
  });

  it('place les commandes des modules en premier et dédoublonne par nom', () => {
    const plan = planSlashSync({
      moduleCommands: [payload('progression'), payload('ping')],
      botCommands: [payload('ping'), payload('commande-libre-a'), payload('commande-libre-b')],
      globalLimit: 2,
      guildLimit: 2,
    });
    expect(names(plan.global)).toEqual(['progression', 'ping']);
    expect(names(plan.perGuild)).toEqual(['commande-libre-a', 'commande-libre-b']);
    expect(plan.skipped).toEqual([]);
    expect(plan.counts).toEqual({ available: 5, unique: 4, duplicates: 1, groupedSubcommands: 0, global: 2, perGuild: 2, skipped: 0 });
  });

  it('liste chaque commande au-delà des limites au lieu de la tronquer', () => {
    const botCommands = Array.from({ length: 7 }, (_, i) => payload('cmd' + i));
    const plan = planSlashSync({ moduleCommands: [], botCommands, globalLimit: 3, guildLimit: 2 });
    expect(names(plan.global)).toEqual(['cmd0', 'cmd1', 'cmd2']);
    expect(names(plan.perGuild)).toEqual(['cmd3', 'cmd4']);
    expect(plan.skipped.map((s) => s.name)).toEqual(['cmd5', 'cmd6']);
    expect(plan.counts.unique).toBe(7);
    expect(plan.counts.skipped).toBe(2);
  });

  it('tolère des entrées sans nom sans casser le plan', () => {
    const plan = planSlashSync({ moduleCommands: [null, { description: 'sans nom' }], botCommands: [payload('ok')], globalLimit: 2, guildLimit: 1 });
    expect(plan.counts.available).toBe(3);
    expect(plan.global).toHaveLength(2);
    expect(plan.skipped).toHaveLength(0);
  });
});
