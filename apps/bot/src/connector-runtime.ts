import {
  CONNECTOR_REVIEW_STATUSES,
  ConnectorPublicationRegistry,
  EXTERNAL_CONNECTORS_ENABLED_BY_DEFAULT as SDK_CONNECTORS_ENABLED_BY_DEFAULT,
  ExtensionProviderGuard,
  ExternalHttpConnector,
  maskProviderSecrets,
  type ConnectorFetch,
  type ConnectorReviewStatus,
  type ExtensionIsolationContract,
  type ExtensionProviderHealth,
  type ExternalConnectorResult,
} from '@nomite/sdk';

/**
 * V2-53 — branchement runtime du SDK connecteurs externes.
 * Désactivé par défaut en production : sans flag explicite, un connecteur démarre
 * en brouillon et aucune activation automatique n'est possible.
 */
export interface ConnectorRuntimeConfig {
  enabledByDefault?: boolean;
  guard?: Partial<ExtensionIsolationContract>;
  maxResponseBytes?: number;
  signatureToleranceMs?: number;
  fetchImpl?: ConnectorFetch;
  now?: () => number;
}

export interface ConnectorRegistrationOptions {
  extensionId: string;
  endpoint: string;
  secret: string;
  status?: ConnectorReviewStatus;
  reason?: string;
}

export interface ConnectorRegistration {
  extensionId: string;
  status: ConnectorReviewStatus;
  requestedStatus?: ConnectorReviewStatus;
  downgraded: boolean;
}

export interface ConnectorHealthView {
  status: ExtensionProviderHealth['status'];
  failures: number;
  totalCalls: number;
  totalFailures: number;
  inFlight: number;
  circuitOpen: boolean;
  circuitOpenUntil?: number;
  lastStatus?: string;
  lastError?: string;
}

export interface ConnectorRuntimeEntryView {
  extensionId: string;
  status: ConnectorReviewStatus | 'unknown';
  approved: boolean;
  health: ConnectorHealthView;
}

export interface ConnectorRuntimeSnapshot {
  enabledByDefault: boolean;
  sdkDefault: boolean;
  total: number;
  approved: number;
  blocked: number;
  draft: number;
  pendingReview: number;
  invalid: number;
  connectors: ConnectorRuntimeEntryView[];
}

/** Lecture d'un drapeau booléen d'environnement, avec repli explicite. */
export function parseBooleanFlag(value: string | undefined, fallback = false): boolean {
  const raw = String(value ?? '').trim().toLowerCase();
  if (['1', 'true', 'oui', 'yes', 'on'].includes(raw)) return true;
  if (['0', 'false', 'non', 'no', 'off'].includes(raw)) return false;
  return fallback;
}

/** Config runtime : le flag explicite prime, sinon le défaut SDK (false en prod). */
export function resolveConnectorRuntimeConfig(raw: { EXTERNAL_CONNECTORS_ENABLED_BY_DEFAULT?: string | undefined }): { enabledByDefault: boolean } {
  return { enabledByDefault: parseBooleanFlag(raw.EXTERNAL_CONNECTORS_ENABLED_BY_DEFAULT, SDK_CONNECTORS_ENABLED_BY_DEFAULT) };
}

export class ConnectorRuntime {
  readonly enabledByDefault: boolean;
  private readonly registry: ConnectorPublicationRegistry;
  private readonly guard: ExtensionProviderGuard;
  private readonly connectors = new Map<string, ExternalHttpConnector>();
  private readonly now: () => number;
  private readonly maxResponseBytes?: number;
  private readonly signatureToleranceMs?: number;
  private readonly fetchImpl?: ConnectorFetch;

  constructor(config: ConnectorRuntimeConfig = {}) {
    this.enabledByDefault = config.enabledByDefault === true;
    this.now = config.now ?? (() => Date.now());
    this.registry = new ConnectorPublicationRegistry(this.now);
    this.guard = new ExtensionProviderGuard(config.guard ?? {}, this.now);
    if (config.maxResponseBytes !== undefined) this.maxResponseBytes = config.maxResponseBytes;
    if (config.signatureToleranceMs !== undefined) this.signatureToleranceMs = config.signatureToleranceMs;
    if (config.fetchImpl) this.fetchImpl = config.fetchImpl;
  }

