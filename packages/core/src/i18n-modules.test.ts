import { describe, expect, it } from 'vitest';
import { MESSAGES, missingTranslationKeys, placeholdersOf, translate } from './i18n';

describe('i18n — premier lot modules (logs, sanctions, support-tickets)', () => {
  it('traduit les messages visibles des trois modules en FR et EN', () => {
    expect(translate('fr', 'logs.member.updated')).toBe('Membre modifié');
    expect(translate('en', 'logs.member.updated')).toBe('Member updated');
    expect(translate('fr', 'logs.ban.reason')).toBe('Raison :');
    expect(translate('en', 'logs.ban.reason')).toBe('Reason:');
    expect(translate('fr', 'sanctions.auto.title')).toBe('Sanction automatique');
    expect(translate('en', 'sanctions.record.removed', { type: 'warn', user: '<@1>' })).toBe('Sanction "warn" for <@1> removed from the record.');
    expect(translate('en', 'tickets.config.saved', { category: '#aide', staff: '@staff', max: 2 })).toBe('Tickets configured: category #aide, staff @staff, maximum 2 per member.');
    expect(translate('fr', 'tickets.limit', { opened: 1, max: 1 })).toContain('1 ticket(s)');
  });

  it('garde la parité des clés et des variables pour tout le lot', () => {
    for (const locale of ['fr', 'en'] as const) expect(missingTranslationKeys(locale)).toEqual([]);
    for (const key of Object.keys(MESSAGES.fr)) {
      expect(placeholdersOf(MESSAGES.fr[key] ?? '')).toEqual(placeholdersOf(MESSAGES.en[key] ?? ''));
    }
    expect(Object.keys(MESSAGES.fr).length).toBeGreaterThan(18 + 40);
  });

  it('retombe sur le français si une clé anglaise manque puis la restitue', () => {
    const key = 'logs.permission.manage_guild';
    const backup = MESSAGES.en[key];
    (MESSAGES.en as Record<string, string | undefined>)[key] = undefined;
    try {
      expect(translate('en', key)).toBe(MESSAGES.fr[key]);
    } finally {
      (MESSAGES.en as Record<string, string | undefined>)[key] = backup;
    }
    expect(translate('en', key)).toBe('You need the "Manage Server" permission.');
  });
});
