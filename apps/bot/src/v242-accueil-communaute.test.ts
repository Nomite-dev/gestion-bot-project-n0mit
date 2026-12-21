import { describe, expect, it } from 'vitest';
import { addEntry, giveawayJoinId, giveawayRerollId, normalizeEntries, parseGiveawayId, pickPersistedWinners } from '../../../modules/giveaways/src/participation';
import { formatPollResults, normalizeVotes, parsePollVote, pollVoteId, voteCounts } from '../../../modules/sondages/src/participation';
import { buildConfig, type ConfigState } from './config-ui';
import { customIdsOf } from './panel-kit';

const state: ConfigState = {
  prefix: '?', botName: 'Bot', plan: 'free', licence: 'NT-••••', licenceSince: '21/12/2026', automod: false,
  welcomeChannelId: '111111111111111111', welcomeText: 'Bienvenue {membre}', logChannelId: null, autoRoleId: null, ticketCategoryId: null,
  tickets: 0, giveaways: 0, levels: 0, modules: { accueil: true }, automodRules: { invites: true, links: false, mentions: 4, words: [], exemptRoles: [] },
  antiraid: { enabled: false, joinsPerMinute: 8 }, logFlags: { messages: true, members: true, salons: true, moderation: true }, xp: { min: 5, max: 15 },
};

describe('V2-42 — accueil, communauté, giveaways et sondages', () => {
  it('persiste les participations de giveaway sans doublon et re-tire parmi les inscrits', () => {
    const first = addEntry([], '111111111111111111');
    expect(first).toEqual({ added: true, entries: ['111111111111111111'] });
    expect(addEntry(first.entries, '111111111111111111').added).toBe(false);
    expect(normalizeEntries([...first.entries, 'bad', '111111111111111111'])).toEqual(['111111111111111111']);
    expect(parseGiveawayId(giveawayJoinId('222222222222222222'), 'giveaway:join:')).toBe('222222222222222222');
    expect(parseGiveawayId('giveaway:join:x', 'giveaway:join:')).toBeNull();
    expect(giveawayRerollId('222222222222222222')).toBe('giveaway:reroll:222222222222222222');
    expect(pickPersistedWinners(['111111111111111111', '222222222222222222'], 1, () => 0)).toEqual(['111111111111111111']);
  });

  it('calcule les votes boutons et les pourcentages live des sondages', () => {
    expect(pollVoteId('333333333333333333', 2)).toBe('poll:vote:333333333333333333:2');
    expect(parsePollVote('poll:vote:333333333333333333:2')).toEqual({ pollId: '333333333333333333', optionIndex: 2 });
    expect(parsePollVote('poll:vote:x:2')).toBeNull();
    const votes = normalizeVotes({ '111111111111111111': 0, '222222222222222222': 1, '333333333333333333': 1, bad: 9 });
    expect(voteCounts(['Oui', 'Non'], votes)).toEqual([1, 2]);
    const text = formatPollResults(['Oui', 'Non'], votes);
    expect(text).toContain('Oui — 33 % (1)');
    expect(text).toContain('Non — 67 % (2)');
  });

  it('unifie le panneau accueil et autorole avec sélecteurs, modal et test', () => {
    const payload = buildConfig(state, 'accueil');
    const ids = customIdsOf(payload.components);
    expect(ids).toContain('cfg:ch:welcome');
    expect(ids).toContain('cfg:ch:log');
    expect(ids).toContain('cfg:role:auto');
    expect(ids).toContain('cfg:btn:welcometext');
    expect(ids).toContain('cfg:btn:welcome-test');
    const embed = payload.embeds[0]!.toJSON();
    expect(String(embed.description)).toContain('Autorole');
    expect(String(embed.description)).toContain('Salon d’accueil');
  });
});
