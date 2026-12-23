/** V2-102 - filtrage borne et rapide de l historique d audit admin, sans secret. */
export const AUDIT_FILTER_LIMIT_MAX = 50;
export const AUDIT_FILTER_ACTION_MAX = 40;
export const AUDIT_FILTER_SEARCH_MAX = 80;
export const AUDIT_FILTER_STATUSES = ['all', 'succeeded', 'denied', 'failed', 'info'] as const;
export type AuditFilterStatus = (typeof AUDIT_FILTER_STATUSES)[number];

export interface AuditFilterInput {
  action?: unknown;
  status?: unknown;
  q?: unknown;
  limit?: unknown;
}

export interface AuditFilterQuery {
  action: string;
  status: AuditFilterStatus;
  q: string;
  limit: number;
}

export interface AuditFilterResult {
  entries: Array<Record<string, unknown>>;
  matched: number;
  total: number;
  filters: AuditFilterQuery;
}

function clean(value: unknown, max: number): string {
  return String(value == null ? '' : value).replace(/[\r\n\t]+/g, ' ').trim().slice(0, max);
}

function intLimit(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 20;
  return Math.max(1, Math.min(AUDIT_FILTER_LIMIT_MAX, Math.floor(n)));
}

export function normalizeAuditStatus(raw: unknown): AuditFilterStatus {
  const value = clean(raw, 20).toLowerCase();
  if (value === 'success' || value === 'succeeded' || value === 'allowed' || value === 'ok') return 'succeeded';
  if (value === 'denied' || value === 'refused') return 'denied';
  if (value === 'failed' || value === 'error') return 'failed';
  if (value === 'info') return 'info';
  return 'all';
}

export function normalizeAuditFilters(input: AuditFilterInput = {}): AuditFilterQuery {
  return {
    action: clean(input.action, AUDIT_FILTER_ACTION_MAX).toLowerCase(),
    status: normalizeAuditStatus(input.status),
    q: clean(input.q, AUDIT_FILTER_SEARCH_MAX).toLowerCase(),
    limit: intLimit(input.limit),
  };
}

function entryOutcome(entry: Record<string, unknown>): AuditFilterStatus {
  return normalizeAuditStatus(entry.outcome ?? entry.status ?? '');
}

function searchableText(entry: Record<string, unknown>): string {
  return [
    entry.action, entry.type, entry.target, entry.detail, entry.command,
    entry.actorId, entry.actor, entry.actorRole, entry.role,
    entry.guildId, entry.guild, entry.source, entry.outcome, entry.status,
    entry.at, entry.createdAt, entry.id,
  ].map((value) => String(value == null ? '' : value).toLowerCase()).join(' ');
}

/** Filtre une liste bornee d entrees deja masquees par les producteurs d audit. */
export function filterAuditEntries(entries: unknown[], input: AuditFilterInput = {}): AuditFilterResult {
  const filters = normalizeAuditFilters(input);
  const records = (Array.isArray(entries) ? entries : []).filter(
    (entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object' && !Array.isArray(entry),
  );
  const matched = records.filter((entry) => {
    if (filters.action) {
      const action = String(entry.action ?? entry.type ?? '').toLowerCase();
      if (!action.includes(filters.action)) return false;
    }
    if (filters.status !== 'all' && entryOutcome(entry) !== filters.status) return false;
    if (filters.q && !searchableText(entry).includes(filters.q)) return false;
    return true;
  });
  return {
    entries: matched.slice(0, filters.limit),
    matched: matched.length,
    total: records.length,
    filters,
  };
}
