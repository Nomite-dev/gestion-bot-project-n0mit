import {
  buildSelfCheckSpec,
  runModuleSelfChecks,
  type ModuleSelfCheckInput,
  type SelfCheckReport,
} from './module-selfcheck';

/**
 * V2-131 - cablage runtime de l'autodiagnostic par module (V2-128).
 * Construit les entrees depuis l'etat reel des modules et le rapport de sante
 * borne, sans exposer de message d'erreur brut ni de secret.
 */

export interface SelfCheckModuleLike {
  id: string;
  version?: string | null;
  cut?: boolean | null;
}

export interface SelfCheckHealthModuleLike {
  id: string;
  status?: string | null;
  cut?: boolean | null;
  executions?: number | null;
  faults?: number | null;
  avgMs?: number | null;
}

export interface SelfCheckHealthReportLike {
  ok?: boolean | null;
  modules?: readonly SelfCheckHealthModuleLike[] | null;
}

/** Traduit modules charges et sante bornee en entrees d'autodiagnostic (seuils par defaut). */
export function selfCheckInputsFromHealth(
  modules: readonly SelfCheckModuleLike[],
  report: SelfCheckHealthReportLike | null | undefined,
): ModuleSelfCheckInput[] {
  const byId = new Map<string, SelfCheckHealthModuleLike>();
  for (const entry of report?.modules ?? []) {
    if (entry && typeof entry.id === 'string') byId.set(entry.id, entry);
  }
  return modules.map((module) => {
    const health = byId.get(module.id);
    const input: ModuleSelfCheckInput = {
      module: module.id,
      label: module.id,
      loaded: module.cut !== true,
    };
    if (health && typeof health.avgMs === 'number' && Number.isFinite(health.avgMs) && (health.executions ?? 0) > 0) {
      input.latencyMs = Math.max(0, Math.round(health.avgMs));
    }
    return input;
  });
}

/** Rapport d'autodiagnostic complet, calcule a la demande depuis l'etat runtime. */
export function buildRuntimeSelfCheck(
  modules: readonly SelfCheckModuleLike[],
  report: SelfCheckHealthReportLike | null | undefined,
  options: { now?: number } = {},
): SelfCheckReport {
  return runModuleSelfChecks(selfCheckInputsFromHealth(modules, report), {
    checkedAt: typeof options.now === 'number' && Number.isFinite(options.now) ? Math.round(options.now) : Date.now(),
  });
}

/** Resume compact et borne du self-check, destine au snapshot /health. */
export function selfCheckSnapshot(report: SelfCheckReport): { checkedAt: number; summary: SelfCheckReport['summary']; degraded: string[] } {
  const degraded = report.results.filter((result) => result.status !== 'ok').map((result) => result.module).slice(0, 20);
  return { checkedAt: report.checkedAt, summary: report.summary, degraded };
}

/** Apercu Components V2 du self-check (repli embed inclus dans la spec). */
export function selfCheckSpec(report: SelfCheckReport) {
  return buildSelfCheckSpec(report);
}
