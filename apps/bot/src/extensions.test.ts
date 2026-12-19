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

function setup(files: Record<string, string>) {
  root = mkdtempSync(join(tmpdir(), 'nomite-ext-'));
  vi.spyOn(process, 'cwd').mockReturnValue(root);
  const ext = join(root, 'ext');
  mkdirSync(ext, { recursive: true });
  for (const [folder, content] of Object.entries(files)) {
    mkdirSync(join(ext, folder), { recursive: true });
    writeFileSync(join(ext, folder, 'manifest.json'), content, 'utf8');
  }
  process.env.MODULES_DIR = ext;
}

describe('loadExtensions : chargement isolé', () => {
  it('charge une extension valide et remplace les variables de réponse', async () => {
    setup({ ok: JSON.stringify({ name: 'Bonjour', version: '1.0.0', category: 'Outils', commands: [{ name: 'bonjour', description: 'Saluer', response: 'Salut {membre} sur {serveur}' }] }) });
    const logger = { warn: vi.fn() };
    const result = loadExtensions(logger);
    expect(result.extensions).toHaveLength(1);
    expect(result.extensions[0]).toMatchObject({ id: 'ok', commands: 1 });
    expect(result.commands).toHaveLength(1);
    const out = await result.commands[0]!.run({ guild: { name: 'Serveur Test' }, member: { user: { username: 'Noim' } } } as never);
    expect(out.description).toBe('Salut Noim sur Serveur Test');
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('isole un JSON cassé et journalise sans bloquer les autres extensions', () => {
    setup({
      bon: JSON.stringify({ name: 'Bon', commands: [{ name: 'ok', description: 'OK' }] }),
      casse: '{ pas du json',
    });
    const logger = { warn: vi.fn() };
    const result = loadExtensions(logger);
    expect(result.commands.map((c) => c.name)).toEqual(['ok']);
    const broken = result.extensions.find((e) => e.id === 'casse');
    expect(broken?.error).toBeTruthy();
    expect(logger.warn).toHaveBeenCalledWith('Extension en erreur', expect.objectContaining({ extension: 'casse' }));
  });

  it('refuse une permission inconnue et les commandes en double entre extensions', () => {
    setup({
      perm: JSON.stringify({ name: 'Perm', commands: [{ name: 'danger', description: 'x', permission: 'superadmin' }] }),
      a: JSON.stringify({ name: 'A', commands: [{ name: 'doublon', description: 'un' }] }),
      b: JSON.stringify({ name: 'B', commands: [{ name: 'doublon', description: 'deux' }] }),
    });
    const logger = { warn: vi.fn() };
    const result = loadExtensions(logger);
    expect(result.extensions.find((e) => e.id === 'perm')?.error).toMatch(/permission inconnue/);
    expect(result.commands.filter((c) => c.name === 'doublon')).toHaveLength(1);
    expect(logger.warn).toHaveBeenCalledWith('Commande d’extension en double, ignorée', expect.objectContaining({ command: 'doublon' }));
  });

  it('refuse un manifeste sans nom ou avec commands non tableau', () => {
    setup({
      sansnom: JSON.stringify({ commands: [] }),
      mauvais: JSON.stringify({ name: 'Mauvais', commands: 'non' }),
    });
    const result = loadExtensions({ warn: vi.fn() });
    expect(result.extensions.every((e) => e.error)).toBe(true);
    expect(result.commands).toHaveLength(0);
  });

  it('isole une erreur d’exécution d’une commande d’extension', async () => {
    setup({ ok: JSON.stringify({ name: 'Bonjour', commands: [{ name: 'bonjour', description: 'Saluer', response: 'Salut {membre}' }] }) });
    const logger = { warn: vi.fn() };
    const result = loadExtensions(logger);
    const out = await result.commands[0]!.run(undefined as never);
    expect(out.title).toBe('Extension en erreur');
    expect(logger.warn).toHaveBeenCalledWith('Erreur d’exécution d’une commande d’extension', expect.objectContaining({ extension: 'ok', command: 'bonjour' }));
  });
});
