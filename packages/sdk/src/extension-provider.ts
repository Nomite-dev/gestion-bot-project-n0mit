/**
 * Contrat d'isolation pour les futurs fournisseurs d'extensions (Phase 2/3).
 * Aucune execution de fournisseur ne doit jamais faire tomber le bot :
 * timeout, disjoncteur, limitation de concurrence et masquage des secrets.
 */

export type ExtensionProviderStatus = 'ok' | 'timeout' | 'circuit_open' | 'disabled' | 'provider_error';

export interface ExtensionIsolationContract {
  /** Delai maximal d'une execution avant annulation. */
  timeoutMs: number;
  /** Nombre d'echecs consecutifs avant ouverture du disjoncteur. */
  failureThreshold: number;
  /** Duree d'ouverture du disjoncteur avant un nouvel essai. */
  cooldownMs: number;
  /** Appels simultanes maximaux par extension. */
  maxConcurrent: number;
}

export const DEFAULT_EXTENSION_ISOLATION_CONTRACT: Readonly<ExtensionIsolationContract> = Object.freeze({
  timeoutMs: 5_000,
  failureThreshold: 3,
  cooldownMs: 30_000,
  maxConcurrent: 2,
});

const SECRET_PATTERNS: RegExp[] = [
  /vhp_[A-Za-z0-9._-]+/g,
  /NT-[A-Za-z0-9]{4}(?:-[A-Za-z0-9]{4}){3}/g,
  /Bearer\s+[A-Za-z0-9._~+\/-]+=*/gi,
  /\b(?:sk|pk|rk)_[A-Za-z0-9_-]{8,}/g,
  /\b(?:token|secret|password|passwd|api[_-]?key)\b\s*[:=]\s*[^\s,;]+/gi,
];

/** Masque les secrets reconnaissables dans un message ou une erreur fournisseur. */
export function maskProviderSecrets(value: unknown): string {
  let text = value instanceof Error ? value.message : typeof value === 'string' ? value : String(value ?? '');
  for (const pattern of SECRET_PATTERNS) {
    pattern.lastIndex = 0;
    text = text.replace(pattern, (match) => {
      if (/^vhp_/i.test(match)) return 'vhp_••••••••';
      if (/^NT-/i.test(match)) return 'NT-••••-••••-••••-••••';
      if (/^Bearer\s/i.test(match)) return 'Bearer [masqué]';
      if (/^(?:sk|pk|rk)_/i.test(match)) return match.slice(0, 3) + '••••••••';
      return match.replace(/([:=]\s*).+$/, '$1[masqué]');
    });
  }
  text = text.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  return text.length > 300 ? text.slice(0, 300) + '…' : text;
}

export interface ExtensionProviderHealth {
  extensionId: string;
  status: 'ready' | 'cooldown' | 'disabled';
  failures: number;
  totalCalls: number;
  totalFailures: number;
  inFlight: number;
  circuitOpenUntil?: number;
  lastStatus?: ExtensionProviderStatus;
  lastError?: string;
  disabledReason?: string;
}

export type ExtensionProviderResult<T> =
  | { ok: true; status: 'ok'; value: T; durationMs: number }
  | { ok: false; status: Exclude<ExtensionProviderStatus, 'ok'>; error: string; durationMs: number; retryAfterMs?: number };

interface ProviderEntry {
  failures: number;
  totalCalls: number;
  totalFailures: number;
  inFlight: number;
  circuitOpenUntil?: number;
  lastStatus?: ExtensionProviderStatus;
  lastError?: string;
  disabledReason?: string;
}

export class ProviderContractViolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProviderContractViolationError';
  }
}

/**
 * Garde d'execution des fournisseurs d'extensions : chaque appel est borne par un
 * timeout, les erreurs sont assainies, et un disjoncteur coupe temporairement une
 * extension defaillante sans affecter les autres ni le processus hote.
 */
export class ExtensionProviderGuard {
  private readonly contract: ExtensionIsolationContract;
  private readonly clock: () => number;
  private readonly entries = new Map<string, ProviderEntry>();

  constructor(contract: Partial<ExtensionIsolationContract> = {}, clock: () => number = () => Date.now()) {
    const timeoutMs = Number(contract.timeoutMs ?? DEFAULT_EXTENSION_ISOLATION_CONTRACT.timeoutMs);
    const failureThreshold = Number(contract.failureThreshold ?? DEFAULT_EXTENSION_ISOLATION_CONTRACT.failureThreshold);
    const cooldownMs = Number(contract.cooldownMs ?? DEFAULT_EXTENSION_ISOLATION_CONTRACT.cooldownMs);
    const maxConcurrent = Number(contract.maxConcurrent ?? DEFAULT_EXTENSION_ISOLATION_CONTRACT.maxConcurrent);
    this.contract = {
      timeoutMs: Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_EXTENSION_ISOLATION_CONTRACT.timeoutMs,
      failureThreshold: Number.isFinite(failureThreshold) && failureThreshold > 0 ? Math.floor(failureThreshold) : DEFAULT_EXTENSION_ISOLATION_CONTRACT.failureThreshold,
      cooldownMs: Number.isFinite(cooldownMs) && cooldownMs > 0 ? cooldownMs : DEFAULT_EXTENSION_ISOLATION_CONTRACT.cooldownMs,
      maxConcurrent: Number.isFinite(maxConcurrent) && maxConcurrent > 0 ? Math.floor(maxConcurrent) : DEFAULT_EXTENSION_ISOLATION_CONTRACT.maxConcurrent,
    };
    this.clock = clock;
  }

