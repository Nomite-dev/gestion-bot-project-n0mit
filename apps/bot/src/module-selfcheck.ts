import type { EmbedSpec } from './commands';

/**
 * V2-128 - autodiagnostic interactif par module (0.7.0-E).
 * Module pur : controle chargement, permissions, emojis et latence, synthese par module
 * et vue Components V2 avec repli embed.
 */

export interface ModulePermissionCheck {
  name: string;
  granted: boolean;
  /** Une permission requise manquante degrade en echec ; une permission facultative en avertissement. */
  required?: boolean;
}

export interface ModuleEmojiCheck {
  expected: number;
  present: number;
}

export interface ModuleSelfCheckInput {
  module: string;
  label: string;
  loaded: boolean;
  latencyMs?: number;
  permissions?: readonly ModulePermissionCheck[];
  emojis?: ModuleEmojiCheck;
}

export interface SelfCheckThresholds {
  warningMs: number;
  criticalMs: number;
}

export const SELFCHECK_DEFAULT_THRESHOLDS: SelfCheckThresholds = { warningMs: 250, criticalMs: 800 };

export type SelfCheckLevel = 'ok' | 'warn' | 'fail' | 'inconnu';
export type SelfCheckCode = 'module' | 'permissions' | 'emojis' | 'latence';
export type ModuleSelfCheckStatus = 'ok' | 'degrade' | 'inconnu';

export interface SelfCheckItem {
  code: SelfCheckCode;
  level: SelfCheckLevel;
  ok: boolean;
  detail: string;
}

export interface ModuleSelfCheckResult {
  module: string;
  label: string;
  status: ModuleSelfCheckStatus;
  items: SelfCheckItem[];
  latencyMs: number | null;
}

export interface SelfCheckReport {
  checkedAt: number;
  results: ModuleSelfCheckResult[];
  summary: { total: number; ok: number; degraded: number; unknown: number };
}

function statusFor(items: readonly SelfCheckItem[]): ModuleSelfCheckStatus {
  if (items.some((item) => item.level === 'fail' || item.level === 'warn')) return 'degrade';
  if (items.some((item) => item.level === 'inconnu')) return 'inconnu';
  return 'ok';
}

/** Autodiagnostic d'un module : chargement, permissions, emojis et latence. */
export function runModuleSelfCheck(
  input: ModuleSelfCheckInput,
  thresholds: SelfCheckThresholds = SELFCHECK_DEFAULT_THRESHOLDS,
): ModuleSelfCheckResult {
  const items: SelfCheckItem[] = [];
  if (input.loaded) {
    items.push({ code: 'module', level: 'ok', ok: true, detail: 'module charge' });
  } else {
    items.push({ code: 'module', level: 'fail', ok: false, detail: 'module non charge' });
  }

  const permissions = input.permissions;
  if (Array.isArray(permissions) && permissions.length > 0) {
    const missing = permissions.filter((permission) => permission.granted !== true);
    if (missing.length === 0) {
      items.push({ code: 'permissions', level: 'ok', ok: true, detail: String(permissions.length) + ' permission(s) accordee(s)' });
    } else {
      const requiredMissing = missing.filter((permission) => permission.required !== false);
      items.push({
        code: 'permissions',
        level: requiredMissing.length > 0 ? 'fail' : 'warn',
        ok: false,
        detail: 'manquante(s) : ' + missing.slice(0, 5).map((permission) => permission.name).join(', '),
      });
    }
  } else {
    items.push({ code: 'permissions', level: 'inconnu', ok: false, detail: 'aucune permission fournie' });
  }

  const emojis = input.emojis;
  if (emojis && Number.isFinite(emojis.expected) && Number.isFinite(emojis.present)) {
    const expected = Math.max(0, Math.trunc(emojis.expected));
    const present = Math.max(0, Math.trunc(emojis.present));
    if (present >= expected) {
      items.push({ code: 'emojis', level: 'ok', ok: true, detail: String(present) + ' / ' + String(expected) + ' emoji(s) present(s)' });
    } else {
      items.push({ code: 'emojis', level: 'warn', ok: false, detail: String(expected - present) + ' emoji(s) manquant(s) sur ' + String(expected) });
    }
  } else {
    items.push({ code: 'emojis', level: 'inconnu', ok: false, detail: 'aucun controle d emoji' });
  }

  const latency = input.latencyMs;
  if (typeof latency === 'number' && Number.isFinite(latency) && latency >= 0) {
    if (latency > thresholds.criticalMs) {
      items.push({ code: 'latence', level: 'fail', ok: false, detail: 'latence critique : ' + String(Math.round(latency)) + ' ms (seuil ' + String(thresholds.criticalMs) + ' ms)' });
    } else if (latency > thresholds.warningMs) {
      items.push({ code: 'latence', level: 'warn', ok: false, detail: 'latence elevee : ' + String(Math.round(latency)) + ' ms (seuil ' + String(thresholds.warningMs) + ' ms)' });
    } else {
      items.push({ code: 'latence', level: 'ok', ok: true, detail: 'latence ' + String(Math.round(latency)) + ' ms' });
    }
  } else {
    items.push({ code: 'latence', level: 'inconnu', ok: false, detail: 'latence non mesuree' });
  }

  return {
    module: input.module,
    label: input.label,
    status: statusFor(items),
    items,
    latencyMs: typeof latency === 'number' && Number.isFinite(latency) ? Math.round(latency) : null,
  };
}

