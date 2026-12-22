/**
 * Rapport de sante des modules : compteurs bornes d'executions, de latence et d'erreurs.
 * Module pur, sans base ni Discord, pour rester testable et sans fuite de message brut.
 */

export interface ModuleHealthMonitorOptions {
  /** Fenetre glissante des erreurs recentes, en millisecondes. */
  windowMs?: number;
  /** Nombre maximal de modules suivis ; au-dela, le compteur de rejets augmente. */
  maxModules?: number;
  /** Nombre maximal d'horodatages d'erreurs conserves par module. */
  maxFaultSamples?: number;
  /** Seuil au-dela duquel une execution est comptee comme lente. */
  slowMs?: number;
  /** Latence maximale enregistree par echantillon, pour borner les valeurs. */
  maxLatencyMs?: number;
  /** Plafond des compteurs cumules. */
  maxCount?: number;
}

interface ModuleCounters {
  executions: number;
  faults: number;
  slow: number;
  totalMs: number;
  maxMs: number;
  lastMs: number | null;
  lastFaultAt: number | null;
  faultTimes: number[];
}

export interface ModuleHealthEntry {
  id: string;
  executions: number;
  faults: number;
  faultsRecent: number;
  slow: number;
  totalMs: number;
  avgMs: number;
  maxMs: number;
  lastMs: number | null;
  lastFaultAgeSec: number | null;
  cut: boolean;
  status: 'ok' | 'degraded' | 'cut';
}

export interface ModuleHealthTotals {
  modules: number;
  executions: number;
  faults: number;
  faultsRecent: number;
  slow: number;
  cut: number;
  maxMs: number;
  droppedModules: number;
}

export interface ModuleHealthReport {
  ok: boolean;
  status: 'ok' | 'degraded';
  windowMs: number;
  maxModules: number;
  maxFaultSamples: number;
  slowThresholdMs: number;
  modules: ModuleHealthEntry[];
  totals: ModuleHealthTotals;
  alerts: string[];
}

const DEFAULTS = {
  windowMs: 60_000,
  maxModules: 128,
  maxFaultSamples: 64,
  slowMs: 1_500,
  maxLatencyMs: 3_600_000,
  maxCount: 1_000_000_000,
};

function boundedInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : fallback;
  return Math.max(min, Math.min(max, n));
}

function satAdd(current: number, delta: number, max: number): number {
  const sum = current + Math.max(0, delta);
  return Math.min(max, sum);
}

function blankCounters(): ModuleCounters {
  return { executions: 0, faults: 0, slow: 0, totalMs: 0, maxMs: 0, lastMs: null, lastFaultAt: null, faultTimes: [] };
}

function normalizeModuleId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9:_-]+/g, '-').replace(/-+/g, '-').slice(0, 64);
  if (!cleaned) return null;
  if (/(?:secret|password|passwd|api[_-]?key|bearer|vhp_|sk-|ghp_|github_pat_)/i.test(cleaned)) return 'module-masque';
  return cleaned;
}

export class ModuleHealthMonitor {
  private readonly modules = new Map<string, ModuleCounters>();
  private dropped = 0;
  private readonly windowMs: number;
  private readonly maxModules: number;
  private readonly maxFaultSamples: number;
  private readonly slowMs: number;
  private readonly maxLatencyMs: number;
  private readonly maxCount: number;
  private readonly maxTotalMs: number;

  constructor(options: ModuleHealthMonitorOptions = {}) {
    this.windowMs = boundedInt(options.windowMs, DEFAULTS.windowMs, 1, 86_400_000);
    this.maxModules = boundedInt(options.maxModules, DEFAULTS.maxModules, 1, 2_048);
    this.maxFaultSamples = boundedInt(options.maxFaultSamples, DEFAULTS.maxFaultSamples, 1, 1_024);
    this.slowMs = boundedInt(options.slowMs, DEFAULTS.slowMs, 1, 3_600_000);
    this.maxLatencyMs = boundedInt(options.maxLatencyMs, DEFAULTS.maxLatencyMs, 1, 3_600_000);
    this.maxCount = boundedInt(options.maxCount, DEFAULTS.maxCount, 1, 1_000_000_000);
    this.maxTotalMs = Math.min(Number.MAX_SAFE_INTEGER, this.maxCount * this.maxLatencyMs);
  }

  private entry(moduleId: unknown): ModuleCounters | null {
    const id = normalizeModuleId(moduleId);
    if (!id) return null;
    const existing = this.modules.get(id);
    if (existing) return existing;
    if (this.modules.size >= this.maxModules) {
      this.dropped = satAdd(this.dropped, 1, this.maxCount);
      return null;
    }
    const created = blankCounters();
    this.modules.set(id, created);
    return created;
  }

