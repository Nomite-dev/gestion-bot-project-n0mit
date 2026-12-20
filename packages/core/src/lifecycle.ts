export const LIFECYCLE_STATUSES = ['scheduled', 'active', 'ended', 'cancelled'] as const;
export type LifecycleStatus = (typeof LIFECYCLE_STATUSES)[number];

export interface LifecycleWindow {
  status?: string | null;
  startsAt?: string | number | Date | null;
  endsAt?: string | number | Date | null;
}

export interface LifecycleRecord extends LifecycleWindow {
  id: string;
}

export function normalizeLifecycleStatus(raw: unknown): LifecycleStatus {
  return typeof raw === 'string' && (LIFECYCLE_STATUSES as readonly string[]).includes(raw) ? (raw as LifecycleStatus) : 'active';
}

export function parseLifecycleTime(value: string | number | Date | null | undefined): number | null {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim()) {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

export function effectiveLifecycleStatus(record: LifecycleWindow, nowMs: number = Date.now()): LifecycleStatus {
  const stored = normalizeLifecycleStatus(record.status);
  if (stored === 'ended' || stored === 'cancelled') return stored;
  const startsAt = parseLifecycleTime(record.startsAt);
  const endsAt = parseLifecycleTime(record.endsAt);
  if (endsAt !== null && nowMs >= endsAt) return 'ended';
  if (startsAt !== null && nowMs < startsAt) return 'scheduled';
  return 'active';
}

export interface LifecycleTransition {
  from: LifecycleStatus;
  to: LifecycleStatus;
  changed: boolean;
  action: 'none' | 'activate' | 'close';
}

export function lifecycleTransition(record: LifecycleWindow, nowMs: number = Date.now()): LifecycleTransition {
  const from = normalizeLifecycleStatus(record.status);
  const to = effectiveLifecycleStatus({ ...record, status: from }, nowMs);
  const changed = from !== to;
  const action: LifecycleTransition['action'] = changed && to === 'active' ? 'activate' : changed && to === 'ended' ? 'close' : 'none';
  return { from, to, changed, action };
}

export interface RecoveryPlan<T extends LifecycleRecord> {
  activate: T[];
  close: T[];
  keep: T[];
}

export function planLifecycleRecovery<T extends LifecycleRecord>(records: readonly T[], nowMs: number = Date.now()): RecoveryPlan<T> {
  const plan: RecoveryPlan<T> = { activate: [], close: [], keep: [] };
  for (const record of records) {
    const transition = lifecycleTransition(record, nowMs);
    if (transition.action === 'activate') plan.activate.push(record);
    else if (transition.action === 'close') plan.close.push(record);
    else plan.keep.push(record);
  }
  return plan;
}

export function nextLifecycleCheckDelayMs(record: LifecycleWindow, nowMs: number = Date.now()): number | null {
  const status = effectiveLifecycleStatus(record, nowMs);
  if (status === 'ended' || status === 'cancelled') return null;
  const startsAt = parseLifecycleTime(record.startsAt);
  const endsAt = parseLifecycleTime(record.endsAt);
  if (status === 'scheduled' && startsAt !== null) return Math.max(0, startsAt - nowMs);
  if (status === 'active' && endsAt !== null) return Math.max(0, endsAt - nowMs);
  return null;
}

export interface LifecycleRecoveryHandlers<T extends LifecycleRecord> {
  activate(record: T): Promise<void> | void;
  close(record: T): Promise<void> | void;
  onError?(record: T, phase: 'activate' | 'close', error: unknown): void;
}

export interface LifecycleRecoveryReport {
  activated: string[];
  closed: string[];
  kept: string[];
  failed: Array<{ id: string; phase: 'activate' | 'close'; error: string }>;
}

export async function runLifecycleRecovery<T extends LifecycleRecord>(
  records: readonly T[],
  nowMs: number,
  handlers: LifecycleRecoveryHandlers<T>,
): Promise<LifecycleRecoveryReport> {
  const plan = planLifecycleRecovery(records, nowMs);
  const report: LifecycleRecoveryReport = { activated: [], closed: [], kept: plan.keep.map((r) => r.id), failed: [] };
  for (const record of plan.activate) {
    try {
      await handlers.activate(record);
      report.activated.push(record.id);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      report.failed.push({ id: record.id, phase: 'activate', error: message });
      handlers.onError?.(record, 'activate', error);
    }
  }
  for (const record of plan.close) {
    try {
      await handlers.close(record);
      report.closed.push(record.id);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      report.failed.push({ id: record.id, phase: 'close', error: message });
      handlers.onError?.(record, 'close', error);
    }
  }
  return report;
}
