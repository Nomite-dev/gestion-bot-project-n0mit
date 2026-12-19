import { describe, expect, it } from 'vitest';
import manifest from './index';
import { formatClockMinutes, isSchoolDay, nextBellLabel, normalizeSchoolName, parseClockMinutes } from './helpers';

describe('extension school-rp — chargement conforme au SDK', () => {
  it('charge le manifeste isolé avec un identifiant et une version valides', () => {
    expect(manifest.id).toBe('school-rp');
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(manifest.premium).toBe(true);
    expect(manifest.defaultEnabled).toBe(false);
    expect(manifest.dependsOn).toEqual([]);
    expect(manifest.commands.map((c) => c.data.name)).toEqual(['school-rp']);
  });
  it('valide les réglages par défaut et les réglages invalides', () => {
    expect(manifest.settingsSchema).toBeDefined();
    const parsed = manifest.settingsSchema?.safeParse({});
    expect(parsed?.success).toBe(true);
    expect(manifest.settingsSchema?.safeParse({ morningBell: '25:99' }).success).toBe(false);
  });
  it('expose des helpers purs testables', () => {
    expect(normalizeSchoolName('  Lycée   Nomite ')).toEqual({ ok: true, value: 'Lycée Nomite' });
    expect(normalizeSchoolName('x').ok).toBe(false);
    expect(parseClockMinutes('08:30')).toBe(510);
    expect(parseClockMinutes('29:00')).toBeNull();
    expect(formatClockMinutes(510)).toBe('08:30');
    expect(isSchoolDay(new Date('2026-12-21T00:00:00Z'))).toBe(true);
    expect(isSchoolDay(new Date('2026-12-20T00:00:00Z'))).toBe(false);
    expect(nextBellLabel(500, ['08:00', '10:00'])).toBe('10:00');
    expect(nextBellLabel(700, ['08:00', '10:00'])).toBe('08:00');
  });
});
