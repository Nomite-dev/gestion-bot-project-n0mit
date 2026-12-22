import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHANGELOG, VERSION } from './changelog';
import { REGISTRY, SLASH_JSON } from './commands';
import { auditHelpCoverage, botCommandAudit, botCommandCatalog, botCommandSummary } from './command-catalog';
import { planSlashSync } from './slash-sync';
import { SLASH_COMMAND_GROUPS, SLASH_SUBCOMMAND_LIMIT } from './slash-groups';

const ROOT = process.cwd();
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');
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
const autresModules = Array.from({ length: 19 }, (_, i) => ({ name: 'module-neutre-' + String(i + 1).padStart(2, '0'), description: 'Commande de module existante' }));
const IGNORED_SLASH = [
  'annonce-idee', 'evenement', 'uuid', 'outils-nombres', 'procedure-ban', 'procedure-unban',
  'procedure-signalement', 'qui-contacter', 'ou-est-le-panneau', 'aide-vocal', 'aide-giveaway',
  'aide-sondages', 'aide-annonces', 'aide-modmail', 'aide-formulaires', 'outils-finance',
  'tirage-au-sort', 'melanger', 'fibonacci', 'nombre-premier', 'ppcm', 'hexadecimal', 'romain',
];
const plan = planSlashSync({ moduleCommands: [rappelPayload, ...autresModules], botCommands: SLASH_JSON });

describe('V2-78 — référentiel et garde-fous catalogue', () => {
  it('publie 0.3.14 et documente le référentiel sans changer les compteurs slash', () => {
    expect(VERSION).toBe(CHANGELOG[0]?.version);
    expect(CHANGELOG.some((entry) => entry.version === '0.3.14')).toBe(true);
    expect(read('apps/bot/src/changelog.ts')).toContain("version: '0.3.14'");
    const note = read('docs/v2-78-referentiel-catalogue.md');
    expect(note).toContain('V2-78');
    expect(note).toContain('435 / 223 / 23');
    expect(note).toContain('25 migrations');
    expect(note).toContain('415 commandes');
  });

  it('verrouille 415 commandes natives, 415 payloads bot et un audit sans anomalie', () => {
    const catalog = botCommandCatalog();
    const audit = botCommandAudit();
    expect(REGISTRY.all()).toHaveLength(415);
    expect(SLASH_JSON).toHaveLength(415);
    expect(catalog).toHaveLength(415);
    expect(audit.total).toBe(415);
    expect(audit.duplicateNames).toEqual([]);
    expect(audit.duplicateAliases).toEqual([]);
    expect(audit.deadAliases).toEqual([]);
    expect(audit.unknownPermission).toEqual([]);
    expect(audit.missingFields).toEqual([]);
  });

  it('resout les alias canoniques sans conflit ni alias mort', () => {
    expect(REGISTRY.aliasConflicts).toEqual([]);
    expect(REGISTRY.duplicates).toEqual([]);
    expect(REGISTRY.get('supprimer-role')?.name).toBe('delrole');
    expect(REGISTRY.get('renommer-role')?.name).toBe('renamerole');
    expect(REGISTRY.get('couleur-role')?.name).toBe('rolecolor');
    expect(REGISTRY.get('ticket-fermer2')?.name).toBe('close');
    const audit = botCommandAudit();
    expect(audit.deadAliases).toEqual([]);
    expect(audit.duplicateAliases).toEqual([]);
  });

  it('conserve exactement 435 disponibles, 223 uniques et 23 ignorées dans le plan slash', () => {
    expect(plan.counts.available).toBe(435);
    expect(plan.counts.unique).toBe(223);
    expect(plan.counts.duplicates).toBe(0);
    expect(plan.counts.global).toBe(100);
    expect(plan.counts.perGuild).toBe(100);
    expect(plan.counts.skipped).toBe(23);
    expect(plan.counts.groupedSubcommands).toBe(228);
  });

  it('fige la liste des 23 commandes slash ignorées', () => {
    const skipped = plan.skipped.map((item) => item.name).sort();
    expect(skipped).toEqual([...IGNORED_SLASH].sort());
    expect(new Set(skipped).size).toBe(23);
  });

  it('documente les 23 ignorées comme repli préfixe et aide', () => {
    expect(plan.skipped.every((item) => item.reason.includes('préfixe'))).toBe(true);
    const names = new Set(plan.skipped.map((item) => item.name));
    expect(names.has('outils-finance')).toBe(true);
    expect(names.has('outils-nombres')).toBe(true);
    expect(names.has('outils-dates')).toBe(false);
  });

  it('borne chaque parent et chaque payload à 25 sous-commandes maximum', () => {
    expect(SLASH_COMMAND_GROUPS.every((group) => group.children.length <= SLASH_SUBCOMMAND_LIMIT)).toBe(true);
    const payloads = [...plan.global, ...plan.perGuild] as Array<{ options?: unknown[] }>;
    expect(payloads.filter((payload) => Array.isArray(payload.options)).every((payload) => (payload.options ?? []).length <= 25)).toBe(true);
  });

  it('verrouille les catégories, permissions et statuts du référentiel', () => {
    const catalog = botCommandCatalog();
    const summary = botCommandSummary();
    const byCategory = Object.fromEntries(summary.byCategory.map((category) => [category.name, category.count]));
    expect(byCategory).toEqual({
      Outils: 197,
      Jeux: 70,
      Administration: 45,
      Moderation: 29,
      Serveur: 13,
      Automod: 14,
      Owner: 14,
      Tickets: 12,
      Membres: 9,
      Accueil: 6,
      Activite: 5,
      Tirages: 1,
    });
    expect(summary.byCategory.reduce((sum, category) => sum + category.count, 0)).toBe(415);
    expect(summary.byPermission).toEqual({ member: 347, moderator: 22, admin: 43, owner: 3, custom: 0 });
    expect(summary.byStatus).toEqual({ implemented: 415, preview: 0, planned: 0 });
    expect(summary.total).toBe(415);
    expect(summary.slash).toBe(415);
    expect(catalog.filter((entry) => !entry.slash)).toEqual([]);
  });

  it('garde le référentiel documenté cohérent avec les compteurs et les 23 ignorées', () => {
    const doc = read('docs/referentiel-commandes.md');
    expect(doc).toContain('415 commandes');
    expect(doc).toContain('435 commandes disponibles');
    expect(doc).toContain('223 uniques');
    expect(doc).toContain('23 ignorées');
    expect(doc).toContain('Outils 197');
    expect(doc).toContain('membre 347');
    expect(doc).toContain('implémentée 415');
    for (const name of IGNORED_SLASH) expect(doc).toContain(name);
  });

  it('conserve une couverture d aide sans commande fantome', () => {
    const catalog = botCommandCatalog();
    const coverage = auditHelpCoverage(catalog);
    expect(coverage.unknownInHelp).toEqual([]);
    expect(coverage.coveredBySubgroups).toBeGreaterThanOrEqual(400);
    expect(coverage.missingFromSubgroups.length).toBeLessThanOrEqual(40);
    expect(coverage.coveredBySubgroups + coverage.missingFromSubgroups.length).toBe(catalog.length);
    expect(catalog.find((entry) => entry.name === 'niveau')?.module).toBe('bot:niveaux');
    expect(catalog.find((entry) => entry.name === 'progression')).toBeUndefined();
  });
});
