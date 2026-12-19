import { access, readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Logger, ModuleManifest } from '@nomite/core';

/** Parcourt MODULES_DIR : chaque sous-dossier avec un package.json est un module. */
export async function discoverModules(dir: string, logger: Logger): Promise<ModuleManifest[]> {
  const root = resolve(dir);
  const entries = await readdir(root, { withFileTypes: true });
  const found: ModuleManifest[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const folder = join(root, entry.name);
    // Les extensions « manifest.json » (sans code) sont gérées ailleurs : on les saute sans bruit.
    if (!(await access(join(folder, 'package.json')).then(() => true, () => false))) continue;
    try {
      const pkg = JSON.parse(await readFile(join(folder, 'package.json'), 'utf8')) as { main?: string };
      const file = join(folder, pkg.main ?? 'src/index.ts');
      const imported = await import(pathToFileURL(file).href);
      if (!imported.default) throw new Error('aucun export par défaut');
      found.push(imported.default as ModuleManifest);
    } catch (err) {
      // Un module cassé ne doit jamais empêcher le bot de démarrer.
      logger.error('Module ignoré (chargement impossible)', { folder: entry.name, error: String(err) });
    }
  }
  return found;
}
