import { describe, expect, it } from 'vitest';
import {
  addCourse,
  coursesForDay,
  coursesOverlap,
  dayLabel,
  formatCourseLine,
  nextCourse,
  normalizeCourse,
  parseSchoolDay,
  planWeek,
  removeCourse,
  type Course,
} from './schedule';

function course(input: { id: string; name: string; day: 1 | 2 | 3 | 4 | 5; start: string; end: string }): Course {
  const parsed = normalizeCourse(input);
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.value;
}

describe('school-rp v2 — cours, emploi du temps et planification', () => {
  it('normalise les jours et les libellés', () => {
    expect(parseSchoolDay('lundi')).toBe(1);
    expect(parseSchoolDay('VENDREDI')).toBe(5);
    expect(parseSchoolDay('3')).toBe(3);
    expect(parseSchoolDay('fr')).toBeNull();
    expect(dayLabel(2)).toBe('Mardi');
  });

  it('valide un cours et rejette les entrées invalides', () => {
    const ok = normalizeCourse({ id: 'c1', name: '  Mathématiques  ', day: 1, start: '08:00', end: '09:00', room: ' B12 ', teacher: 'M. Dupont' });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.value.name).toBe('Mathématiques');
      expect(ok.value.room).toBe('B12');
      expect(formatCourseLine(ok.value)).toContain('08:00-09:00 Mathématiques');
    }
    expect(normalizeCourse({ name: 'x', day: 1, start: '08:00', end: '09:00' }).ok).toBe(false);
    expect(normalizeCourse({ name: 'Histoire', day: 1, start: '25:00', end: '09:00' }).ok).toBe(false);
    expect(normalizeCourse({ name: 'Histoire', day: 1, start: '10:00', end: '09:00' }).ok).toBe(false);
  });

  it('détecte les chevauchements et gère ajout/retrait', () => {
    const a = course({ id: 'a', name: 'Français', day: 1, start: '08:00', end: '10:00' });
    const b = course({ id: 'b', name: 'Physique', day: 1, start: '09:30', end: '11:00' });
    const c = course({ id: 'c', name: 'Anglais', day: 1, start: '10:00', end: '11:00' });
    expect(coursesOverlap(a, b)).toBe(true);
    expect(coursesOverlap(a, c)).toBe(false);
    const added = addCourse([a], c);
    expect(added.ok).toBe(true);
    if (added.ok) expect(added.courses).toHaveLength(2);
    const conflict = addCourse([a], b);
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) expect(conflict.conflict.id).toBe('a');
    expect(removeCourse([a, c], 'a').map((x) => x.id)).toEqual(['c']);
  });

  it('construit l’emploi du temps trié et la semaine', () => {
    const late = course({ id: 'late', name: 'SVT', day: 2, start: '14:00', end: '15:00' });
    const early = course({ id: 'early', name: 'Maths', day: 2, start: '08:00', end: '09:00' });
    expect(coursesForDay([late, early], 2).map((x) => x.id)).toEqual(['early', 'late']);
    const week = planWeek([late, early]);
    expect(week).toHaveLength(5);
    expect(week[1]?.label).toBe('Mardi');
    expect(week[1]?.courses).toHaveLength(2);
    expect(week[0]?.courses).toEqual([]);
  });

  it('planifie le prochain cours et gère le passage au jour suivant', () => {
    const monday = course({ id: 'm', name: 'Maths', day: 1, start: '08:00', end: '09:00' });
    const tuesday = course({ id: 't', name: 'Anglais', day: 2, start: '09:00', end: '10:00' });
    expect(nextCourse([monday, tuesday], 1, 420)?.id).toBe('m');
    expect(nextCourse([monday, tuesday], 1, 540)?.id).toBe('t');
    expect(nextCourse([monday, tuesday], 5, 600)?.id).toBe('m');
    expect(nextCourse([], 1, 0)).toBeNull();
  });
});
