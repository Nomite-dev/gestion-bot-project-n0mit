import { describe, expect, it } from 'vitest';
import {
  auditCommandCatalog,
  buildCommandCatalog,
  buildCommandUsage,
  permissionLabel,
  permissionLevel,
  searchCommandCatalog,
  summarizeCommandCatalog,
  type CatalogCommandInput,
} from './command-catalog';

const sample: CatalogCommandInput[] = [
  { name: 'ban', category: 'Moderation', description: 'Bannit un membre.', alias: ['expulser'], permission: 4n, options: [{ name: 'membre', required: true }, { name: 'raison' }] },
  { name: 'ping', category: 'Outils', description: 'Latence du bot.', alias: ['pong'] },
  { name: 'config', category: 'Administration', description: 'Réglages du serveur.', permission: 32n, owner: false },
  { name: 'stats', category: 'Owner', description: 'Statistiques globales.', owner: true },
];

describe('référentiel unique des commandes', () => {
  it('classe les niveaux de permission et produit un libellé lisible', () => {
    expect(permissionLevel(4n)).toBe('moderator');
    expect(permissionLevel(8192n)).toBe('moderator');
    expect(permissionLevel(268435456n)).toBe('admin');
    expect(permissionLevel(null)).toBe('member');
    expect(permissionLevel(undefined, true)).toBe('owner');
    expect(permissionLabel(4n)).toBe('Bannir des membres');
    expect(permissionLabel(null)).toBe('Tout membre');
    expect(permissionLabel(null, true)).toBe('Propriétaire du bot');
  });

  it('construit un usage réel depuis les options requises et facultatives', () => {
    expect(buildCommandUsage('ban', [{ name: 'membre', required: true }, { name: 'raison' }])).toBe('/ban <membre> [raison]');
    expect(buildCommandUsage('ping')).toBe('/ping');
    expect(buildCommandUsage('ban', [{ name: 'membre', required: true }], '!')).toBe('!ban <membre>');
  });

  it('produit une entrée complète par commande avec statut et module', () => {
    const entries = buildCommandCatalog(sample, { module: 'bot', statusOverrides: { ping: 'preview' }, moduleOverrides: { stats: 'owner-core' } });
    expect(entries).toHaveLength(4);
    expect(entries[0]).toMatchObject({ name: 'ban', usage: '/ban <membre> [raison]', permissionLevel: 'moderator', permissionLabel: 'Bannir des membres', status: 'implemented', module: 'bot', slash: true });
    expect(entries[1]).toMatchObject({ name: 'ping', status: 'preview', permissionLevel: 'member' });
    expect(entries[2]).toMatchObject({ name: 'config', permissionLevel: 'admin' });
    expect(entries[3]).toMatchObject({ name: 'stats', permissionLevel: 'owner', module: 'owner-core' });
  });

  it('détecte les doublons, alias morts et alias en double', () => {
    const entries = buildCommandCatalog([
      { name: 'mute', category: 'Moderation', description: 'Mute', alias: ['tempmute'] },
      { name: 'tempmute', category: 'Moderation', description: 'Mute temporaire' },
      { name: 'roledel', category: 'Administration', description: 'Retire un rôle', alias: ['delrole'] },
      { name: 'delrole', category: 'Administration', description: 'Supprime un rôle' },
      { name: 'a', category: 'Outils', description: 'A', alias: ['x'] },
      { name: 'b', category: 'Outils', description: 'B', alias: ['x'] },
      { name: 'a', category: 'Outils', description: 'Doublon' },
    ]);
    const audit = auditCommandCatalog(entries);
    expect(audit.duplicateNames).toEqual(['a']);
    expect(audit.deadAliases).toHaveLength(2);
    expect(audit.deadAliases[0]).toMatchObject({ command: 'mute', alias: 'tempmute', owner: 'tempmute' });
    expect(audit.deadAliases[1]).toMatchObject({ command: 'roledel', alias: 'delrole', owner: 'delrole' });
    expect(audit.duplicateAliases).toEqual([{ alias: 'x', first: 'a', second: 'b' }]);
  });

  it('résume les statuts, permissions et catégories', () => {
    const summary = summarizeCommandCatalog(buildCommandCatalog(sample, { statusOverrides: { ping: 'preview' } }));
    expect(summary.total).toBe(4);
    expect(summary.slash).toBe(4);
    expect(summary.byStatus).toEqual({ implemented: 3, preview: 1, planned: 0 });
    expect(summary.byPermission).toEqual({ member: 1, moderator: 1, admin: 1, owner: 1, custom: 0 });
    expect(summary.byCategory.find((c) => c.name === 'Moderation')).toEqual({ name: 'Moderation', count: 1 });
  });

  it('recherche sans accents sur nom, description, alias et usage, avec filtres', () => {
    const entries = buildCommandCatalog(sample);
    expect(searchCommandCatalog(entries, { text: 'reGLages' }).map((e) => e.name)).toEqual(['config']);
    expect(searchCommandCatalog(entries, { text: 'expulser' }).map((e) => e.name)).toEqual(['ban']);
    expect(searchCommandCatalog(entries, { permission: 'owner' }).map((e) => e.name)).toEqual(['stats']);
    expect(searchCommandCatalog(entries, { category: 'Outils', text: 'latence' }).map((e) => e.name)).toEqual(['ping']);
    expect(searchCommandCatalog(entries, { status: 'planned' })).toEqual([]);
  });
});
