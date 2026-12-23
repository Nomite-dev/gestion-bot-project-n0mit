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
const releve050 = notesFor('0.5.0');

describe('V2-115 release 0.5.0 - cloture de la vague Components V2', () => {
  it('publie la version 0.5.0 avec une note de release dediee', () => {
    expect(releve050.version).toBe('0.5.0');
    expect(VERSION).toBe(CHANGELOG[0]?.version);
    expect(notesFor('0.5.0').version).toBe('0.5.0');
    expect(releve050).toMatchObject({ version: '0.5.0', date: '2026-12-23' });
    expect(releve050.titre).toContain('0.5.0');
    expect(releve050.titre).toContain('Components V2');
  });

  it('consolide les lots V2-105 a V2-114 sans retirer les notes precedentes', () => {
    const head = releve050.points.join(' ');
    for (const term of ['V2-105', 'V2-106', 'V2-107', 'V2-108', 'V2-109', 'V2-110', 'V2-111', 'V2-112', 'V2-113', 'V2-114']) {
      expect(head, term).toContain(term);
    }
    for (const term of ['sendSpecWithV2Fallback', '25 migrations', '435 / 223 / 23', 'emojis Lucide']) {
      expect(head, term).toContain(term);
    }
    expect(CHANGELOG.filter((entry) => entry.version === '0.5.0')).toHaveLength(1);
    expect(CHANGELOG.filter((entry) => entry.version === '0.4.0')).toHaveLength(1);
    expect(new Set(CHANGELOG.map((entry) => entry.version)).size).toBe(CHANGELOG.length);

    const doc = read('docs/release-0.5.0.md');
    expect(doc).toContain('Release 0.5.0');
    expect(doc).toContain('V2-105');
    expect(doc).toContain('V2-114');
    expect(doc).toContain('sendSpecWithV2Fallback');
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

    const secretRe = /sk_live_[A-Za-z0-9]{6,}|gsk_[A-Za-z0-9]{6,}|Bearer\s+[A-Za-z0-9._-]{10,}|postgres:\/\/[^\s]+|NT-[0-9A-F]{4}(?:-[0-9A-F]{4}){3}/i;
    expect(JSON.stringify(CHANGELOG[0])).not.toMatch(secretRe);
  });
});