  /** Declare un module charge meme sans execution, pour qu'il apparaisse dans le rapport. */
  track(moduleId: unknown): boolean {
    return this.entry(moduleId) !== null;
  }

  recordExecution(moduleId: unknown, durationMs: unknown, now: unknown = Date.now()): boolean {
    const counters = this.entry(moduleId);
    if (!counters) return false;
    const at = typeof now === 'number' && Number.isFinite(now) ? Math.max(0, Math.floor(now)) : Date.now();
    const raw = typeof durationMs === 'number' && Number.isFinite(durationMs) ? durationMs : 0;
    const ms = Math.max(0, Math.min(this.maxLatencyMs, Math.round(raw)));
    counters.executions = satAdd(counters.executions, 1, this.maxCount);
    counters.totalMs = satAdd(counters.totalMs, ms, this.maxTotalMs);
    counters.maxMs = Math.max(counters.maxMs, ms);
    counters.lastMs = ms;
    if (ms >= this.slowMs) counters.slow = satAdd(counters.slow, 1, this.maxCount);
    this.prune(counters, at);
    return true;
  }

  recordFault(moduleId: unknown, now: unknown = Date.now()): boolean {
    const counters = this.entry(moduleId);
    if (!counters) return false;
    const at = typeof now === 'number' && Number.isFinite(now) ? Math.max(0, Math.floor(now)) : Date.now();
    counters.faults = satAdd(counters.faults, 1, this.maxCount);
    counters.lastFaultAt = at;
    counters.faultTimes.push(at);
    if (counters.faultTimes.length > this.maxFaultSamples) counters.faultTimes.splice(0, counters.faultTimes.length - this.maxFaultSamples);
    this.prune(counters, at);
    return true;
  }

  private prune(counters: ModuleCounters, now: number): void {
    counters.faultTimes = counters.faultTimes.filter((at) => now - at < this.windowMs);
    if (counters.faultTimes.length > this.maxFaultSamples) counters.faultTimes.splice(0, counters.faultTimes.length - this.maxFaultSamples);
  }

  snapshot(now: unknown = Date.now(), cutIds: Iterable<unknown> = []): ModuleHealthReport {
    const at = typeof now === 'number' && Number.isFinite(now) ? Math.max(0, Math.floor(now)) : Date.now();
    const cutSet = new Set<string>();
    for (const raw of cutIds) {
      const id = normalizeModuleId(raw);
      if (id) cutSet.add(id);
    }
    const entries = new Map(this.modules);
    for (const id of cutSet) if (!entries.has(id)) entries.set(id, blankCounters());
    const modules: ModuleHealthEntry[] = [...entries.entries()].map(([id, counters]) => {
      this.prune(counters, at);
      const faultsRecent = counters.faultTimes.length;
      const cut = cutSet.has(id);
      const status: ModuleHealthEntry['status'] = cut ? 'cut' : (faultsRecent > 0 ? 'degraded' : 'ok');
      return {
        id,
        executions: counters.executions,
        faults: counters.faults,
        faultsRecent,
        slow: counters.slow,
        totalMs: counters.totalMs,
        avgMs: counters.executions > 0 ? Math.round(counters.totalMs / counters.executions) : 0,
        maxMs: counters.maxMs,
        lastMs: counters.lastMs,
        lastFaultAgeSec: counters.lastFaultAt === null ? null : Math.max(0, Math.round((at - counters.lastFaultAt) / 1000)),
        cut,
        status,
      };
    }).sort((a, b) => a.id.localeCompare(b.id));

    let executions = 0;
    let faults = 0;
    let faultsRecent = 0;
    let slow = 0;
    let maxMs = 0;
    const cutModules: string[] = [];
    for (const m of modules) {
      executions = satAdd(executions, m.executions, this.maxTotalMs);
      faults = satAdd(faults, m.faults, this.maxTotalMs);
      faultsRecent = satAdd(faultsRecent, m.faultsRecent, this.maxTotalMs);
      slow = satAdd(slow, m.slow, this.maxTotalMs);
      maxMs = Math.max(maxMs, m.maxMs);
      if (m.cut) cutModules.push(m.id);
    }
    const alerts: string[] = [];
    if (cutModules.length) alerts.push(('module(s) coupe(s) : ' + cutModules.join(', ')).slice(0, 240));
    if (faultsRecent > 0) alerts.push(faultsRecent + ' erreur(s) recente(s)');
    if (this.dropped > 0) alerts.push(this.dropped + ' module(s) ignore(s) par le plafond');
    return {
      ok: alerts.length === 0,
      status: alerts.length === 0 ? 'ok' : 'degraded',
      windowMs: this.windowMs,
      maxModules: this.maxModules,
      maxFaultSamples: this.maxFaultSamples,
      slowThresholdMs: this.slowMs,
      modules,
      totals: {
        modules: modules.length,
        executions,
        faults,
        faultsRecent,
        slow,
        cut: cutModules.length,
        maxMs,
        droppedModules: this.dropped,
      },
      alerts,
    };
  }
}