  /**
   * Enregistre un connecteur. Si le flag de production est désactivé, toute demande
   * d'activation automatique est ramenée à un statut non exécutable.
   */
  registerConnector(options: ConnectorRegistrationOptions): ConnectorRegistration {
    const id = options.extensionId.trim();
    const requested = options.status;
    if (requested !== undefined && !CONNECTOR_REVIEW_STATUSES.includes(requested)) {
      throw new Error('statut de revue invalide');
    }
    let effective: ConnectorReviewStatus = requested ?? (this.enabledByDefault ? 'approved' : 'draft');
    let downgraded = false;
    if (!this.enabledByDefault && effective === 'approved') {
      effective = requested ? 'pending_review' : 'draft';
      downgraded = requested === 'approved';
    }
    const reason = downgraded
      ? 'activation par défaut désactivée (EXTERNAL_CONNECTORS_ENABLED_BY_DEFAULT=false)'
      : options.reason;
    let connector: ExternalHttpConnector;
    try {
      connector = new ExternalHttpConnector({
        extensionId: id,
        endpoint: options.endpoint,
        secret: options.secret,
        status: effective,
        registry: this.registry,
        guard: this.guard,
        now: this.now,
        ...(this.maxResponseBytes !== undefined ? { maxResponseBytes: this.maxResponseBytes } : {}),
        ...(this.signatureToleranceMs !== undefined ? { signatureToleranceMs: this.signatureToleranceMs } : {}),
        ...(this.fetchImpl ? { fetchImpl: this.fetchImpl } : {}),
      });
    } catch (err) {
      throw new Error(maskProviderSecrets(err));
    }
    connector.setStatus(effective, reason);
    this.connectors.set(id, connector);
    return { extensionId: id, status: effective, ...(requested ? { requestedStatus: requested } : {}), downgraded };
  }

  /** Mise à jour explicite de revue (humaine) : seule source d'approbation possible. */
  setStatus(extensionId: string, status: ConnectorReviewStatus, reason?: string): ConnectorReviewStatus {
    const connector = this.connectors.get(extensionId.trim());
    if (!connector) throw new Error('connecteur inconnu');
    if (!CONNECTOR_REVIEW_STATUSES.includes(status)) throw new Error('statut de revue invalide');
    return connector.setStatus(status, reason).status;
  }

  /** Exécution sûre : ne lève jamais, bloque tout connecteur non approuvé. */
  async execute(extensionId: string, payload: unknown): Promise<ExternalConnectorResult> {
    const connector = this.connectors.get(extensionId.trim());
    if (!connector) {
      return { ok: false, status: 'blocked', error: 'connecteur inconnu ou non enregistré', durationMs: 0 };
    }
    try {
      return await connector.execute(payload);
    } catch (err) {
      return { ok: false, status: 'provider_error', error: maskProviderSecrets(err), durationMs: 0 };
    }
  }

  /** Vue santé sans secret, exposée dans /health. */
  snapshot(): ConnectorRuntimeSnapshot {
    const nowMs = this.now();
    const connectors: ConnectorRuntimeEntryView[] = [];
    let approved = 0, blocked = 0, draft = 0, pendingReview = 0, invalid = 0;
    for (const [extensionId, connector] of this.connectors.entries()) {
      const status = connector.publicationStatus();
      const h = connector.health();
      if (status === 'approved') approved += 1; else blocked += 1;
      if (status === 'draft') draft += 1;
      if (status === 'pending_review') pendingReview += 1;
      if (status === 'invalid') invalid += 1;
      connectors.push({
        extensionId,
        status,
        approved: status === 'approved',
        health: {
          status: h.status,
          failures: h.failures,
          totalCalls: h.totalCalls,
          totalFailures: h.totalFailures,
          inFlight: h.inFlight,
          circuitOpen: h.circuitOpenUntil !== undefined && h.circuitOpenUntil > nowMs,
          ...(h.circuitOpenUntil !== undefined ? { circuitOpenUntil: h.circuitOpenUntil } : {}),
          ...(h.lastStatus ? { lastStatus: h.lastStatus } : {}),
          ...(h.lastError ? { lastError: maskProviderSecrets(h.lastError) } : {}),
        },
      });
    }
    return {
      enabledByDefault: this.enabledByDefault,
      sdkDefault: SDK_CONNECTORS_ENABLED_BY_DEFAULT,
      total: connectors.length,
      approved,
      blocked,
      draft,
      pendingReview,
      invalid,
      connectors,
    };
  }
}

export function createConnectorRuntime(config: ConnectorRuntimeConfig = {}): ConnectorRuntime {
  return new ConnectorRuntime(config);
}
