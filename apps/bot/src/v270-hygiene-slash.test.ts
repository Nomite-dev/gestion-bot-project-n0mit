import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { COMMANDS, REGISTRY, SLASH_JSON } from './commands';
import { SLASH_COMMAND_GROUPS, SLASH_SUBCOMMAND_LIMIT } from './slash-groups';
import { planSlashSync } from './slash-sync';

const bad = new RegExp(['\\u00c3[\\u0080-\\u00bf]', '\\u00e2\\u0080[\\u0098-\\u009d]'].join('|'));
const rappelPayload = {
  name: 'rappel',
  description: 'Créer, lister ou annuler un rappel personnel borné.',
  options: [{ type: 3, name: 'action', description: 'Action', required: true }],
};
const autresModules = Array.from({ length: 19 }, (_, i) => ({
  name: 'module-neutre-' + String(i + 1).padStart(2, '0'),
  description: 'Commande de module existante',
}));

describe('V2-70 — hygiène UTF-8, alias et slash stables', () => {
  it('ne laisse aucun motif de mojibake dans les fichiers touchés', () => {
    const files = [
      'apps/bot/src/changelog.ts',
      'apps/bot/src/v270-actions-lot2.test.ts',
      'apps/bot/src/v270-hygiene-slash.test.ts',
      'docs/v2-70-actions-lot2.md',
    ];
    for (const rel of files) {
      const text = readFileSync(join(process.cwd(), rel), 'utf8');
      expect(text.length, rel).toBeGreaterThan(20);
      expect(bad.test(text), rel).toBe(false);
    }
    expect(readFileSync(join(process.cwd(), 'docs/v2-70-actions-lot2.md'), 'utf8')).toContain('vérification');
  });

  it('conserve des alias uniques vers des handlers canoniques sans collision', () => {
    expect(REGISTRY.duplicates).toEqual([]);
    expect(REGISTRY.invalid).toEqual([]);
    expect(REGISTRY.aliasConflicts).toEqual([]);
    const aliases: Array<[string, string]> = [
      ['couleur-role', 'rolecolor'],
      ['renommer-role', 'renamerole'],
      ['supprimer-role', 'delrole'],
      ['demute', 'unmute'],
      ['role-temporaire', 'temprole'],
    ];
    for (const [alias, canonical] of aliases) {
      expect(REGISTRY.has(alias), alias).toBe(false);
      expect(REGISTRY.get(alias)?.name, alias).toBe(canonical);
      expect(COMMANDS.filter((item) => item.name === canonical), canonical).toHaveLength(1);
    }
  });

  it('garde exactement 435 disponibles, 223 uniques et 23 ignorées', () => {
    const plan = planSlashSync({ moduleCommands: [rappelPayload, ...autresModules], botCommands: SLASH_JSON });
    expect(plan.counts.available).toBe(435);
    expect(plan.counts.unique).toBe(223);
    expect(plan.counts.skipped).toBe(23);
    const names = new Set(plan.skipped.map((item) => item.name));
    expect(names.has('outils-finance')).toBe(true);
    expect(names.has('outils-nombres')).toBe(true);
    expect(names.has('outils-dates')).toBe(false);
    expect(SLASH_COMMAND_GROUPS.every((group) => group.children.length <= SLASH_SUBCOMMAND_LIMIT)).toBe(true);
  });
});
