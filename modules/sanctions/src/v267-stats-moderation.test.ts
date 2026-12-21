import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MODERATION_STATS_PERIOD,
  MODERATION_STATS_TOP_LIMIT,
  formatModerationStatsLine,
  moderationPeriodLabel,
  resolveModerationPeriod,
  summarizeModerationByModerator,
} from './stats';

const now = 1_000_000_000;

describe('V2-67 — statistiques de modération légères', () => {
  it('résout les périodes bornées et retombe sur 30 jours pour une valeur inconnue', () => {
    expect(resolveModerationPeriod('24h', now)).toEqual({ period: '24h', label: '24 dernières heures', since: new Date(now - 86_400_000) });
    expect(resolveModerationPeriod('7j', now).since).toEqual(new Date(now - 7 * 86_400_000));
    expect(resolveModerationPeriod('30j', now).since).toEqual(new Date(now - 30 * 86_400_000));
    expect(resolveModerationPeriod('90j', now).since).toEqual(new Date(now - 90 * 86_400_000));
    expect(resolveModerationPeriod('tout', now)).toEqual({ period: 'tout', label: 'tout l’historique', since: null });
    expect(resolveModerationPeriod('inconnue', now).period).toBe(DEFAULT_MODERATION_STATS_PERIOD);
    expect(resolveModerationPeriod(null, now).period).toBe('30j');
    expect(moderationPeriodLabel('7j')).toBe('7 derniers jours');
  });

  it('agrège par modérateur, trie, filtre et plafonne sans boucle ni minuterie', () => {
    const rows = [
      { moderatorId: 'modA', type: 'warn', count: 3 },
      { moderatorId: 'modA', type: 'ban', count: 1 },
      { moderatorId: 'modB', type: 'warn', count: 5 },
      { moderatorId: 'modC', type: 'mute', count: 0 },
      { moderatorId: '', type: 'warn', count: 2 },
      { moderatorId: 'modD', type: 'warn', count: -1 },
    ];
    const summary = summarizeModerationByModerator(rows);
    expect(summary.total).toBe(9);
    expect(summary.moderatorCount).toBe(2);
    expect(summary.moderators.map((item) => [item.moderatorId, item.total])).toEqual([['modB', 5], ['modA', 4]]);
    expect(summary.moderators[1]?.byType).toEqual({ warn: 3, ban: 1 });
    expect(summarizeModerationByModerator(rows, { moderatorId: 'modA' })).toMatchObject({ total: 4, moderatorCount: 1 });
    expect(summarizeModerationByModerator(rows, { topLimit: 1 }).top.map((item) => item.moderatorId)).toEqual(['modB']);
    expect(MODERATION_STATS_TOP_LIMIT).toBe(10);
    expect(summarizeModerationByModerator([{ moderatorId: 'm', type: 'warn', count: 2 }], { topLimit: 0 }).top).toHaveLength(1);
  });

  it('formate une ligne compacte lisible par modérateur', () => {
    expect(formatModerationStatsLine({ moderatorId: 'm', total: 4, byType: { warn: 3, ban: 1 } })).toBe('4 sanctions · warn 3 · ban 1');
    expect(formatModerationStatsLine({ moderatorId: 'm', total: 1, byType: { warn: 1 } })).toBe('1 sanction · warn 1');
    expect(formatModerationStatsLine({ moderatorId: 'm', total: 2, byType: {} })).toBe('2 sanctions');
  });
});
