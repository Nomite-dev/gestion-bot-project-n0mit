/** Statistiques de modération légères : calcul à la demande, sans minuterie ni boucle de fond. */

export const MODERATION_STATS_PERIOD_CHOICES = [
  { name: '24 dernières heures', value: '24h' },
  { name: '7 derniers jours', value: '7j' },
  { name: '30 derniers jours', value: '30j' },
  { name: '90 derniers jours', value: '90j' },
  { name: 'Tout l’historique', value: 'tout' },
] as const;

export type ModerationStatsPeriod = (typeof MODERATION_STATS_PERIOD_CHOICES)[number]['value'];
export const DEFAULT_MODERATION_STATS_PERIOD: ModerationStatsPeriod = '30j';
export const MODERATION_STATS_TOP_LIMIT = 10;

const PERIOD_MS: Record<Exclude<ModerationStatsPeriod, 'tout'>, number> = {
  '24h': 24 * 60 * 60 * 1000,
  '7j': 7 * 24 * 60 * 60 * 1000,
  '30j': 30 * 24 * 60 * 60 * 1000,
  '90j': 90 * 24 * 60 * 60 * 1000,
};

const PERIOD_LABEL: Record<ModerationStatsPeriod, string> = {
  '24h': '24 dernières heures',
  '7j': '7 derniers jours',
  '30j': '30 derniers jours',
  '90j': '90 derniers jours',
  tout: 'tout l’historique',
};

export interface ModerationStatsRow {
  moderatorId: string;
  type: string;
  count: number;
}

export interface ModeratorModerationSummary {
  moderatorId: string;
  total: number;
  byType: Record<string, number>;
}

export interface ModerationStatsSummary {
  total: number;
  moderatorCount: number;
  moderators: ModeratorModerationSummary[];
  top: ModeratorModerationSummary[];
}

export interface ModerationPeriodRange {
  period: ModerationStatsPeriod;
  label: string;
  since: Date | null;
}

function isPeriod(value: string): value is ModerationStatsPeriod {
  return (MODERATION_STATS_PERIOD_CHOICES as readonly { value: string }[]).some((choice) => choice.value === value);
}

/** Convertit une période demandée en borne basse ; une valeur inconnue retombe sur 30 jours. */
export function resolveModerationPeriod(period: string | null | undefined, now: number = Date.now()): ModerationPeriodRange {
  const candidate = typeof period === 'string' ? period.trim() : '';
  const selected: ModerationStatsPeriod = isPeriod(candidate) ? candidate : DEFAULT_MODERATION_STATS_PERIOD;
  const since = selected === 'tout' ? null : new Date(now - PERIOD_MS[selected]);
  return { period: selected, label: PERIOD_LABEL[selected], since };
}

export function moderationPeriodLabel(period: ModerationStatsPeriod): string {
  return PERIOD_LABEL[period];
}

/**
 * Agrège des lignes déjà groupées par modérateur et type.
 * Le tri et le plafond d'affichage gardent la réponse légère, sans parcourir les sanctions une par une.
 */
export function summarizeModerationByModerator(
  rows: readonly ModerationStatsRow[],
  options: { moderatorId?: string | null; topLimit?: number } = {},
): ModerationStatsSummary {
  const grouped = new Map<string, ModeratorModerationSummary>();
  const filterModerator = options.moderatorId?.trim() || null;

  for (const row of rows) {
    const moderatorId = typeof row.moderatorId === 'string' ? row.moderatorId.trim() : '';
    const type = typeof row.type === 'string' && row.type.trim() ? row.type.trim() : 'autre';
    const rawCount = Number(row.count);
    const count = Number.isFinite(rawCount) ? Math.max(0, Math.floor(rawCount)) : 0;
    if (!moderatorId || count === 0) continue;
    if (filterModerator && moderatorId !== filterModerator) continue;
    let entry = grouped.get(moderatorId);
    if (!entry) {
      entry = { moderatorId, total: 0, byType: {} };
      grouped.set(moderatorId, entry);
    }
    entry.total += count;
    entry.byType[type] = (entry.byType[type] ?? 0) + count;
  }

  const moderators = [...grouped.values()].sort(
    (a, b) => b.total - a.total || (a.moderatorId < b.moderatorId ? -1 : a.moderatorId > b.moderatorId ? 1 : 0),
  );
  const requestedLimit = Math.floor(Number(options.topLimit ?? MODERATION_STATS_TOP_LIMIT));
  const limit = Number.isFinite(requestedLimit) ? Math.max(1, requestedLimit) : MODERATION_STATS_TOP_LIMIT;
  return {
    total: moderators.reduce((sum, item) => sum + item.total, 0),
    moderatorCount: moderators.length,
    moderators,
    top: moderators.slice(0, limit),
  };
}

