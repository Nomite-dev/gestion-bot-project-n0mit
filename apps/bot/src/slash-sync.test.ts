import { describe, expect, it } from 'vitest';
import { SLASH_JSON } from './commands';
import { DISCORD_SLASH_GLOBAL_LIMIT, DISCORD_SLASH_GUILD_LIMIT, planSlashSync } from './slash-sync';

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

  it('répartit les 414 commandes réelles sans perte silencieuse', () => {
    const plan = planSlashSync({ moduleCommands: [], botCommands: SLASH_JSON });
    expect(plan.counts).toEqual({ available: 414, unique: 414, duplicates: 0, global: 100, perGuild: 100, skipped: 214 });
    expect(plan.global).toHaveLength(100);
    expect(plan.perGuild).toHaveLength(100);
    expect(names(plan.global)).toEqual(names(SLASH_JSON).slice(0, 100));
    expect(names(plan.perGuild)).toEqual(names(SLASH_JSON).slice(100, 200));
    expect(plan.skipped.map((s) => s.name)).toEqual(names(SLASH_JSON).slice(200));
    const listed = [...names(plan.global), ...names(plan.perGuild), ...plan.skipped.map((s) => s.name)];
    expect(listed).toHaveLength(414);
    expect(new Set(listed).size).toBe(414);
    expect(plan.skipped.every((s) => s.reason.includes('limite Discord'))).toBe(true);
  });

  it('place les commandes des modules en premier et dédoublonne par nom', () => {
    const plan = planSlashSync({
      moduleCommands: [payload('progression'), payload('ping')],
      botCommands: [payload('ping'), payload('ban'), payload('kick')],
      globalLimit: 2,
      guildLimit: 2,
    });
    expect(names(plan.global)).toEqual(['progression', 'ping']);
    expect(names(plan.perGuild)).toEqual(['ban', 'kick']);
    expect(plan.skipped).toEqual([]);
    expect(plan.counts).toEqual({ available: 5, unique: 4, duplicates: 1, global: 2, perGuild: 2, skipped: 0 });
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
