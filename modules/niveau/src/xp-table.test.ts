import { describe, expect, it } from 'vitest';
import { isMissingXpTableError } from './xp-table';

describe('V2-54 — garde-fou table XP', () => {
  it('détecte une table levels/Level absente (Prisma ou SQL brut)', () => {
    expect(isMissingXpTableError(new Error('The table `public.Level` does not exist in the current database.'))).toBe(true);
    expect(isMissingXpTableError(new Error('The table `public.levels` does not exist in the current database.'))).toBe(true);
    expect(isMissingXpTableError('relation "public.levels" does not exist')).toBe(true);
  });
  it('ignore les autres erreurs métier', () => {
    expect(isMissingXpTableError(new Error('Unique constraint failed on the fields: (idempotencyKey)'))).toBe(false);
    expect(isMissingXpTableError('timeout')).toBe(false);
    expect(isMissingXpTableError(null)).toBe(false);
  });
});