/** Fusionne plusieurs rapports de bots en un rapport unique, sans exposer de valeur brute. */
export function mergeModuleHealthReports(reports: readonly ModuleHealthReport[]): ModuleHealthReport {
  const windowMs = reports.reduce((best, r) => Math.max(best, r.windowMs), DEFAULTS.windowMs);
  const maxModules = reports.length ? reports.reduce((sum, r) => sum + r.maxModules, 0) : DEFAULTS.maxModules;
  const maxFaultSamples = reports.reduce((best, r) => Math.max(best, r.maxFaultSamples), DEFAULTS.maxFaultSamples);
  const slowThresholdMs = reports.length ? Math.min(...reports.map((r) => r.slowThresholdMs)) : DEFAULTS.slowMs;
  const maxTotal = DEFAULTS.maxCount * DEFAULTS.maxLatencyMs;
  const byId = new Map<string, ModuleHealthEntry>();
  let droppedModules = 0;
  for (const report of reports) {
    droppedModules = satAdd(droppedModules, report.totals.droppedModules, DEFAULTS.maxCount);
    for (const m of report.modules) {
      const prev = byId.get(m.id);
      const faultsRecent = satAdd(prev?.faultsRecent ?? 0, m.faultsRecent, DEFAULTS.maxCount);
      const cut = Boolean(prev?.cut || m.cut);
      const executions = satAdd(prev?.executions ?? 0, m.executions, DEFAULTS.maxCount);
      const totalMs = satAdd(prev?.totalMs ?? 0, m.totalMs, maxTotal);
      const lastFaultAgeSec = prev?.lastFaultAgeSec === null || prev?.lastFaultAgeSec === undefined
        ? m.lastFaultAgeSec
        : (m.lastFaultAgeSec === null ? prev.lastFaultAgeSec : Math.min(prev.lastFaultAgeSec, m.lastFaultAgeSec));
      byId.set(m.id, {
        id: m.id,
        executions,
        faults: satAdd(prev?.faults ?? 0, m.faults, DEFAULTS.maxCount),
        faultsRecent,
        slow: satAdd(prev?.slow ?? 0, m.slow, DEFAULTS.maxCount),
        totalMs,
        avgMs: executions > 0 ? Math.round(totalMs / executions) : 0,
        maxMs: Math.max(prev?.maxMs ?? 0, m.maxMs),
        lastMs: m.lastMs ?? prev?.lastMs ?? null,
        lastFaultAgeSec,
        cut,
        status: cut ? 'cut' : (faultsRecent > 0 ? 'degraded' : 'ok'),
      });
    }
  }
  const modules = [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
  let executions = 0;
  let faults = 0;
  let faultsRecent = 0;
  let slow = 0;
  let maxMs = 0;
  const cutModules: string[] = [];
  for (const m of modules) {
    executions = satAdd(executions, m.executions, DEFAULTS.maxCount);
    faults = satAdd(faults, m.faults, DEFAULTS.maxCount);
    faultsRecent = satAdd(faultsRecent, m.faultsRecent, DEFAULTS.maxCount);
    slow = satAdd(slow, m.slow, DEFAULTS.maxCount);
    maxMs = Math.max(maxMs, m.maxMs);
    if (m.cut) cutModules.push(m.id);
  }
  const alerts: string[] = [];
  if (cutModules.length) alerts.push(('module(s) coupe(s) : ' + cutModules.join(', ')).slice(0, 240));
  if (faultsRecent > 0) alerts.push(faultsRecent + ' erreur(s) recente(s)');
  if (droppedModules > 0) alerts.push(droppedModules + ' module(s) ignore(s) par le plafond');
  return {
    ok: alerts.length === 0,
    status: alerts.length === 0 ? 'ok' : 'degraded',
    windowMs,
    maxModules,
    maxFaultSamples,
    slowThresholdMs,
    modules,
    totals: {
      modules: modules.length,
      executions,
      faults,
      faultsRecent,
      slow,
      cut: cutModules.length,
      maxMs,
      droppedModules,
    },
    alerts,
  };
}
