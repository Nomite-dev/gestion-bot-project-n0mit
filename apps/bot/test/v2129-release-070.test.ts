import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@nomite/database', () => ({
  prisma: new Proxy({}, { get: () => ({ findMany: vi.fn(async () => []), findUnique: vi.fn(async () => null), findFirst: vi.fn(async () => null), create: vi.fn(async () => ({})), upsert: vi.fn(async () => ({})), update: vi.fn(async () => ({})), delete: vi.fn(async () => true), deleteMany: vi.fn(async () => ({ count: 0 })), count: vi.fn(async () => 0) }) }),
  sanctionEvents: { on: () => {} },
}));

import { CHANGELOG, VERSION, notesFor } from '../src/changelog';
import { REGISTRY, SLASH_JSON } from '../src/commands';
import { planSlashSync } from '../src/slash-sync';
import { loadAppEmojiManifest } from '../src/app-emojis';

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');
const releve070 = notesFor('0.7.0');

describe('V2-129 release 0.7.0 - nouvelles fonctions bot', () => {
  it('publie la version 0.7.0 en tete du changelog', () => {
    expect(VERSION).toBe('0.7.0');
    expect(VERSION).toBe(CHANGELOG[0]?.version);
    expect(notesFor().version).toBe('0.7.0');
    expect(releve070).toMatchObject({ version: '0.7.0', date: '2026-12-23' });
    expect(releve070.titre).toContain('0.7.0');
  });

  it('consolide les lots V2-124 a V2-128 sans retirer les notes precedentes', () => {
    const head = releve070.points.join(' ');
    for (const term of ['V2-124', 'V2-125', 'V2-126', 'V2-127', 'V2-128']) {
      expect(head, term).toContain(term);
    }
    for (const term of ['435 / 223 / 23', '25 migrations', 'emojis Lucide', 'Components V2', 'repli embed', 'masquage strict']) {
      expect(head, term).toContain(term);
    }
    expect(CHANGELOG.filter((entry) => entry.version === '0.7.0')).toHaveLength(1);
    expect(CHANGELOG.filter((entry) => entry.version === '0.6.0')).toHaveLength(1);
    expect(new Set(CHANGELOG.map((entry) => entry.version)).size).toBe(CHANGELOG.length);
  });

  it('documente la release 0.7.0 et les cinq lots', () => {
    const doc = read('docs/release-0.7.0.md');
    expect(doc).toContain('Release 0.7.0');
    expect(doc).toContain('V2-124');
    expect(doc).toContain('V2-128');
    expect(doc).toContain('sendSpecWithV2Fallback');
    for (const file of [
      'docs/v2-124-regles-automatisation-conditionnelles.md',
      'docs/v2-125-macros-staff.md',
      'docs/v2-126-planificateur-annonces-rappels.md',
      'docs/v2-127-reputation-membre.md',
      'docs/v2-128-autodiagnostic-modules.md',
    ]) {
      expect(read(file).length, file).toBeGreaterThan(500);
    }
  });

  it('conserve les invariants slash, migrations et emojis', () => {
    const rappelPayload = { name: 'rappel', description: 'Creer, lister ou annuler un rappel personnel borne.', options: [{ type: 3, name: 'action', description: 'Action', required: true, choices: [{ name: 'Creer', value: 'creer' }] }] };
    const autresModules = Array.from({ length: 19 }, (_, i) => ({ name: 'module-neutre-' + String(i + 1).padStart(2, '0'), description: 'Commande de module existante' }));
    const plan = planSlashSync({ moduleCommands: [rappelPayload, ...autresModules], botCommands: SLASH_JSON });
    expect(REGISTRY.all()).toHaveLength(415);
    expect(plan.counts.available).toBe(435);
    expect(plan.counts.unique).toBe(223);
    expect(plan.counts.skipped).toBe(23);

    const migrations = readdirSync(join(ROOT, 'packages/database/prisma/migrations'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && readFileSync(join(ROOT, 'packages/database/prisma/migrations', entry.name, 'migration.sql'), 'utf8').length > 0).length;
    expect(migrations).toBe(25);
    expect(loadAppEmojiManifest(join(ROOT, 'apps/bot/assets/app-emojis/manifest.json')).icons).toHaveLength(12);
  });

  it('livre les cinq modules 0.7.0 sans secret et sans commande ajoutee', () => {
    for (const file of [
      'apps/bot/src/automation-rules.ts',
      'apps/bot/src/staff-macros.ts',
      'apps/bot/src/announcement-planner.ts',
      'apps/bot/src/member-reputation.ts',
      'apps/bot/src/module-selfcheck.ts',
    ]) {
      expect(read(file).length, file).toBeGreaterThan(3000);
    }
    const secretRe = /sk_live_[A-Za-z0-9]{6,}|gsk_[A-Za-z0-9]{6,}|Bearer\s+[A-Za-z0-9._-]{10,}|postgres:\/\/[^\s]+|NT-[0-9A-F]{4}(?:-[0-9A-F]{4}){3}/i;
    expect(JSON.stringify(releve070)).not.toMatch(secretRe);
  });
});
