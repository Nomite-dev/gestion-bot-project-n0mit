import { describe, expect, it } from 'vitest';
import { DEFAULT_LOCALE, MESSAGES, SUPPORTED_LOCALES, hasTranslationKey, missingTranslationKeys, normalizeLocale, placeholdersOf, translate } from './i18n';

describe('i18n — socle FR/EN', () => {
  it('normalise les locales et retombe sur le français', () => {
    expect(normalizeLocale('en')).toBe('en');
    expect(normalizeLocale('en-US')).toBe('en');
    expect(normalizeLocale('fr-FR')).toBe('fr');
    expect(normalizeLocale(null)).toBe('fr');
    expect(DEFAULT_LOCALE).toBe('fr');
  });
  it('traduit les clés et interpole les variables', () => {
    expect(translate('fr', 'tickets.opened', { channel: '#support' })).toBe('Ticket ouvert dans #support.');
    expect(translate('en', 'permission.missing', { list: 'ManageGuild' })).toBe('Missing permissions: ManageGuild');
    expect(translate('en', 'common.enabled')).toBe('Enabled');
    expect(translate('en', 'inconnue')).toBe('inconnue');
  });
  it('conserve les variables absentes sans lever', () => {
    expect(translate('fr', 'giveaways.started', {})).toBe('Tirage lancé pour {prize}.');
  });
  it('garantit la parité FR/EN des clés et des variables', () => {
    for (const locale of SUPPORTED_LOCALES) expect(missingTranslationKeys(locale)).toEqual([]);
    const frKeys = Object.keys(MESSAGES.fr).sort();
    const enKeys = Object.keys(MESSAGES.en).sort();
    expect(enKeys).toEqual(frKeys);
    for (const key of frKeys) {
      expect(hasTranslationKey(key, 'en')).toBe(true);
      expect(placeholdersOf(MESSAGES.fr[key] ?? '')).toEqual(placeholdersOf(MESSAGES.en[key] ?? ''));
      expect((MESSAGES.fr[key] ?? '').length).toBeGreaterThan(0);
      expect((MESSAGES.en[key] ?? '').length).toBeGreaterThan(0);
    }
  });
});