/** Ligne compacte pour un modérateur : total puis détail par type. */
export function formatModerationStatsLine(summary: ModeratorModerationSummary): string {
  const detail = Object.entries(summary.byType)
    .sort(([nameA, countA], [nameB, countB]) => countB - countA || (nameA < nameB ? -1 : nameA > nameB ? 1 : 0))
    .map(([type, count]) => type + ' ' + count)
    .join(' · ');
  const total = summary.total + ' sanction' + (summary.total > 1 ? 's' : '');
  return detail ? total + ' · ' + detail : total;
}


export const MODERATION_REPORT_MAX_CHARS = 1800;

export const MODERATION_REPORT_FORMATS = [
  { name: 'Texte lisible', value: 'texte' },
  { name: 'Compact', value: 'compact' },
  { name: 'CSV', value: 'csv' },
] as const;

export type ModerationReportFormat = (typeof MODERATION_REPORT_FORMATS)[number]['value'];
export const DEFAULT_MODERATION_REPORT_FORMAT: ModerationReportFormat = 'texte';

function isReportFormat(value: string): value is ModerationReportFormat {
  return MODERATION_REPORT_FORMATS.some((choice) => choice.value === value);
}

export function resolveModerationReportFormat(value: string | null | undefined): ModerationReportFormat {
  const candidate = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return isReportFormat(candidate) ? candidate : DEFAULT_MODERATION_REPORT_FORMAT;
}

function compactReportText(value: string, max = 180): string {
  const oneLine = value.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (oneLine.length <= max) return oneLine;
  return oneLine.slice(0, Math.max(1, max - 1)).trimEnd() + '…';
}

