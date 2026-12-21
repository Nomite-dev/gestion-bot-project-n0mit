import { describe, expect, it } from 'vitest';
import {
  MODERATION_REPORT_MAX_CHARS,
  buildModerationReport,
  summarizeModerationByModerator,
} from './stats';

const rows = [
  { moderatorId: 'modB', type: 'warn', count: 5 },
  { moderatorId: 'modA', type: 'warn', count: 3 },
  { moderatorId: 'modA', type: 'ban', count: 1 },
  { moderatorId: 'modC', type: 'mute', count: 2 },
];

describe('V2-68 — rapport de modération réutilisable', () => {
  it('construit une synthèse copiable avec totaux, répartition et classement', () => {
    const report = buildModerationReport(summarizeModerationByModerator(rows), { periodLabel: '30 derniers jours' });
    expect(report).toContain('Rapport de modération — 30 derniers jours');
    expect(report).toContain('Total : **11** sanctions · Modérateurs actifs : **3**');
    expect(report).toContain('Répartition : warn 8 · mute 2 · ban 1');
    expect(report).toContain('1. <@modB> — 5 sanctions · warn 5');
    expect(report).toContain('2. <@modA> — 4 sanctions · warn 3 · ban 1');
    expect(report).toContain('3. <@modC> — 2 sanctions · mute 2');
    expect(report.length).toBeLessThanOrEqual(MODERATION_REPORT_MAX_CHARS);
  });

  it('respecte le filtre modérateur et signale une période sans sanction', () => {
    const filtered = buildModerationReport(summarizeModerationByModerator(rows, { moderatorId: 'modA' }), {
      periodLabel: '7 derniers jours',
      moderatorId: 'modA',
    });
    expect(filtered).toContain('Filtre : <@modA>');
    expect(filtered).toContain('Total : **4** sanctions · Modérateurs actifs : **1**');
    expect(filtered).not.toContain('modB');

    const empty = buildModerationReport(
      { total: 0, moderatorCount: 0, moderators: [], top: [] },
      { periodLabel: '24 heures' },
    );
    expect(empty).toContain('Aucune sanction enregistrée sur la période.');
    expect(empty.length).toBeLessThanOrEqual(MODERATION_REPORT_MAX_CHARS);
  });

  it('plafonne le rapport à 1 800 caractères et le classement à 10 modérateurs', () => {
    const many = Array.from({ length: 25 }, (_, i) => ({
      moderatorId: 'mod-' + String(i + 1).padStart(2, '0'),
      type: 'warn',
      count: 25 - i,
    }));
    const summary = summarizeModerationByModerator(many);
    const report = buildModerationReport(summary, { periodLabel: 'tout l’historique', topLimit: 99 });
    expect(report.length).toBeLessThanOrEqual(MODERATION_REPORT_MAX_CHARS);
    expect(report).toContain('10. <@mod-10>');
    expect(report).not.toContain('11. <@mod-11>');
    expect(report).toContain('15 autres modérateurs non affichés.');
  });
});
