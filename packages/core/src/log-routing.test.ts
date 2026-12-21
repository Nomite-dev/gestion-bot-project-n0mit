import { describe, expect, it } from 'vitest';
import { allLogChannels, isLogLoopMessage, normalizeLogRoutes, resolveLogChannel } from './log-routing';

describe('V2-61 — routage multi-salons des journaux', () => {
  it('normalise les catégories connues et ignore les entrées invalides', () => {
    expect(normalizeLogRoutes({ moderation: ' 11 ', messages: '', members: 42, vocal: '44', extra: '55' })).toEqual({
      moderation: '11',
      vocal: '44',
    });
    expect(normalizeLogRoutes(null)).toEqual({});
    expect(normalizeLogRoutes(['x'])).toEqual({});
  });

  it('privilégie le salon dédié puis retombe sur le salon général historique', () => {
    const routes = { moderation: '11', messages: '22' };
    expect(resolveLogChannel({ routes, legacyChannelId: '99' }, 'moderation')).toBe('11');
    expect(resolveLogChannel({ routes, legacyChannelId: '99' }, 'vocal')).toBe('99');
    expect(resolveLogChannel({ routes, legacyChannelId: null }, 'vocal')).toBeNull();
    expect(resolveLogChannel({ routes, legacyChannelId: ' 99 ' }, 'members')).toBe('99');
  });

  it('liste tous les salons de destination sans doublon', () => {
    expect(allLogChannels({ routes: { moderation: '11', messages: '11', vocal: '44' }, legacyChannelId: '99' })).toEqual([
      '99',
      '11',
      '44',
    ]);
  });

  it('détecte tous les cas de boucle de journal', () => {
    const base = { authorId: 'u1', botId: 'bot', hasContent: true, channelId: 'c1', logChannelIds: ['logs'] };
    expect(isLogLoopMessage(base)).toBe(false);
    expect(isLogLoopMessage({ ...base, authorId: 'bot' })).toBe(true);
    expect(isLogLoopMessage({ ...base, system: true })).toBe(true);
    expect(isLogLoopMessage({ ...base, hasContent: false, hasEmbed: true })).toBe(true);
    expect(isLogLoopMessage({ ...base, channelId: 'logs' })).toBe(true);
    expect(isLogLoopMessage({ ...base, messageId: 'm1', recentJournalMessageIds: ['m1'] })).toBe(true);
  });
});