export interface SelfCheckReportOptions {
  thresholds?: SelfCheckThresholds;
  checkedAt?: number;
}

/** Autodiagnostic d'un ensemble de modules, avec compteurs de synthese. */
export function runModuleSelfChecks(
  inputs: readonly ModuleSelfCheckInput[],
  options: SelfCheckReportOptions = {},
): SelfCheckReport {
  const thresholds = options.thresholds ?? SELFCHECK_DEFAULT_THRESHOLDS;
  const results = inputs.map((input) => runModuleSelfCheck(input, thresholds));
  return {
    checkedAt: typeof options.checkedAt === 'number' && Number.isFinite(options.checkedAt) ? options.checkedAt : 0,
    results,
    summary: {
      total: results.length,
      ok: results.filter((result) => result.status === 'ok').length,
      degraded: results.filter((result) => result.status === 'degrade').length,
      unknown: results.filter((result) => result.status === 'inconnu').length,
    },
  };
}

export const SELFCHECK_PREVIEW_MAX = 4000;

const STATUS_ICONS: Record<ModuleSelfCheckStatus, string> = { ok: '✅', degrade: '⚠️', inconnu: '❔' };
const STATUS_LABELS: Record<ModuleSelfCheckStatus, string> = { ok: 'ok', degrade: 'degrade', inconnu: 'inconnu' };

function truncateSelfCheck(text: string, max: number = SELFCHECK_PREVIEW_MAX): string {
  const limit = Math.max(1, max);
  return text.length <= limit ? text : text.slice(0, limit - 1) + '\u2026';
}

/** Texte Components V2 de l'autodiagnostic, borne a 4 000 caracteres. */
export function buildSelfCheckV2Text(report: SelfCheckReport, maxChars: number = SELFCHECK_PREVIEW_MAX): string {
  const lines: string[] = [
    '### Autodiagnostic des modules',
    String(report.summary.total) + ' module(s) · ok : ' + String(report.summary.ok) + ' · degrade : ' + String(report.summary.degraded) + ' · inconnu : ' + String(report.summary.unknown),
  ];
  for (const result of report.results) {
    const problems = result.items.filter((item) => item.level !== 'ok').map((item) => item.code + ' : ' + item.detail);
    const suffix = problems.length > 0 ? ' — ' + problems.join(' ; ') : '';
    const latency = result.latencyMs === null ? '' : ' · ' + String(result.latencyMs) + ' ms';
    lines.push(STATUS_ICONS[result.status] + ' **' + result.label + '** (' + result.module + ') · ' + STATUS_LABELS[result.status] + latency + suffix);
  }
  return truncateSelfCheck(lines.join('\n'), Math.min(SELFCHECK_PREVIEW_MAX, Math.max(1, maxChars)));
}

/** Embed de repli et texte Components V2 de l'autodiagnostic par module. */
export function buildSelfCheckSpec(report: SelfCheckReport, options: { title?: string } = {}): EmbedSpec {
  const title = typeof options.title === 'string' && options.title.trim().length > 0
    ? options.title.trim().slice(0, 200)
    : 'Autodiagnostic des modules';
  const summary = String(report.summary.total) + ' module(s) : ' + String(report.summary.ok) + ' ok, ' + String(report.summary.degraded) + ' degrade(s), ' + String(report.summary.unknown) + ' inconnu(s).';
  const toFlag = report.results.filter((result) => result.status !== 'ok').slice(0, 5);
  const fields = toFlag.map((result) => ({
    name: (STATUS_ICONS[result.status] + ' ' + result.label).slice(0, 200),
    value: result.items.filter((item) => item.level !== 'ok').map((item) => item.code + ' : ' + item.detail).join(' ; ').slice(0, 300) || result.status,
  }));
  return {
    title,
    domain: 'diagnostics',
    description: summary,
    fields,
    footer: 'Self-check par module · permissions, emojis, latence',
    v2Text: buildSelfCheckV2Text(report),
  };
}
