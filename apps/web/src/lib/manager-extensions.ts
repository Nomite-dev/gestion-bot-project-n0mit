/** Normalisation en lecture seule de l’état extensions renvoyé par le bot au panel manager. */
export type ManagerExtensionTone = 'ok' | 'warn' | 'err';

export interface ManagerExtensionHealthView {
  status: 'healthy' | 'disabled' | 'provider_error' | 'unavailable' | 'invalid';
  label: string;
  active: boolean;
  isolated: boolean;
  failures: number;
  totalCalls: number;
  totalFailures: number;
  lastError: string | null;
  circuitOpenUntil: number | null;
}

export interface ManagerExtensionTrialView {
  used: boolean;
  active: boolean;
  expiresAt: string | null;
}

export interface ManagerExtensionRow {
  id: string;
  name: string;
  description: string;
  status: string;
  statusLabel: string;
  installed: boolean;
  declared: boolean;
  authorized: boolean;
  installedDefault: boolean;
  active: boolean;
  free: boolean;
  quotaExempt: boolean;
  trial: ManagerExtensionTrialView;
  trialBlockedByQuota: boolean;
  health: ManagerExtensionHealthView;
  providerError: boolean;
  tone: ManagerExtensionTone;
  canToggle: boolean;
  canIsolate: boolean;
  canTrial: boolean;
  canDeclare: boolean;
  canAuthorize: boolean;
  canInstall: boolean;
  canUninstall: boolean;
}

export interface ManagerExtensionsView {
  plan: string;
  quota: { premium: boolean; limit: number | null; used: number; remaining: number | null; enforced: boolean };
  extensions: ManagerExtensionRow[];
  totals: { total: number; installed: number; active: number; providerErrors: number; isolated: number; trialsActive: number };
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}
function bool(value: unknown): boolean { return value === true; }
function int(value: unknown): number { return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0; }
function nullableInt(value: unknown): number | null { return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null; }

const STATUS_LABELS: Record<string, string> = {
  installed_default: 'Installée',
  available: 'Disponible',
  coming_soon: 'Bientôt disponible',
  invalid: 'Invalide',
};

const HEALTH_STATUSES = new Set(['healthy', 'disabled', 'provider_error', 'unavailable', 'invalid']);

function normalizeHealth(value: unknown): ManagerExtensionHealthView {
  const h = record(value);
  const rawStatus = text(h?.status, 'unavailable');
  const status = (HEALTH_STATUSES.has(rawStatus) ? rawStatus : 'unavailable') as ManagerExtensionHealthView['status'];
  return {
    status,
    label: text(h?.label, status === 'healthy' ? 'Saine' : status),
    active: bool(h?.active),
    isolated: bool(h?.isolated),
    failures: int(h?.failures),
    totalCalls: int(h?.totalCalls),
    totalFailures: int(h?.totalFailures),
    lastError: text(h?.lastError) || null,
    circuitOpenUntil: nullableInt(h?.circuitOpenUntil),
  };
}

/** Transforme la réponse { state: { plan, quota, extensions } } en vue sûre pour l’écran manager. */
export function buildManagerExtensionsView(payload: unknown): ManagerExtensionsView | null {
  const root = record(payload);
  const state = record(root?.state);
  if (!state) return null;
  const quotaRaw = record(state.quota);
  const premium = bool(quotaRaw?.premium);
  const limit = nullableInt(quotaRaw?.limit);
  const used = int(quotaRaw?.used);
  const quota = {
    premium,
    limit,
    used,
    remaining: limit === null ? null : Math.max(0, limit - used),
    enforced: bool(quotaRaw?.enforced),
  };
  const rawList = Array.isArray(state.extensions) ? state.extensions : [];
  const extensions: ManagerExtensionRow[] = [];
  for (const item of rawList) {
    const entry = record(item);
    const id = text(entry?.id);
    if (!entry || !id) continue;
    const status = text(entry.status, 'invalid');
    const installed = bool(entry.installed);
    const installedDefault = status === 'installed_default';
    const declared = bool(entry.declared);
    const authorized = installedDefault ? installed : bool(entry.authorized);
    const active = bool(entry.active);
    const quotaExempt = bool(entry.quotaExempt);
    const health = normalizeHealth(entry.health);
    const trialRaw = record(entry.trial);
    const trial: ManagerExtensionTrialView = { used: bool(trialRaw?.used), active: bool(trialRaw?.active), expiresAt: text(trialRaw?.expiresAt) || null };
    const providerError = health.status === 'provider_error';
    const toggleable = installed && status !== 'invalid' && status !== 'coming_soon' && health.status !== 'unavailable';
    const canToggle = toggleable && authorized;
    const trialBlockedByQuota = !installed && trial.used !== true && status === 'available' && quota.enforced && !quotaExempt && quota.remaining !== null && quota.remaining <= 0;
    const canTrial = status === 'available' && !installed && trial.used !== true && !trialBlockedByQuota;
    const canDeclare = status === 'available' && !installed && !declared && !trialBlockedByQuota;
    const canInstall = status === 'available' && !installed && !trialBlockedByQuota;
    const canAuthorize = declared && !authorized && status === 'available';
    const canUninstall = installed && !installedDefault && status !== 'invalid';
    const tone: ManagerExtensionTone = providerError || status === 'invalid' || health.status === 'invalid' ? 'err' : active ? 'ok' : 'warn';
    const effectiveStatusLabel = declared && !authorized ? 'À autoriser' : STATUS_LABELS[status] ?? status;
    extensions.push({
      id,
      name: text(entry.name, id),
      description: text(entry.description),
      status,
      statusLabel: effectiveStatusLabel,
      installed,
      declared,
      authorized,
      installedDefault,
      active,
      free: bool(entry.free),
      quotaExempt,
      trial,
      trialBlockedByQuota,
      health,
      providerError,
      tone,
      canToggle,
      canIsolate: installed && authorized && status !== 'invalid' && !health.isolated,
      canTrial,
      canDeclare,
      canAuthorize,
      canInstall,
      canUninstall,
    });
  }
  return {
    plan: text(state.plan, 'free'),
    quota,
    extensions,
    totals: {
      total: extensions.length,
      installed: extensions.filter((item) => item.installed).length,
      active: extensions.filter((item) => item.active).length,
      providerErrors: extensions.filter((item) => item.providerError).length,
      isolated: extensions.filter((item) => item.health.isolated).length,
      trialsActive: extensions.filter((item) => item.trial.active).length,
    },
  };
}
