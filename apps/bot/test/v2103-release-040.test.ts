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

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');

describe('V2-103 release 0.4.0 - cloture du cycle V2-91 a V2-102', () => {
  it('publie la version applicative 0.4.0 avec une note de release dediee', () => {
    expect(VERSION).toBe('0.6.0');
    expect(VERSION).toBe(CHANGELOG[0]?.version);
    const release040 = CHANGELOG.find((entry) => entry.version === '0.4.0');
    expect(release040).toMatchObject({ version: '0.4.0', date: '2026-12-23' });
    expect(release040?.titre).toContain('0.4.0');
    expect(release040?.titre).toContain('V2-91');
    expect(release040?.titre).toContain('V2-102');
    expect(notesFor().version).toBe('0.6.0');
  });

  it('resume tout le cycle V2-91 a V2-102 sans retirer les notes precedentes', () => {
    const head = CHANGELOG.find((entry) => entry.version === '0.4.0')?.points.join(' ') ?? '';
    for (const term of ['BYOK', 'Execution', 'Triage', 'tokens', 'V2-96', 'V2-95', 'Coffre API', 'Slash-report', 'Export et audit', 'V2-102', '25 migrations', '435 / 223 / 23']) {
      expect(head).toContain(term);
    }
    expect(CHANGELOG.filter((entry) => entry.version === '0.4.0')).toHaveLength(1);
    expect(CHANGELOG.filter((entry) => entry.version === '0.3.30')).toHaveLength(1);
    expect(CHANGELOG.find((entry) => entry.version === '0.3.30')?.points.join(' ')).toContain('V2-96');
    expect(new Set(CHANGELOG.map((entry) => entry.version)).size).toBe(CHANGELOG.length);
    const doc = read('docs/release-0.4.0.md');
    expect(doc).toContain('Release 0.4.0');
    expect(doc).toContain('V2-91');
    expect(doc).toContain('V2-102');
  });

  it('conserve les invariants slash et migrations sans secret', () => {
    const rappelPayload = { name: 'rappel', description: 'Creer, lister ou annuler un rappel personnel borne.', options: [{ type: 3, name: 'action', description: 'Action', required: true, choices: [{ name: 'Creer', value: 'creer' }] }] };
    const autresModules = Array.from({ length: 19 }, (_, i) => ({ name: 'module-neutre-' + String(i + 1).padStart(2, '0'), description: 'Commande de module existante' }));
    const plan = planSlashSync({ moduleCommands: [rappelPayload, ...autresModules], botCommands: SLASH_JSON });
    expect(REGISTRY.all()).toHaveLength(415);
    expect(SLASH_JSON).toHaveLength(415);
    expect(plan.counts.available).toBe(435);
    expect(plan.counts.unique).toBe(223);
    expect(plan.counts.skipped).toBe(23);
    const migrations = readdirSync(join(ROOT, 'packages/database/prisma/migrations'), { withFileTypes: true }).filter((entry) => entry.isDirectory() && readFileSync(join(ROOT, 'packages/database/prisma/migrations', entry.name, 'migration.sql'), 'utf8').length > 0).length;
    expect(migrations).toBe(25);
    const secretRe = /sk_live_[A-Za-z0-9]{6,}|gsk_[A-Za-z0-9]{6,}|Bearer\s+[A-Za-z0-9._-]{10,}|postgres:\/\/[^\s]+|NT-[0-9A-F]{4}(?:-[0-9A-F]{4}){3}/i;
    expect(JSON.stringify(CHANGELOG[0])).not.toMatch(secretRe);
    expect(read('apps/bot/src/changelog.ts')).toContain("export const VERSION = '0.6.0'");
  });
});
