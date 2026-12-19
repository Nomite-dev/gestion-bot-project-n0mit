import { randomUUID } from 'node:crypto';
import { parseClockMinutes } from './helpers';

export type SchoolDay = 1 | 2 | 3 | 4 | 5;

export interface Course {
  id: string;
  name: string;
  day: SchoolDay;
  start: string;
  end: string;
  room?: string | null;
  teacher?: string | null;
}

const DAY_ALIASES: Record<string, SchoolDay> = {
  lundi: 1, mardi: 2, mercredi: 3, jeudi: 4, vendredi: 5,
  lun: 1, mar: 2, mer: 3, jeu: 4, ven: 5,
  monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5,
  mon: 1, tue: 2, wed: 3, thu: 4, fri: 5,
};

export function parseSchoolDay(raw: string | null | undefined): SchoolDay | null {
  const value = String(raw ?? '').trim().toLowerCase();
  if (/^[1-5]$/.test(value)) return Number(value) as SchoolDay;
  return DAY_ALIASES[value] ?? null;
}

export function dayLabel(day: SchoolDay): string {
  return ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi'][day - 1] ?? 'Lundi';
}

export function normalizeCourse(input: {
  id?: string | null;
  name: string;
  day: SchoolDay;
  start: string;
  end: string;
  room?: string | null;
  teacher?: string | null;
}): { ok: true; value: Course } | { ok: false; message: string } {
  const name = String(input.name ?? '').trim().replace(/\s+/g, ' ');
  if (name.length < 2) return { ok: false, message: 'Le nom du cours doit contenir au moins 2 caractères.' };
  if (name.length > 80) return { ok: false, message: 'Le nom du cours ne peut pas dépasser 80 caractères.' };
  const startMin = parseClockMinutes(input.start);
  const endMin = parseClockMinutes(input.end);
  if (startMin === null || endMin === null) return { ok: false, message: 'Heure invalide : utilise le format HH:MM.' };
  if (endMin <= startMin) return { ok: false, message: 'L’heure de fin doit être après l’heure de début.' };
  const room = input.room == null ? null : String(input.room).trim().slice(0, 40) || null;
  const teacher = input.teacher == null ? null : String(input.teacher).trim().slice(0, 40) || null;
  const id = input.id?.trim() || randomUUID();
  return {
    ok: true,
    value: {
      id,
      name,
      day: input.day,
      start: input.start.trim(),
      end: input.end.trim(),
      room,
      teacher,
    },
  };
}

export function coursesOverlap(a: Pick<Course, 'day' | 'start' | 'end'>, b: Pick<Course, 'day' | 'start' | 'end'>): boolean {
  if (a.day !== b.day) return false;
  return a.start < b.end && b.start < a.end;
}

export function addCourse(
  courses: readonly Course[],
  course: Course,
): { ok: true; courses: Course[] } | { ok: false; message: string; conflict: Course } {
  const conflict = courses.find((existing) => coursesOverlap(existing, course));
  if (conflict) {
    return {
      ok: false,
      message: 'Cours en conflit avec ' + conflict.name + ' (' + conflict.start + '-' + conflict.end + ').',
      conflict,
    };
  }
  return { ok: true, courses: [...courses, course].slice(-200) };
}

export function removeCourse(courses: readonly Course[], id: string): Course[] {
  return courses.filter((course) => course.id !== id);
}

export function coursesForDay(courses: readonly Course[], day: SchoolDay): Course[] {
  return courses.filter((course) => course.day === day).sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
}

export function planWeek(courses: readonly Course[]): Array<{ day: SchoolDay; label: string; courses: Course[] }> {
  return ([1, 2, 3, 4, 5] as SchoolDay[]).map((day) => ({ day, label: dayLabel(day), courses: coursesForDay(courses, day) }));
}

export function formatCourseLine(course: Course): string {
  const details = [course.room ? 'salle ' + course.room : '', course.teacher ? course.teacher : ''].filter(Boolean).join(' · ');
  return course.start + '-' + course.end + ' ' + course.name + (details ? ' (' + details + ')' : '');
}

export function nextCourse(courses: readonly Course[], day: SchoolDay, nowMinutes: number): Course | null {
  if (!courses.length) return null;
  for (let offset = 0; offset < 5; offset += 1) {
    const target = ((day - 1 + offset) % 5 + 1) as SchoolDay;
    const ordered = coursesForDay(courses, target);
    if (offset === 0) {
      const later = ordered.find((course) => (parseClockMinutes(course.start) ?? 0) > nowMinutes);
      if (later) return later;
    } else if (ordered.length) {
      return ordered[0] ?? null;
    }
  }
  const first = coursesForDay(courses, day)[0] ?? null;
  return first;
}
