import { describe, expect, it } from 'vitest';
import {
  MODERATION_REPORT_FORMATS,
  MODERATION_REPORT_MAX_CHARS,
  buildModerationReport,
  resolveModerationReportFormat,
  summarizeModerationByModerator,
} from './stats';

const rows = [
  { moderatorId: 'modB', type: 'warn', count: 5 },
  { moderatorId: 'modA', type: 'warn', count: 3 },
  { moderatorId: 'modA', type: 'ban', count: 1 },
  { moderatorId: 'modC', type: 'mute', count: 2 },
];
const summary = summarizeModerationByModerator(rows);

describe('V2-69 — export borné du rapport de modération', () => {
  it('expose texte, compact et CSV, avec repli sûr sur texte', () => {
    expect(MODERATION_REPORT_FORMATS.map((choice) => choice.value)).toEqual(['texte', 'compact', 'csv']);
    expect(resolveModerationReportFormat('CSV')).toBe('csv');
    expect(resolveModerationReportFormat(' compact ')).toBe('compact');
    expect(resolveModerationReportFormat('inconnu')).toBe('texte');
    expect(resolveModerationReportFormat(null)).toBe('texte');
  });

  it('produit une sortie compacte sur une ligne et un CSV structuré', () => {
    const compact = buildModerationReport(summary, { periodLabel: '30 derniers jours', format: 'compact' });
    expect(compact).toBe('Rapport modération | 30 derniers jours | total=11 | modérateurs=3 | types=warn:8,mute:2,ban:1 | top=modB:5,modA:4,modC:2');

    const csv = buildModerationReport(summary, { periodLabel: '30 derniers jours', format: 'csv' });
    expect(csv).toBe('moderateur,type,sanctions\nmodB,warn,5\nmodA,warn,3\nmodA,ban,1\nmodC,mute,2');

    const filtered = buildModerationReport(summarizeModerationByModerator(rows, { moderatorId: 'modA' }), {
      periodLabel: '7 derniers jours',
      moderatorId: 'modA',
      format: 'csv',
    });
    expect(filtered).toBe('moderateur,type,sanctions\nmodA,warn,3\nmodA,ban,1');
  });

  it('neutralise les cellules CSV ressemblant à une formule et les séparateurs', () => {
    const malicious = summarizeModerationByModerator([{ moderatorId: '=cmd', type: 'warn, "x"', count: 2 }]);
    const csv = buildModerationReport(malicious, { periodLabel: '24 heures', format: 'csv' });
    expect(csv).toBe("moderateur,type,sanctions\n'=cmd,\"warn, \"\"x\"\"\",2");
  });

  it('borne CSV et compact à 1 800 caractères et plafonne à 10 modérateurs', () => {
    const types = ['warn', 'ban', 'mute', 'kick', 'note', 'unban', 'softban', 'tempban'];
    const many = Array.from({ length: 25 }, (_, i) =>
      types.map((type) => ({ moderatorId: 'mod-' + String(i + 1).padStart(2, '0'), type, count: 25 - i })),
    ).flat();
    const big = summarizeModerationByModerator(many);
    const csv = buildModerationReport(big, { periodLabel: 'tout l’historique', format: 'csv' });
    const compact = buildModerationReport(big, { periodLabel: 'tout l’historique', format: 'compact' });
    expect(csv.length).toBeLessThanOrEqual(MODERATION_REPORT_MAX_CHARS);
    expect(compact.length).toBeLessThanOrEqual(MODERATION_REPORT_MAX_CHARS);
    expect(csv.startsWith('moderateur,type,sanctions\n')).toBe(true);
    expect(csv).toContain('moderateur(s) non affiche(s)');
    expect(compact).toContain('non_affiches=15');
    expect(buildModerationReport(big, { periodLabel: '30 jours', format: 'unknown' }).length).toBeLessThanOrEqual(MODERATION_REPORT_MAX_CHARS);
  });
});
