import { describe, expect, it } from 'vitest';
import { checkCounterAlignment, countByVisibility, filterCommands, listCategories, moduleBreakdown } from './command-explorer';
import { COMMAND_CATALOG_SNAPSHOT } from './command-catalog-data';
import { isSecretKey, maskSecrets, prettySafe } from './dashboard-format';
import { normalizeManagerModules } from './module-health';

describe('panel — exploration du référentiel', () => {
  it('aligne les compteurs sur le référentiel de 437 commandes', () => {
    const alignment = checkCounterAlignment(COMMAND_CATALOG_SNAPSHOT);
    expect(alignment.aligned).toBe(true);
    expect(alignment.total).toBe(437);
    expect(alignment.slash).toBe(437);
    expect(alignment.labels).toContain('436 implémentées');
  });
  it('filtre par texte accentué, catégorie, permission, module et statut', () => {
    expect(filterCommands(COMMAND_CATALOG_SNAPSHOT, { text: 'bannir' }).some((c) => c.name === 'ban' || c.description.toLowerCase().includes('bannir'))).toBe(true);
    const admins = filterCommands(COMMAND_CATALOG_SNAPSHOT, { permission: 'admin' });
    expect(admins.length).toBe(58);
    expect(admins.every((c) => c.permissionLevel === 'admin')).toBe(true);
    expect(filterCommands(COMMAND_CATALOG_SNAPSHOT, { module: 'bot:niveaux' }).every((c) => c.module === 'bot:niveaux')).toBe(true);
    expect(filterCommands(COMMAND_CATALOG_SNAPSHOT, { status: 'preview' }).map((c) => c.name)).toEqual(['rolemenu']);
    expect(filterCommands(COMMAND_CATALOG_SNAPSHOT, { category: 'Outils', permission: 'member' }).every((c) => c.category === 'Outils' && c.permissionLevel === 'member')).toBe(true);
  });
  it('expose catégories et ventilation par module', () => {
    expect(listCategories(COMMAND_CATALOG_SNAPSHOT)).toContain('Outils');
    const mods = moduleBreakdown(COMMAND_CATALOG_SNAPSHOT);
    expect(mods.reduce((sum, item) => sum + item.commands, 0)).toBe(437);
    expect(mods.find((item) => item.id === 'bot')?.commands).toBeGreaterThan(0);
    expect(mods.find((item) => item.id === 'bot:niveaux')?.commands).toBe(4);
  });
  it('replie les gadgets en secondaire sans les retirer du catalogue', () => {
    const counts = countByVisibility(COMMAND_CATALOG_SNAPSHOT);
    expect(counts.primary + counts.secondary).toBe(437);
    expect(counts.secondary).toBeGreaterThan(200);
    const primary = filterCommands(COMMAND_CATALOG_SNAPSHOT, { visibility: 'primary' }).map((c) => c.name);
    const secondary = filterCommands(COMMAND_CATALOG_SNAPSHOT, { visibility: 'secondary' }).map((c) => c.name);
    expect(primary).toContain('ban');
    expect(primary).toContain('ticket');
    expect(primary).toContain('niveau');
    expect(primary).toContain('sondage');
    expect(primary).toContain('giveaway');
    expect(primary).toContain('automod');
    expect(primary).not.toContain('km-miles');
    expect(primary).not.toContain('pileouface');
    expect(secondary).toContain('km-miles');
    expect(secondary).toContain('pileouface');
    expect(filterCommands(COMMAND_CATALOG_SNAPSHOT, { text: 'km-miles' }).some((c) => c.name === 'km-miles')).toBe(true);
  });
});

describe('panel — masquage des secrets et santé modules', () => {
  it('masque les clés sensibles sans casser les identifiants utiles', () => {
    expect(isSecretKey('apiKey')).toBe(true);
    expect(isSecretKey('keyId')).toBe(false);
    const masked = maskSecrets({ keyId: 'k-123', apiKey: 'sk-live-secret', nested: { authorization: 'Bearer abc.def' }, note: 'token: topsecret' }) as Record<string, unknown>;
    expect(masked.keyId).toBe('k-123');
    expect(masked.apiKey).toBe('••••••');
    expect((masked.nested as Record<string, unknown>).authorization).toBe('••••••');
    expect(String(masked.note)).not.toContain('topsecret');
    expect(prettySafe({ password: 'p@ss' })).not.toContain('p@ss');
  });
  it('interprète cut:false et les erreurs de modules', () => {
    const view = normalizeManagerModules({ cutModules: 1, lastHeartbeatAt: '2026-12-20T00:00:00Z', modules: [{ id: 'logs', cut: false }, { id: 'tickets', cut: true, error: 'permission manquante' }] });
    expect(view.modules[0]).toEqual({ id: 'logs', cut: false, error: null, version: null });
    expect(view.modules[1]?.cut).toBe(true);
    expect(view.cutCount).toBe(1);
    expect(view.errors).toContain('tickets : permission manquante');
    expect(view.heartbeat).toBe('2026-12-20T00:00:00Z');
  });
});
