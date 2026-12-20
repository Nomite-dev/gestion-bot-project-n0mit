import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadExtensions } from './extensions';

let root = '';
afterEach(() => {
  vi.restoreAllMocks();
  if (root) rmSync(root, { recursive: true, force: true });
  root = '';
  delete process.env.MODULES_DIR;
});

function manifest(folder: string, value: unknown, dir: string) {
  mkdirSync(join(dir, folder), { recursive: true });
  writeFileSync(join(dir, folder, 'manifest.json'), typeof value === 'string' ? value : JSON.stringify(value), 'utf8');
}

describe('contrat extensions : limites, permissions et priorité des répertoires', () => {
  it('refuse plus de 50 commandes et les doublons internes au manifeste', () => {
    root = mkdtempSync(join(tmpdir(), 'nomite-ext-contract-'));
    const ext = join(root, 'ext');
    mkdirSync(ext, { recursive: true });
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    process.env.MODULES_DIR = ext;
    manifest('trop', {
      name: 'Trop',
      commands: Array.from({ length: 51 }, (_, i) => ({ name: `cmd-${i}`, description: 'x' })),
    }, ext);
    manifest('doublon', {
      name: 'Doublon',
      commands: [{ name: 'meme', description: 'un' }, { name: 'meme', description: 'deux' }],
    }, ext);
    manifest('valide', {
      name: 'Valide',
      commands: [{ name: 'salon', description: 'Gérer', permission: 'manageguild' }],
    }, ext);

    const logger = { warn: vi.fn() };
    const result = loadExtensions(logger);
    expect(result.extensions.find((e) => e.id === 'trop')?.error).toMatch(/50 commandes maximum/);
    expect(result.extensions.find((e) => e.id === 'doublon')?.error).toMatch(/commande en double/);
    const valid = result.extensions.find((e) => e.id === 'valide');
    expect(valid).toMatchObject({ commands: 1 });
    expect(valid?.error).toBeUndefined();
    expect(result.commands).toHaveLength(1);
    expect(result.commands[0]?.permission).toBe(32n);
  });

  it('priorise MODULES_DIR puis complète avec le répertoire de repli sans charger deux fois un même identifiant', () => {
    root = mkdtempSync(join(tmpdir(), 'nomite-ext-contract-'));
    const primary = join(root, 'primary');
    const fallback = join(root, 'apps', 'bot', 'extensions');
    mkdirSync(primary, { recursive: true });
    mkdirSync(fallback, { recursive: true });
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    process.env.MODULES_DIR = primary;
    manifest('partagee', { name: 'Primaire', commands: [{ name: 'cmd-primaire', description: 'primaire' }] }, primary);
    manifest('partagee', { name: 'Repli', commands: [{ name: 'cmd-repli', description: 'repli' }] }, fallback);
    manifest('repli-seul', { name: 'Repli seul', commands: [{ name: 'cmd-repli-seul', description: 'repli seul' }] }, fallback);

    const result = loadExtensions({ warn: vi.fn() });
    expect(result.extensions.filter((e) => e.id === 'partagee')).toHaveLength(1);
    expect(result.extensions.find((e) => e.id === 'partagee')?.manifest.name).toBe('Primaire');
    expect(result.commands.map((c) => c.name).sort()).toEqual(['cmd-primaire', 'cmd-repli-seul']);
  });
});
