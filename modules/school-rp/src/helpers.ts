export interface SchoolSettings {
  schoolName: string;
  classesChannelId?: string | null;
  bellChannelId?: string | null;
  morningBell: string;
  enabled: boolean;
}

export function normalizeSchoolName(raw: string | null | undefined): { ok: true; value: string } | { ok: false; message: string } {
  const value = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (value.length < 2) return { ok: false, message: 'Le nom de l’établissement doit contenir au moins 2 caractères.' };
  if (value.length > 80) return { ok: false, message: 'Le nom de l’établissement ne peut pas dépasser 80 caractères.' };
  return { ok: true, value };
}

export function parseClockMinutes(raw: string | null | undefined): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(raw ?? '').trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function formatClockMinutes(minutes: number): string {
  const bounded = ((Math.floor(minutes) % 1440) + 1440) % 1440;
  const h = Math.floor(bounded / 60);
  const m = bounded % 60;
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}

export function isSchoolDay(date: Date): boolean {
  const day = date.getUTCDay();
  return day >= 1 && day <= 5;
}

export function nextBellLabel(nowMinutes: number, bells: readonly string[]): string {
  const times = bells.map(parseClockMinutes).filter((v): v is number => v !== null).sort((a, b) => a - b);
  if (!times.length) return 'aucune sonnerie';
  const next = times.find((t) => t > nowMinutes) ?? times[0] ?? 0;
  return formatClockMinutes(next);
}