  private entry(extensionId: string): ProviderEntry {
    let entry = this.entries.get(extensionId);
    if (!entry) {
      entry = { failures: 0, totalCalls: 0, totalFailures: 0, inFlight: 0 };
      this.entries.set(extensionId, entry);
    }
    return entry;
  }

  private failure(entry: ProviderEntry, status: Exclude<ExtensionProviderStatus, 'ok'>, error: string, startedAt: number): { ok: false; status: Exclude<ExtensionProviderStatus, 'ok'>; error: string; durationMs: number } {
    entry.lastStatus = status;
    entry.lastError = maskProviderSecrets(error);
    return { ok: false, status, error: entry.lastError, durationMs: Math.max(0, this.clock() - startedAt) };
  }

  async invoke<T>(extensionId: string, provider: (signal: AbortSignal) => T | Promise<T>): Promise<ExtensionProviderResult<T>> {
    const entry = this.entry(extensionId);
    const startedAt = this.clock();
    entry.totalCalls += 1;

    if (entry.disabledReason) return this.failure(entry, 'disabled', entry.disabledReason, startedAt);

    if (entry.circuitOpenUntil !== undefined) {
      if (this.clock() < entry.circuitOpenUntil) {
        const result = this.failure(entry, 'circuit_open', 'disjoncteur ouvert après échecs répétés', startedAt);
        return { ...result, retryAfterMs: Math.max(0, entry.circuitOpenUntil - this.clock()) };
      }
      // Fin du délai : un seul essai de rétablissement est tenté, le compteur repart de zéro.
      entry.circuitOpenUntil = undefined;
      entry.failures = 0;
    }

    if (entry.inFlight >= this.contract.maxConcurrent) {
      entry.totalFailures += 1;
      return this.failure(entry, 'provider_error', 'trop d’appels simultanés pour cette extension', startedAt);
    }

    if (typeof provider !== 'function') {
      entry.failures += 1;
      entry.totalFailures += 1;
      return this.failure(entry, 'provider_error', 'fournisseur invalide : fonction attendue', startedAt);
    }

    entry.inFlight += 1;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new ProviderContractViolationError('timeout du fournisseur (' + this.contract.timeoutMs + ' ms)'));
        }, this.contract.timeoutMs);
      });
      const value = await Promise.race([Promise.resolve().then(() => provider(controller.signal)), timeout]);
      entry.failures = 0;
      entry.circuitOpenUntil = undefined;
      entry.lastStatus = 'ok';
      entry.lastError = undefined;
      return { ok: true, status: 'ok', value, durationMs: Math.max(0, this.clock() - startedAt) };
    } catch (error) {
      entry.failures += 1;
      entry.totalFailures += 1;
      const timedOut = error instanceof ProviderContractViolationError && /timeout/i.test(error.message);
      const status: Exclude<ExtensionProviderStatus, 'ok'> = timedOut ? 'timeout' : 'provider_error';
      if (entry.failures >= this.contract.failureThreshold) entry.circuitOpenUntil = this.clock() + this.contract.cooldownMs;
      const result = this.failure(entry, status, error instanceof Error ? error.message : String(error), startedAt);
      return entry.circuitOpenUntil !== undefined ? { ...result, retryAfterMs: Math.max(0, entry.circuitOpenUntil - this.clock()) } : result;
    } finally {
      if (timer) clearTimeout(timer);
      entry.inFlight = Math.max(0, entry.inFlight - 1);
    }
  }

  /** Coupe immediatement une extension ; aucune autre n'est affectee. */
  disable(extensionId: string, reason: string = 'désactivation manuelle'): ExtensionProviderHealth {
    const entry = this.entry(extensionId);
    entry.disabledReason = maskProviderSecrets(reason);
    entry.lastStatus = 'disabled';
    return this.health(extensionId);
  }

  /** Reactive une extension et remet le disjoncteur a zero. */
  enable(extensionId: string): ExtensionProviderHealth {
    const entry = this.entry(extensionId);
    delete entry.disabledReason;
    delete entry.circuitOpenUntil;
    delete entry.lastError;
    entry.failures = 0;
    entry.lastStatus = undefined;
    return this.health(extensionId);
  }

  reset(extensionId: string): ExtensionProviderHealth {
    return this.enable(extensionId);
  }

  health(extensionId: string): ExtensionProviderHealth {
    const entry = this.entry(extensionId);
    const open = entry.circuitOpenUntil !== undefined && this.clock() < entry.circuitOpenUntil;
    return {
      extensionId,
      status: entry.disabledReason ? 'disabled' : open ? 'cooldown' : 'ready',
      failures: entry.failures,
      totalCalls: entry.totalCalls,
      totalFailures: entry.totalFailures,
      inFlight: entry.inFlight,
      ...(open ? { circuitOpenUntil: entry.circuitOpenUntil } : {}),
      ...(entry.lastStatus ? { lastStatus: entry.lastStatus } : {}),
      ...(entry.lastError ? { lastError: entry.lastError } : {}),
      ...(entry.disabledReason ? { disabledReason: entry.disabledReason } : {}),
    };
  }

  snapshot(): ExtensionProviderHealth[] {
    return [...this.entries.keys()].map((id) => this.health(id));
  }
}
