import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();

/**
 * Plafond mesure le 23 decembre 2026 : 223 occurrences de `ephemeral:` dans 26
 * fichiers de production. Toute baisse est acceptee, toute hausse doit etre
 * documentee dans docs/v2-117-ephemeral-residuel.md avant de relever le plafond.
 */
const PLAFOND = 223;

/** Fichiers autorises a conserver la cle `ephemeral:` (inventaire V2-117). */
const AUTORISES = new Set([
  'apps/bot/src/context-menu-actions.ts',
  'apps/bot/src/context-menu-runtime.ts',
  'apps/bot/src/context-menus.ts',
  'apps/bot/src/help-interactions.ts',
  'apps/bot/src/help-router.ts',
  'apps/bot/src/manager.ts',
  'apps/bot/src/partners-interactions.ts',
  'apps/bot/src/partners-notices.ts',
  'modules/antiraid/src/index.ts',
  'modules/automod/src/index.ts',
  'modules/embed-studio/src/index.ts',
  'modules/giveaways/src/index.ts',
  'modules/logs/src/index.ts',
  'modules/niveau/src/index.ts',
  'modules/ping/src/index.ts',
  'modules/rappels/src/index.ts',
  'modules/roles/src/index.ts',
  'modules/sanctions/src/index.ts',
  'modules/school-rp/src/index.ts',
  'modules/sondages/src/index.ts',
  'modules/starboard/src/index.ts',
  'modules/suggestions/src/index.ts',
  'modules/tickets/src/index.ts',
  'modules/verification/src/index.ts',
  'modules/vocal-temp/src/index.ts',
  'modules/welcome/src/index.ts',
]);

function fichiersProduction(): string[] {
  const trouves: string[] = [];
  const parcourir = (relatif: string): void => {
    const absolu = join(ROOT, relatif);
    for (const entree of readdirSync(absolu, { withFileTypes: true })) {
      if (entree.name === 'node_modules' || entree.name === 'dist') continue;
      const enfant = relatif + '/' + entree.name;
      if (entree.isDirectory()) parcourir(enfant);
      else if (enfant.endsWith('.ts') && !enfant.endsWith('.test.ts') && !enfant.endsWith('.d.ts')) trouves.push(enfant);
    }
  };
  for (const racine of ['apps', 'modules', 'packages']) {
    try {
      parcourir(racine);
    } catch {
      // racine absente dans certains environnements de test : ignoree.
    }
  }
  return trouves;
}

function occurrences(chemin: string): number {
  return (readFileSync(join(ROOT, chemin), 'utf8').match(/ephemeral:/g) ?? []).length;
}

describe('V2-117 : inventaire des occurrences ephemeral residuelles', () => {
  it('plafonne les occurrences de production et n accepte que les fichiers inventorie', () => {
    const porteurs = fichiersProduction()
      .map((chemin) => ({ chemin, nombre: occurrences(chemin) }))
      .filter((entree) => entree.nombre > 0);
    const total = porteurs.reduce((somme, entree) => somme + entree.nombre, 0);
    expect(total).toBeLessThanOrEqual(PLAFOND);
    const horsInventaire = porteurs.filter((entree) => !AUTORISES.has(entree.chemin)).map((entree) => entree.chemin);
    expect(horsInventaire).toEqual([]);
  });

  it('garde les modules Components V2 et le socle sans aucun ephemeral', () => {
    const cibles = fichiersProduction().filter((chemin) => chemin.endsWith('-v2.ts') || chemin.endsWith('components-v2-compat.ts'));
    expect(cibles.length).toBeGreaterThan(0);
    const porteurs = cibles.filter((chemin) => occurrences(chemin) > 0);
    expect(porteurs).toEqual([]);
  });
});
