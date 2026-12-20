import { describe, expect, it } from 'vitest';
import { REGISTRY, SLASH_JSON } from './commands';
import { auditHelpCoverage, botCommandAudit, botCommandCatalog, botCommandSummary, COMMAND_STATUS_OVERRIDES, LEGACY_MODULE_ALIASES } from './command-catalog';

describe('audit réel des 437 commandes', () => {
  const catalog = botCommandCatalog();
  const audit = botCommandAudit();
  const summary = botCommandSummary();

  it('expose exactement 437 commandes uniques et 437 payloads slash', () => {
    expect(REGISTRY.all()).toHaveLength(437);
    expect(catalog).toHaveLength(437);
    expect(SLASH_JSON).toHaveLength(437);
  });

  it('ne contient aucun doublon, alias mort, alias en double ou permission inconnue', () => {
    expect(REGISTRY.duplicates).toEqual([]);
    expect(REGISTRY.invalid).toEqual([]);
    expect(REGISTRY.aliasConflicts).toEqual([]);
    expect(audit.duplicateNames).toEqual([]);
    expect(audit.duplicateAliases).toEqual([]);
    expect(audit.deadAliases).toEqual([]);
    expect(audit.unknownPermission).toEqual([]);
    expect(audit.missingFields).toEqual([]);
    expect(audit.total).toBe(437);
  });

  it('nettoie les deux alias morts sans changer les noms techniques', () => {
    expect(REGISTRY.get('mute')?.alias).toEqual(['timeout']);
    expect(REGISTRY.get('tempmute')?.name).toBe('tempmute');
    expect(REGISTRY.get('roledel')?.alias ?? []).not.toContain('delrole');
    expect(REGISTRY.get('delrole')?.name).toBe('delrole');
  });

  it('répartit les commandes dans les 12 catégories réelles', () => {
    const byCategory = Object.fromEntries(summary.byCategory.map((c) => [c.name, c.count]));
    expect(byCategory).toEqual({
      Outils: 196,
      Jeux: 71,
      Administration: 55,
      Moderation: 38,
      Serveur: 14,
      Automod: 14,
      Owner: 13,
      Tickets: 13,
      Membres: 11,
      Accueil: 6,
      Activite: 5,
      Tirages: 1,
    });
    expect(summary.byCategory.reduce((sum, c) => sum + c.count, 0)).toBe(437);
  });

  it('classe les niveaux de permission et les statuts', () => {
    expect(summary.byPermission).toEqual({ member: 351, moderator: 25, admin: 58, owner: 3, custom: 0 });
    expect(summary.byStatus).toEqual({ implemented: 437, preview: 0, planned: 0 });
    expect(Object.keys(COMMAND_STATUS_OVERRIDES)).toEqual([]);
    expect(catalog.find((c) => c.name === 'rolemenu')).toMatchObject({ status: 'implemented', category: 'Administration' });
    expect(REGISTRY.get('rolemenu')?.name).toBe('rolemenu');
    expect(catalog.find((c) => c.name === 'ban')).toMatchObject({ permissionLevel: 'moderator', permissionLabel: 'Bannir des membres' });
    expect(catalog.find((c) => c.name === 'setup')).toMatchObject({ permissionLevel: 'owner', status: 'implemented' });
  });

  it('documente la cohabitation niveau historique / nouveau module niveau', () => {
    const niveau = catalog.find((c) => c.name === 'niveau');
    expect(niveau?.name).toBe('niveau');
    expect(niveau?.module).toBe('bot:niveaux');
    expect(catalog.some((c) => c.name === 'niveaux')).toBe(false);
    expect(LEGACY_MODULE_ALIASES.niveau).toBe('bot:niveaux');
    expect(catalog.find((c) => c.name === 'progression')).toBeUndefined();
  });

  it('audite la couverture de l’aide sans commande fantôme', () => {
    const coverage = auditHelpCoverage(catalog);
    expect(coverage.unknownInHelp).toEqual([]);
    expect(coverage.coveredBySubgroups).toBeGreaterThanOrEqual(400);
    expect(coverage.missingFromSubgroups.length).toBeLessThanOrEqual(40);
  });
});
