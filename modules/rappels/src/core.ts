/** Socle pur et borné des rappels personnels : durée, texte, réserve et ordonnancement sans boucle infinie. */
export const REMINDER_MAX_PER_GUILD = 25;
export const REMINDER_MAX_PER_USER = 5;
export const REMINDER_MIN_DURATION_MS = 30_000;
export const REMINDER_MAX_DURATION_MS = 7 * 24 * 60 * 60 * 1000;
export const REMINDER_MAX_TEXT_LENGTH = 280;
/** Un seul report maximal par minuterie : au pire un contrôle par jour, sans boucle courte. */
export const REMINDER_MAX_TIMER_MS = 24 * 60 * 60 * 1000;

export interface Reminder {
  id: string;
  userId: string;
  channelId: string;
  text: string;
  dueAt: number;
  createdAt: number;
}

export type ReminderCreationError = 'invalid' | 'text' | 'duration' | 'limit' | 'user-limit';

export function sanitizeReminderText(value: unknown): string | null {
  const clean = String(value ?? '')
    .replace(/[\r\n\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return null;
  return clean.slice(0, REMINDER_MAX_TEXT_LENGTH).trim() || null;
}

/** Accepte 30s, 15m, 2h, 3j (ou d), et les combinaisons comme 1h30m. Borne à 30 s et 7 jours. */
export function parseReminderDuration(value: unknown): number | null {
  const raw = String(value ?? '').toLowerCase().replace(/\s+/g, '');
  if (!raw) return null;
  const units: Record<string, number> = { s: 1000, m: 60_000, h: 3_600_000, j: 86_400_000, d: 86_400_000 };
  const re = /(\d+)([smhjd])/g;
  let total = 0;
  let index = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(raw)) !== null) {
    if (match.index !== index) return null;
    const amount = Number(match[1] ?? NaN);
    const unit = match[2];
    if (!Number.isFinite(amount) || amount <= 0 || !unit || !(unit in units)) return null;
    total += amount * units[unit]!;
    if (total > REMINDER_MAX_DURATION_MS) return null;
    index = re.lastIndex;
  }
  if (index !== raw.length || index === 0) return null;
  if (total < REMINDER_MIN_DURATION_MS || total > REMINDER_MAX_DURATION_MS) return null;
  return total;
}

export function createReminder(
  existing: readonly Reminder[],
  candidate: Reminder,
): { ok: true; reminders: Reminder[] } | { ok: false; reason: ReminderCreationError } {
  if (!candidate.id || !candidate.userId || !candidate.channelId) return { ok: false, reason: 'invalid' };
  const text = sanitizeReminderText(candidate.text);
  if (!text) return { ok: false, reason: 'text' };
  if (!Number.isFinite(candidate.dueAt) || !Number.isFinite(candidate.createdAt)) return { ok: false, reason: 'invalid' };
  const duration = candidate.dueAt - candidate.createdAt;
  if (duration < REMINDER_MIN_DURATION_MS || duration > REMINDER_MAX_DURATION_MS) return { ok: false, reason: 'duration' };
  // Les rappels déjà échus sont ignorés : ils ne doivent pas bloquer la réserve.
  const active = existing.filter((reminder) => reminder.dueAt > candidate.createdAt);
  if (active.length >= REMINDER_MAX_PER_GUILD) return { ok: false, reason: 'limit' };
  if (active.filter((reminder) => reminder.userId === candidate.userId).length >= REMINDER_MAX_PER_USER) {
    return { ok: false, reason: 'user-limit' };
  }
  const next = [...active, { ...candidate, text }].sort((a, b) => a.dueAt - b.dueAt || a.id.localeCompare(b.id));
  return { ok: true, reminders: next };
}

export function cancelReminder(
  reminders: readonly Reminder[],
  id: string,
  userId: string,
): { removed: boolean; reminders: Reminder[] } {
  const clean = id.trim().toUpperCase();
  const target = reminders.find((reminder) => reminder.id.toUpperCase() === clean && reminder.userId === userId);
  if (!target) return { removed: false, reminders: [...reminders] };
  return { removed: true, reminders: reminders.filter((reminder) => reminder.id !== target.id) };
}

export interface ReminderTickPlan {
  due: Reminder[];
  remaining: Reminder[];
  nextDueAt: number | null;
}

/** Sépare les rappels échus des restants ; chaque rappel dû est retiré une seule fois. */
export function planReminderTick(reminders: readonly Reminder[], now: number): ReminderTickPlan {
  const sorted = [...reminders].sort((a, b) => a.dueAt - b.dueAt || a.id.localeCompare(b.id));
  const due: Reminder[] = [];
  const remaining: Reminder[] = [];
  for (const reminder of sorted) {
    if (reminder.dueAt <= now) due.push(reminder);
    else remaining.push(reminder);
  }
  return { due, remaining, nextDueAt: remaining[0]?.dueAt ?? null };
}

export function nextReminderDelay(
  reminders: readonly Reminder[],
  now: number,
  maxTimerMs: number = REMINDER_MAX_TIMER_MS,
): number | null {
  if (!reminders.length) return null;
  let next = Infinity;
  for (const reminder of reminders) if (reminder.dueAt < next) next = reminder.dueAt;
  if (!Number.isFinite(next)) return null;
  const delay = Math.max(0, next - now);
  return Math.min(Math.ceil(delay), maxTimerMs);
}
