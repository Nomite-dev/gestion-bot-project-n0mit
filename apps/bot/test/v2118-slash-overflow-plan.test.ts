import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@nomite/database', () => ({
  prisma: new Proxy({}, {
    get: () => ({
      findMany: vi.fn(async () => []),
      findUnique: vi.fn(async () => null),
      findFirst: vi.fn(async () => null),
      create: vi.fn(async () => ({})),
      upsert: vi.fn(async () => ({})),
      update: vi.fn(async () => ({})),
      delete: vi.fn(async () => true),
      deleteMany: vi.fn(async () => ({ count: 0 })),
      count: vi.fn(async () => 0),
    }),
  }),
  sanctionEvents: { on: () => {} },
}));

import {
  SLASH_LIMITS,
  SLASH_PREFIX_ONLY_COUNTS,
  SLASH_PREFIX_ONLY_DOCUMENTED,
} from '../src/slash-report';

const DOC_PATH = 'docs/v2-118-cadrage-commandes-slash.md';
const doc = readFileSync(join(process.cwd(), DOC_PATH), 'utf8');

function fencedBlockAfter(marker: string): string[] {
  const start = doc.indexOf(marker);
  if (start < 0) throw new Error('section absente: ' + marker);
  const rest = doc.slice(start);
  const open = rest.indexOf('```');
  if (open < 0) throw new Error('bloc absent: ' + marker);
  const close = rest.indexOf('```', open + 3);
  if (close < 0) throw new Error('bloc non ferme: ' + marker);
  return rest
    .slice(open + 3, close)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

describe('V2-118 - cadrage des 23 commandes slash hors limite', () => {
  it('documente exactement les 23 commandes dans l ordre du plan', () => {
    const listed = fencedBlockAfter('## Liste des 23 commandes concernees');
    expect(listed).toEqual([...SLASH_PREFIX_ONLY_DOCUMENTED]);
    expect(listed).toHaveLength(SLASH_PREFIX_ONLY_COUNTS.ignored);
  });

  it('repartit les 23 commandes en familles disjointes et completes', () => {
    const lines = fencedBlockAfter('## Repartition par famille');
    expect(lines.length).toBe(4);
    const seen = new Set<string>();
    for (const line of lines) {
      const [family, names] = line.split('|');
      expect(family.length).toBeGreaterThan(0);
      expect(names.length).toBeGreaterThan(0);
      for (const name of names.split(',').map((value) => value.trim())) {
        expect(SLASH_PREFIX_ONLY_DOCUMENTED).toContain(name);
        expect(seen.has(name)).toBe(false);
        seen.add(name);
      }
    }
    expect(seen.size).toBe(23);
    expect([...seen].sort()).toEqual([...SLASH_PREFIX_ONLY_DOCUMENTED].sort());
  });

  it('rappelle les invariants, les limites et la decision de statu quo', () => {
    expect(doc).toContain('435 / 223 / 23');
    expect(doc).toContain(String(SLASH_LIMITS.global));
    expect(doc).toContain(String(SLASH_LIMITS.perGuild));
    expect(doc).toContain(String(SLASH_LIMITS.subcommandsPerParent));
    expect(doc).toMatch(/option C/i);
    expect(doc).toMatch(/aucun alias/i);
    expect(doc).toMatch(/aucune commande n'est supprimee/i);
  });

  it('declare les fichiers coeurs et les gardes laisses intacts', () => {
    for (const file of ['bots.ts', 'http.ts', 'packs.ts', 'packs3.ts']) {
      expect(doc).toContain(file);
    }
    expect(doc).toMatch(/25 migrations/i);
    expect(doc).toMatch(/aucune migration/i);
    expect(doc).toMatch(/v2118-slash-overflow-plan\.test\.ts/);
  });

  it('ne contient aucun secret ni jeton', () => {
    expect(doc).not.toMatch(/sk_live|gsk_live|Bearer\s+[A-Za-z0-9._-]{15,}|api[-_]?key\s*[:=]|mfa\.[\w-]{20,}|ghp_[A-Za-z0-9]{20,}|xoxb-/i);
  });
});
