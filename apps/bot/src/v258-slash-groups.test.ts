import { describe, expect, it } from 'vitest';
import { SLASH_JSON } from './commands';
import { SLASH_COMMAND_GROUPS, resolveGroupedSlashCommand } from './slash-groups';
import { planSlashSync } from './slash-sync';

describe('regroupement slash V2-58 (second lot)', () => {
  it('ajoute les parents du second lot sans doublon ni depassement de 25', () => {
    const parents = SLASH_COMMAND_GROUPS.map((group) => group.parent);
    expect(new Set(parents).size).toBe(parents.length);
    for (const parent of ['mod', 'gestion-tickets', 'gestion-roles', 'gestion-salons', 'configuration', 'protection', 'eco', 'calculs', 'outils-texte']) {
      expect(parents).toContain(parent);
    }
    for (const group of SLASH_COMMAND_GROUPS) {
      expect(group.children.length).toBeGreaterThan(0);
      expect(group.children.length).toBeLessThanOrEqual(25);
      expect(new Set(group.children).size).toBe(group.children.length);
    }
    const seen = new Set<string>();
    for (const group of SLASH_COMMAND_GROUPS) {
      for (const child of group.children) {
        expect(seen.has(child)).toBe(false);
        seen.add(child);
      }
    }
  });

  it('fait chuter nettement le nombre de commandes ignorees', () => {
    const plan = planSlashSync({ moduleCommands: [], botCommands: SLASH_JSON });
    expect(plan.counts.unique).toBeGreaterThan(200);
    expect(plan.counts.global).toBe(100);
    expect(plan.counts.perGuild).toBe(100);
    expect(plan.counts.skipped).toBe(plan.counts.unique - 200);
    expect(plan.counts.skipped).toBeLessThan(80);
    expect(plan.counts.global + plan.counts.perGuild + plan.counts.skipped).toBe(plan.counts.unique);
  });

  it('resout les sous-commandes du second lot vers la commande reelle', () => {
    expect(resolveGroupedSlashCommand('mod', 'ban')).toBe('ban');
    expect(resolveGroupedSlashCommand('gestion-tickets', 'ticket-fermer2')).toBe('ticket-fermer2');
    expect(resolveGroupedSlashCommand('configuration', 'prefixe')).toBe('prefixe');
    expect(resolveGroupedSlashCommand('outils-texte', 'sha256')).toBe('sha256');
    expect(resolveGroupedSlashCommand('mod', 'inconnue')).toBeNull();
  });
});
