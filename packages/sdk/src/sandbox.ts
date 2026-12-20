export type SandboxStatus = 'active' | 'quarantined' | 'disabled';

export interface ExtensionSandboxOptions {
  timeoutMs?: number;
  maxFailures?: number;
  maxConcurrentPerExtension?: number;
  clock?: () => number;
}

export interface ExtensionSandboxEntry {
  extensionId: string;
  status: SandboxStatus;
  failures: number;
  totalRuns: number;
  totalFailures: number;
  inFlight: number;
  lastRunAt?: number;
  lastError?: string;
  reason?: string;
}

export type SandboxRunResult<T> =
  | { ok: true; value: T; durationMs: number }
  | { ok: false; error: string; code: 'timeout' | 'exception' | 'disabled' | 'quarantined' | 'concurrency'; quarantined: boolean; durationMs: number };

export class SandboxTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super('délai d’exécution dépassé (' + timeoutMs + ' ms)');
    this.name = 'SandboxTimeoutError';
  }
}

/**
 * Confinement d'exécution d'une extension : timeout, absorption des exceptions,
 * limitation de concurrence et quarantaine automatique après N échecs.
 * Une extension désactivée d'urgence ou en quarantaine n'exécute plus aucun code,
 * sans jamais faire tomber le processus hôte.
 */
export class ExtensionSandbox {
  private readonly timeoutMs: number;
  private readonly maxFailures: number;
  private readonly maxConcurrentPerExtension: number;
  private readonly clock: () => number;
  private readonly entries = new Map<string, ExtensionSandboxEntry>();

  constructor(options: ExtensionSandboxOptions = {}) {
    this.timeoutMs = Number.isFinite(options.timeoutMs) && (options.timeoutMs ?? 0) > 0 ? Number(options.timeoutMs) : 5_000;
    this.maxFailures = Number.isFinite(options.maxFailures) && (options.maxFailures ?? 0) > 0 ? Math.floor(Number(options.maxFailures)) : 3;
    this.maxConcurrentPerExtension = Number.isFinite(options.maxConcurrentPerExtension) && (options.maxConcurrentPerExtension ?? 0) > 0 ? Math.floor(Number(options.maxConcurrentPerExtension)) : 4;
    this.clock = options.clock ?? (() => Date.now());
  }

  private entry(extensionId: string): ExtensionSandboxEntry {
    let e = this.entries.get(extensionId);
    if (!e) {
      e = { extensionId, status: 'active', failures: 0, totalRuns: 0, totalFailures: 0, inFlight: 0 };
      this.entries.set(extensionId, e);
    }
    return e;
  }

  private fail(entry: ExtensionSandboxEntry, code: 'timeout' | 'exception', error: string, startedAt: number): SandboxRunResult<never> {
    entry.failures += 1;
    entry.totalFailures += 1;
    entry.lastError = error;
    if (entry.failures >= this.maxFailures) {
      entry.status = 'quarantined';
      entry.reason = 'quarantaine automatique après ' + entry.failures + ' échecs';
    }
    return { ok: false, error, code, quarantined: entry.status === 'quarantined', durationMs: Math.max(0, this.clock() - startedAt) };
  }

  async run<T>(extensionId: string, task: (signal: AbortSignal) => T | Promise<T>): Promise<SandboxRunResult<T>> {
    const entry = this.entry(extensionId);
    const startedAt = this.clock();
    if (entry.status === 'disabled') return { ok: false, error: entry.reason ?? 'extension désactivée', code: 'disabled', quarantined: false, durationMs: 0 };
    if (entry.status === 'quarantined') return { ok: false, error: entry.reason ?? 'extension en quarantaine', code: 'quarantined', quarantined: true, durationMs: 0 };
    if (entry.inFlight >= this.maxConcurrentPerExtension) return { ok: false, error: 'trop d’exécutions simultanées', code: 'concurrency', quarantined: false, durationMs: 0 };

    entry.inFlight += 1;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new SandboxTimeoutError(this.timeoutMs));
        }, this.timeoutMs);
      });
      const outcome = await Promise.race([Promise.resolve().then(() => task(controller.signal)), timeoutPromise]);
      entry.failures = 0;
      entry.totalRuns += 1;
      entry.lastRunAt = this.clock();
      return { ok: true, value: outcome, durationMs: Math.max(0, this.clock() - startedAt) };
    } catch (err) {
      const timedOut = err instanceof SandboxTimeoutError;
      const message = err instanceof Error ? err.message : String(err);
      return this.fail(entry, timedOut ? 'timeout' : 'exception', message, startedAt);
    } finally {
      if (timer) clearTimeout(timer);
      entry.inFlight = Math.max(0, entry.inFlight - 1);
    }
  }

  quarantine(extensionId: string, reason: string = 'quarantaine manuelle'): ExtensionSandboxEntry {
    const entry = this.entry(extensionId);
    entry.status = 'quarantined';
    entry.reason = reason;
    return this.copy(entry);
  }

  /** Désactivation d'urgence immédiate : prioritaire sur tout autre état, réversible par reset(). */
  disable(extensionId: string, reason: string = 'désactivation d’urgence'): ExtensionSandboxEntry {
    const entry = this.entry(extensionId);
    entry.status = 'disabled';
    entry.reason = reason;
    return this.copy(entry);
  }

  reset(extensionId: string): ExtensionSandboxEntry {
    const entry = this.entry(extensionId);
    entry.status = 'active';
    entry.failures = 0;
    entry.lastError = undefined;
    entry.reason = undefined;
    return this.copy(entry);
  }

  status(extensionId: string): ExtensionSandboxEntry {
    return this.copy(this.entry(extensionId));
  }

  isAvailable(extensionId: string): boolean {
    const e = this.entries.get(extensionId);
    return !e || e.status === 'active';
  }

  snapshot(): ExtensionSandboxEntry[] {
    return [...this.entries.values()].map((e) => this.copy(e));
  }

  private copy(e: ExtensionSandboxEntry): ExtensionSandboxEntry {
    return { ...e };
  }
}
