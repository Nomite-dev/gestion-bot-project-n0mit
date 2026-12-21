import { describe, expect, it } from 'vitest';
import {
  cancelReminder,
  createReminder,
  nextReminderDelay,
  parseReminderDuration,
  planReminderTick,
  REMINDER_MAX_DURATION_MS,
  REMINDER_MAX_PER_GUILD,
  REMINDER_MAX_PER_USER,
  REMINDER_MAX_TIMER_MS,
  REMINDER_MAX_TEXT_LENGTH,
  REMINDER_MIN_DURATION_MS,
  sanitizeReminderText,
  type Reminder,
} from './core';

const reminder = (id: string, userId: string, createdAt: number, dueAt: number): Reminder => ({
  id,
  userId,
  channelId: 'chan-1',
  text: 'Texte ' + id,
  dueAt,
  createdAt,
});

describe('V2-65 — module rappels bornés', () => {
  it('parse les durées usuelles et refuse hors bornes', () => {
    expect(parseReminderDuration('30s')).toBe(30_000);
    expect(parseReminderDuration('15m')).toBe(15 * 60_000);
    expect(parseReminderDuration('2h')).toBe(2 * 3_600_000);
    expect(parseReminderDuration('3j')).toBe(3 * 86_400_000);
    expect(parseReminderDuration('1h30m')).toBe(90 * 60_000);
    expect(parseReminderDuration(' 1 d ')).toBe(86_400_000);
    expect(parseReminderDuration(REMINDER_MIN_DURATION_MS / 1000 + 's')).toBe(REMINDER_MIN_DURATION_MS);
    expect(parseReminderDuration('7j')).toBe(REMINDER_MAX_DURATION_MS);
    expect(parseReminderDuration('29s')).toBeNull();
    expect(parseReminderDuration('8j')).toBeNull();
    expect(parseReminderDuration('1hfoo')).toBeNull();
    expect(parseReminderDuration('')).toBeNull();
    expect(parseReminderDuration(null)).toBeNull();
  });

  it('borne le texte et la réserve par serveur et par membre', () => {
    expect(sanitizeReminderText('  Bonjour\n  le   monde  ')).toBe('Bonjour le monde');
    expect(sanitizeReminderText('x'.repeat(REMINDER_MAX_TEXT_LENGTH + 50))).toHaveLength(REMINDER_MAX_TEXT_LENGTH);
    expect(sanitizeReminderText('   ')).toBeNull();

    const now = 1_000_000;
    let list: Reminder[] = [];
    for (let i = 0; i < REMINDER_MAX_PER_USER; i += 1) {
      const result = createReminder(list, reminder('u' + i, 'alice', now, now + 60_000 + i));
      expect(result.ok).toBe(true);
      if (result.ok) list = result.reminders;
    }
    const sixth = createReminder(list, reminder('u6', 'alice', now, now + 60_000));
    expect(sixth).toEqual({ ok: false, reason: 'user-limit' });
    // Un autre membre peut encore créer jusqu'à la borne globale.
    let added = 0;
    let nextUser = 0;
    while (list.length < REMINDER_MAX_PER_GUILD) {
      const result = createReminder(list, reminder('g' + added, 'user' + nextUser, now, now + 60_000 + added));
      expect(result.ok).toBe(true);
      if (!result.ok) break;
      list = result.reminders;
      added += 1;
      if (added % REMINDER_MAX_PER_USER === 0) nextUser += 1;
    }
    expect(list).toHaveLength(REMINDER_MAX_PER_GUILD);
    const overflow = createReminder(list, reminder('overflow', 'nouveau', now, now + 60_000));
    expect(overflow).toEqual({ ok: false, reason: 'limit' });
  });

  it('planifie les échus sans boucle et plafonne le report de minuterie', () => {
    const now = 500_000;
    const list = [
      reminder('b', 'alice', now - 20_000, now + 120_000),
      reminder('a', 'bob', now - 20_000, now - 1),
      reminder('c', 'alice', now - 20_000, now + 60_000),
    ];
    const plan = planReminderTick(list, now);
    expect(plan.due.map((item) => item.id)).toEqual(['a']);
    expect(plan.remaining.map((item) => item.id)).toEqual(['c', 'b']);
    expect(plan.nextDueAt).toBe(now + 60_000);
    const after = planReminderTick(plan.remaining, now + 60_000);
    expect(after.due.map((item) => item.id)).toEqual(['c']);
    expect(planReminderTick(after.remaining, now + 120_000).remaining).toEqual([]);
    expect(nextReminderDelay([], now)).toBeNull();
    expect(nextReminderDelay(plan.remaining, now)).toBe(60_000);
    expect(nextReminderDelay([reminder('far', 'bob', now, now + 10 * REMINDER_MAX_TIMER_MS)], now)).toBe(REMINDER_MAX_TIMER_MS);
    expect(nextReminderDelay(plan.remaining, now + 200_000)).toBe(0);
  });

  it('annule uniquement le rappel de son propriétaire', () => {
    const list = [reminder('ABC123', 'alice', 1, 2), reminder('DEF456', 'bob', 1, 2)];
    expect(cancelReminder(list, 'abc123', 'bob').removed).toBe(false);
    const out = cancelReminder(list, 'abc123', 'alice');
    expect(out.removed).toBe(true);
    expect(out.reminders.map((item) => item.id)).toEqual(['DEF456']);
  });
});
