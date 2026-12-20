import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadExtensions } from './extensions';
import { findCommand } from './commands';

let temp = '';
afterEach(() => {
  vi.restoreAllMocks();
  if (temp) rmSync(temp, { recursive: true, force: true });
  temp = '';
  delete process.env.MODULES_DIR;
});

const manifestPath = join(process.cwd(), 'apps/bot/extensions/reglement/manifest.json');

function setupRealManifest() {
  temp = mkdtempSync(join(tmpdir(), 'nomite-v223-'));
  vi.spyOn(process, 'cwd').mockReturnValue(temp);
  const ext = join(temp, 'ext');
  mkdirSync(join(ext, 'reglement'), { recursive: true });
  writeFileSync(join(ext, 'reglement', 'manifest.json'), readFileSync(manifestPath, 'utf8'), 'utf8');
  process.env.MODULES_DIR = ext;
}

describe('gabarit et routage partenariat V2-23', () => {
  it('porte un titre et un texte propres à partenariat', () => {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { commands: Array<{ name: string; title?: string; description: string; response?: string }> };
    const command = manifest.commands.find((c) => c.name === 'partenariat');
    expect(command?.title).toBe('Partenariat');
    expect(command?.description).toMatch(/partenariat/i);
    expect(command?.response).toMatch(/partenariat/i);
    expect(command?.response).not.toMatch(/Règlement de/i);
  });

  it('loadExtensions utilise le titre de la commande et non le nom de l’extension', async () => {
    setupRealManifest();
    const result = loadExtensions({ warn: vi.fn() });
    const partenariat = result.commands.find((c) => c.name === 'partenariat');
    expect(partenariat).toBeTruthy();
    const out = await partenariat!.run({ guild: { name: 'Serveur Test' }, member: { user: { username: 'Noim' } } } as never, undefined as never);
    expect(out.title).toBe('Partenariat');
    expect(out.description).toContain('partenariat');
    expect(out.title).not.toMatch(/v1\.0\.0/);
    const reglement = result.commands.find((c) => c.name === 'reglement');
    const regOut = await reglement!.run({ guild: { name: 'Serveur Test' }, member: null } as never, undefined as never);
    expect(regOut.title).toBe('Règlement');
    expect(regOut.description).toContain('Règlement de Serveur Test');
  });

  it('le catalogue résout ?partenariat vers le bon gabarit', async () => {
    const command = findCommand('partenariat');
    expect(command).toBeTruthy();
    const out = await command!.run({ guild: { name: 'Serveur Test' }, member: { user: { username: 'Noim' } } } as never, undefined as never);
    expect(out.title).toBe('Partenariat');
    expect(out.description).toContain('partenariat');
    expect(String(out.title)).not.toMatch(/Reglement/i);
  });
});