function csvCell(value: string): string {
  const oneLine = value.replace(/[\r\n]+/g, ' ').trim();
  const guarded = /^[=+\-@]/.test(oneLine) ? "'" + oneLine : oneLine;
  return /[",]/.test(guarded) ? '"' + guarded.replace(/"/g, '""') + '"' : guarded;
}

function sortedTypeEntries(byType: Record<string, number>): Array<[string, number]> {
  return Object.entries(byType)
    .map(([type, count]) => [type, Number.isFinite(Number(count)) ? Math.max(0, Math.floor(Number(count))) : 0] as [string, number])
    .filter(([, count]) => count > 0)
    .sort(([nameA, countA], [nameB, countB]) => countB - countA || (nameA < nameB ? -1 : nameA > nameB ? 1 : 0));
}

function buildModerationCsv(summary: ModerationStatsSummary, limit: number): string {
  const lines = ['moderateur,type,sanctions'];
  const shown = summary.moderators.slice(0, limit);
  let length = lines[0]!.length;
  let includedModerators = 0;

  outer: for (const moderator of shown) {
    const rows = sortedTypeEntries(moderator.byType)
      .slice(0, 20)
      .map(([type, count]) => [csvCell(moderator.moderatorId), csvCell(type), String(count)].join(','));
    for (const row of rows) {
      if (length + 1 + row.length > MODERATION_REPORT_MAX_CHARS - 64) break outer;
      lines.push(row);
      length += 1 + row.length;
    }
    includedModerators += 1;
  }

  if (summary.moderatorCount > includedModerators) {
    const omitted = summary.moderatorCount - includedModerators;
    const note = '# ' + omitted + ' moderateur(s) non affiche(s)';
    if (length + 1 + note.length <= MODERATION_REPORT_MAX_CHARS) lines.push(note);
  }
  return lines.join('\n');
}

/**
 * Construit un rapport texte, compact ou CSV, copiable et borné (1 800 caractères maximum).
 * Le détail par type couvre tous les modérateurs du résumé ; la liste nominative est plafonnée.
 */
export function buildModerationReport(
  summary: ModerationStatsSummary,
  options: { periodLabel: string; moderatorId?: string | null; topLimit?: number; format?: string | null } = { periodLabel: 'période inconnue' },
): string {
  const format = resolveModerationReportFormat(options.format);
  const periodLabel = compactReportText(options.periodLabel || 'période inconnue', 80);
  const filterId = typeof options.moderatorId === 'string' ? options.moderatorId.trim() : '';
  const header = 'Rapport de modération — ' + periodLabel + (filterId ? ' · Filtre : <@' + compactReportText(filterId, 32) + '>' : '');

  if (!summary.total) {
    if (format === 'csv') return 'moderateur,type,sanctions';
    if (format === 'compact') return compactReportText('Rapport modération | ' + periodLabel + (filterId ? ' | filtre=' + compactReportText(filterId, 32) : '') + ' | aucune sanction', MODERATION_REPORT_MAX_CHARS);
    return compactReportText(header + '\nAucune sanction enregistrée sur la période.', MODERATION_REPORT_MAX_CHARS);
  }

  const byType = new Map<string, number>();
  for (const moderator of summary.moderators) {
    for (const [type, count] of sortedTypeEntries(moderator.byType)) {
      byType.set(type, (byType.get(type) ?? 0) + count);
    }
  }
  const types = [...byType.entries()].sort(
    ([nameA, countA], [nameB, countB]) => countB - countA || (nameA < nameB ? -1 : nameA > nameB ? 1 : 0),
  );
  const typeLine = types.map(([type, count]) => compactReportText(type, 32) + ' ' + count).join(' · ');

  const requestedLimit = Math.floor(Number(options.topLimit ?? MODERATION_STATS_TOP_LIMIT));
  const limit = Number.isFinite(requestedLimit) ? Math.min(MODERATION_STATS_TOP_LIMIT, Math.max(1, requestedLimit)) : MODERATION_STATS_TOP_LIMIT;
  const shown = summary.moderators.slice(0, limit);

  if (format === 'csv') return buildModerationCsv(summary, limit);

  if (format === 'compact') {
    const parts = [
      'Rapport modération',
      periodLabel,
      ...(filterId ? ['filtre=' + compactReportText(filterId, 32)] : []),
      'total=' + summary.total,
      'modérateurs=' + summary.moderatorCount,
      ...(types.length ? ['types=' + types.map(([type, count]) => compactReportText(type, 24) + ':' + count).join(',')] : []),
      'top=' + shown.map((moderator) => compactReportText(moderator.moderatorId, 24) + ':' + moderator.total).join(','),
      ...(summary.moderatorCount > shown.length ? ['non_affiches=' + (summary.moderatorCount - shown.length)] : []),
    ];
    return compactReportText(parts.join(' | '), MODERATION_REPORT_MAX_CHARS);
  }

  const lines: string[] = [
    header,
    'Total : **' + summary.total + '** sanction' + (summary.total > 1 ? 's' : '') + ' · Modérateurs actifs : **' + summary.moderatorCount + '**',
  ];
  if (typeLine) lines.push('Répartition : ' + compactReportText(typeLine, 300));
  lines.push('', 'Top modérateurs :');
  shown.forEach((moderator, index) => {
    lines.push((index + 1) + '. <@' + compactReportText(moderator.moderatorId, 32) + '> — ' + compactReportText(formatModerationStatsLine(moderator), 180));
  });
  if (summary.moderatorCount > shown.length) {
    const omitted = summary.moderatorCount - shown.length;
    lines.push('… ' + omitted + ' autre' + (omitted > 1 ? 's' : '') + ' modérateur' + (omitted > 1 ? 's' : '') + ' non affiché' + (omitted > 1 ? 's' : '') + '.');
  }
  const text = lines.join('\n');
  if (text.length <= MODERATION_REPORT_MAX_CHARS) return text;
  return text.slice(0, MODERATION_REPORT_MAX_CHARS - 1).trimEnd() + '…';
}
