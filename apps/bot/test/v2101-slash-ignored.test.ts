import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@nomite/database', () => ({
  prisma: new Proxy({}, { get: () => ({ findMany: vi.fn(async () => []), findUnique: vi.fn(async () => null), findFirst: vi.fn(async () => null), create: vi.fn(async () => ({})), upsert: vi.fn(async () => ({})), update: vi.fn(async () => ({})), delete: vi.fn(async () => true), deleteMany: vi.fn(async () => ({ count: 0 })), count: vi.fn(async () => 0) }) }),
  sanctionEvents: { on: () => {} },
}));

import { CHANGELOG, VERSION } from '../src/changelog';
import { REGISTRY, SLASH_JSON } from '../src/commands';
import { planSlashSync } from '../src/slash-sync';
import {
  SLASH_LIMITS,
  SLASH_PREFIX_ONLY_COUNTS,
  SLASH_PREFIX_ONLY_DOCUMENTED,
  documentedSlashDiagnostic,
  summarizeSlashPlan,
} from '../src/slash-report';

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');

describe('V2-101 - documentation stricte des 23 commandes slash ignorees', () => {
  it('fige la liste exacte des 23 commandes et leurs compteurs documentes', () => {
    expect(SLASH_PREFIX_ONLY_DOCUMENTED).toHaveLength(23);
    expect(new Set(SLASH_PREFIX_ONLY_DOCUMENTED).size).toBe(23);
    expect(SLASH_PREFIX_ONLY_DOCUMENTED).toEqual([
      'annonce-idee', 'evenement', 'uuid', 'outils-nombres', 'procedure-ban', 'procedure-unban',
      'procedure-signalement', 'qui-contacter', 'ou-est-le-panneau', 'aide-vocal', 'aide-giveaway',
      'aide-sondages', 'aide-annonces', 'aide-modmail', 'aide-formulaires', 'outils-finance',
      'tirage-au-sort', 'melanger', 'fibonacci', 'nombre-premier', 'ppcm', 'hexadecimal', 'romain',
    ]);
    expect(SLASH_PREFIX_ONLY_DOCUMENTED.every((name) => /^[a-z0-9-]+$/.test(name))).toBe(true);
    expect(SLASH_PREFIX_ONLY_COUNTS).toEqual({ available: 435, unique: 223, global: 100, perGuild: 100, ignored: 23 });
    expect(SLASH_LIMITS).toEqual({ global: 100, perGuild: 100, subcommandsPerParent: 25 });
  });

  it('expose un diagnostic documente borne, sans secret et avec repli prefixe+aide', () => {
    const diag = documentedSlashDiagnostic();
    expect(diag).toMatchObject({
      version: 'V2-101', source: 'documented-snapshot', documented: true,
      limits: { global: 100, perGuild: 100, subcommandsPerParent: 25 },
      counts: { available: 435, unique: 223, global: 100, perGuild: 100, ignored: 23, duplicates: 0, groupedSubcommands: 0 },
      ignored: { count: 23, listTruncated: false, fallback: 'prefixe+aide', aliasesPreserved: true },
    });
    expect(diag.ignored.names).toEqual([...SLASH_PREFIX_ONLY_DOCUMENTED]);
    expect(diag.ignored.note).toContain('prefixe');
    expect(JSON.stringify(diag)).not.toMatch(/sk_live|gsk_live|Bearer\s+[A-Za-z0-9._-]{15,}|api[-_]?key\s*[:=]/i);
  });

  it('adapte le diagnostic au plan reel et borne la liste a 50 noms', () => {
    const plan = {
      counts: { available: 435, unique: 223, duplicates: 2, groupedSubcommands: 7, global: 100, perGuild: 100, skipped: 23 },
      skipped: SLASH_PREFIX_ONLY_DOCUMENTED.map((name) => ({ name, reason: 'limite Discord' })),
    };
    const diag = summarizeSlashPlan(plan);
    expect(diag).toMatchObject({ version: 'V2-101', source: 'runtime-plan', documented: true });
    expect(diag.counts).toMatchObject({ available: 435, unique: 223, ignored: 23, duplicates: 2, groupedSubcommands: 7 });
    expect(diag.ignored.names).toEqual([...SLASH_PREFIX_ONLY_DOCUMENTED]);
    expect(diag.ignored.listTruncated).toBe(false);
    const many = Array.from({ length: 60 }, (_, i) => ({ name: 'extra-' + i, reason: 'limite Discord' }));
    const big = summarizeSlashPlan({ counts: { ...plan.counts, skipped: 60 }, skipped: many });
    expect(big.documented).toBe(false);
    expect(big.ignored.count).toBe(60);
    expect(big.ignored.names).toHaveLength(50);
    expect(big.ignored.listTruncated).toBe(true);
  });

  it('conserve les compteurs 435 / 223 / 23 et les gardes version/migrations', () => {
    const rappelPayload = { name: 'rappel', description: 'Creer, lister ou annuler un rappel personnel borne.', options: [{ type: 3, name: 'action', description: 'Action', required: true, choices: [{ name: 'Creer', value: 'creer' }] }] };
    const autresModules = Array.from({ length: 19 }, (_, i) => ({ name: 'module-neutre-' + String(i + 1).padStart(2, '0'), description: 'Commande de module existante' }));
    const plan = planSlashSync({ moduleCommands: [rappelPayload, ...autresModules], botCommands: SLASH_JSON });
    expect(REGISTRY.all()).toHaveLength(415);
    expect(SLASH_JSON).toHaveLength(415);
    expect(plan.counts.available).toBe(435);
    expect(plan.counts.unique).toBe(223);
    expect(plan.counts.skipped).toBe(23);
    const diag = summarizeSlashPlan(plan);
    expect(diag.counts.ignored).toBe(23);
    expect(diag.ignored.names).toHaveLength(23);
    expect(VERSION).toBe('0.3.30');
    expect(VERSION).toBe(CHANGELOG[0]?.version);
    const migrations = readdirSync(join(ROOT, 'packages/database/prisma/migrations'), { withFileTypes: true }).filter((entry) => entry.isDirectory() && readFileSync(join(ROOT, 'packages/database/prisma/migrations', entry.name, 'migration.sql'), 'utf8').length > 0).length;
    expect(migrations).toBe(25);
  });

  it('cable le diagnostic dans /health, /api/diagnostics et la documentation', () => {
    const bots = read('apps/bot/src/bots.ts');
    const index = read('apps/bot/src/index.ts');
    const http = read('apps/bot/src/http.ts');
    const doc = read('docs/v2-101-commandes-slash-ignorees.md');
    expect(bots).toContain('slashDiagnostic(): SlashDiagnostic');
    expect(bots).toContain('summarizeSlashPlan(planSlashSync');
    expect(index).toContain('slash: runner.slashDiagnostic()');
    expect(http).toContain('slash?: unknown');
    expect(http).toContain('slash: bots.slashDiagnostic()');
    expect(doc).toContain('435 commandes disponibles');
    expect(doc).toContain('223 commandes uniques');
    for (const name of SLASH_PREFIX_ONLY_DOCUMENTED) expect(doc).toContain('`' + name + '`');
  });
});
