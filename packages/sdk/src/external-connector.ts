import { signWebhookPayload, verifyWebhookSignature } from './outbound-webhooks';
import {
  ExtensionProviderGuard,
  maskProviderSecrets,
  type ExtensionProviderHealth,
  type ExtensionProviderStatus,
} from './extension-provider';

/** Statuts de revue/publication : seule une extension approuvée peut s'exécuter. */
export const CONNECTOR_REVIEW_STATUSES = ['draft', 'pending_review', 'approved', 'invalid'] as const;
export type ConnectorReviewStatus = (typeof CONNECTOR_REVIEW_STATUSES)[number];

/** Phase 3 : aucun connecteur externe n'est activé par défaut en production. */
export const EXTERNAL_CONNECTORS_ENABLED_BY_DEFAULT = false;

export interface ConnectorPublicationEntry {
  extensionId: string;
  status: ConnectorReviewStatus;
  updatedAt: string;
  reason?: string;
}

export type ConnectorApprovalCheck =
  | { ok: true; status: 'approved' }
  | { ok: false; status: ConnectorReviewStatus | 'unknown'; error: string };

/** Registre de revue/publication partagé entre connecteurs externes. */
export class ConnectorPublicationRegistry {
  private readonly entries = new Map<string, ConnectorPublicationEntry>();
  private readonly now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.now = now;
  }

  private validate(extensionId: string): string {
    const id = extensionId.trim();
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error('identifiant de connecteur invalide');
    return id;
  }

  register(extensionId: string, status: ConnectorReviewStatus = 'draft', reason?: string): ConnectorPublicationEntry {
    const id = this.validate(extensionId);
    const entry: ConnectorPublicationEntry = {
      extensionId: id,
      status,
      updatedAt: new Date(this.now()).toISOString(),
      ...(reason ? { reason: maskProviderSecrets(reason) } : {}),
    };
    this.entries.set(id, entry);
    return { ...entry };
  }

  setStatus(extensionId: string, status: ConnectorReviewStatus, reason?: string): ConnectorPublicationEntry {
    if (!CONNECTOR_REVIEW_STATUSES.includes(status)) throw new Error('statut de revue invalide');
    const id = this.validate(extensionId);
    return this.register(id, status, reason);
  }

  get(extensionId: string): ConnectorPublicationEntry | undefined {
    const entry = this.entries.get(extensionId);
    return entry ? { ...entry } : undefined;
  }

  status(extensionId: string): ConnectorReviewStatus | 'unknown' {
    return this.entries.get(extensionId)?.status ?? 'unknown';
  }

  isApproved(extensionId: string): boolean {
    return this.entries.get(extensionId)?.status === 'approved';
  }

  assertApproved(extensionId: string): ConnectorApprovalCheck {
    const status = this.status(extensionId);
    if (status === 'approved') return { ok: true, status: 'approved' };
    return { ok: false, status, error: 'connecteur non approuvé (statut: ' + status + ')' };
  }
}

export interface ConnectorFetchResponse {
  ok: boolean;
  status: number;
  headers?: { get(name: string): string | null };
  text(): Promise<string>;
}

export type ConnectorFetch = (
  url: string,
  init: { method: 'POST'; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<ConnectorFetchResponse>;

export interface ExternalConnectorFailure {
  ok: false;
  status: 'blocked' | 'provider_error';
  error: string;
  durationMs: number;
  providerStatus?: Exclude<ExtensionProviderStatus, 'ok'>;
  retryAfterMs?: number;
}

export interface ExternalConnectorSuccess {
  ok: true;
  status: 'ok';
  statusCode: number;
  value: unknown;
  durationMs: number;
}

export type ExternalConnectorResult = ExternalConnectorSuccess | ExternalConnectorFailure;

export interface ExternalHttpConnectorOptions {
  extensionId: string;
  endpoint: string;
  secret: string;
  status?: ConnectorReviewStatus;
  registry?: ConnectorPublicationRegistry;
  timeoutMs?: number;
  failureThreshold?: number;
  cooldownMs?: number;
  maxResponseBytes?: number;
  signatureToleranceMs?: number;
  fetchImpl?: ConnectorFetch;
  guard?: ExtensionProviderGuard;
  now?: () => number;
}

/**
 * Contrat de connecteur HTTP externe (webhook/API VPS) : requête POST JSON signée
 * HMAC-SHA256, réponse signée vérifiée, timeout strict, taille bornée, secrets masqués
 * et disjoncteur partagé. Toute exécution d'un statut non approuvé est bloquée.
 */
export class ExternalHttpConnector {
  readonly extensionId: string;
  private readonly endpoint: string;
  private readonly secret: string;
  private readonly registry: ConnectorPublicationRegistry;
  private readonly fetchImpl: ConnectorFetch;
  private readonly guard: ExtensionProviderGuard;
  private readonly timeoutMs: number;
  private readonly maxResponseBytes: number;
  private readonly signatureToleranceMs: number;
  private readonly now: () => number;

  constructor(options: ExternalHttpConnectorOptions) {
    const id = options.extensionId.trim();
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error('identifiant de connecteur invalide');
    let parsed: URL;
    try {
      parsed = new URL(options.endpoint);
    } catch {
      throw new Error('point de terminaison invalide');
    }
    if (parsed.protocol !== 'https:') throw new Error('le connecteur externe exige HTTPS');
    if (!options.secret) throw new Error('secret HMAC obligatoire');
    const fallback = (globalThis as { fetch?: unknown }).fetch;
    if (!options.fetchImpl && typeof fallback !== 'function') throw new Error('fetch indisponible : injecter fetchImpl');
    this.extensionId = id;
    this.endpoint = parsed.toString();
    this.secret = options.secret;
    this.now = options.now ?? (() => Date.now());
    this.registry = options.registry ?? new ConnectorPublicationRegistry(this.now);
    if (!this.registry.get(id)) this.registry.register(id, options.status ?? 'draft');
    this.timeoutMs = options.timeoutMs ?? 5_000;
    this.maxResponseBytes = options.maxResponseBytes ?? 64 * 1024;
    this.signatureToleranceMs = options.signatureToleranceMs ?? 5 * 60_000;
    this.fetchImpl = options.fetchImpl ?? (fallback as ConnectorFetch);
    this.guard = options.guard ?? new ExtensionProviderGuard({
      timeoutMs: this.timeoutMs,
      ...(options.failureThreshold !== undefined ? { failureThreshold: options.failureThreshold } : {}),
      ...(options.cooldownMs !== undefined ? { cooldownMs: options.cooldownMs } : {}),
      maxConcurrent: 2,
    }, this.now);
  }

  setStatus(status: ConnectorReviewStatus, reason?: string): ConnectorPublicationEntry {
    return this.registry.setStatus(this.extensionId, status, reason);
  }

  publicationStatus(): ConnectorReviewStatus | 'unknown' {
    return this.registry.status(this.extensionId);
  }

  health(): ExtensionProviderHealth {
    return this.guard.health(this.extensionId);
  }

  async execute(payload: unknown): Promise<ExternalConnectorResult> {
    const approval = this.registry.assertApproved(this.extensionId);
    if (!approval.ok) {
      return { ok: false, status: 'blocked', error: approval.error, durationMs: 0 };
    }
    const body = JSON.stringify(payload ?? null);
    const timestamp = String(Math.floor(this.now()));
    const signature = signWebhookPayload(this.secret, timestamp, body);
    const guarded = await this.guard.invoke(this.extensionId, async (signal) => {
      const response = await this.fetchImpl(this.endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-nomite-extension': this.extensionId,
          'x-nomite-timestamp': timestamp,
          'x-nomite-signature': signature,
        },
        body,
        signal,
      });
      const declared = Number(response.headers?.get('content-length') ?? '');
      if (Number.isFinite(declared) && declared > this.maxResponseBytes) {
        throw new Error('réponse externe trop volumineuse');
      }
      const text = await response.text();
      if (Buffer.byteLength(text, 'utf8') > this.maxResponseBytes) {
        throw new Error('réponse externe trop volumineuse');
      }
      if (!response.ok) throw new Error('statut HTTP externe ' + response.status);
      const responseTimestamp = response.headers?.get('x-nomite-timestamp') ?? '';
      const responseSignature = response.headers?.get('x-nomite-signature') ?? '';
      const valid = verifyWebhookSignature({
        secret: this.secret,
        timestamp: responseTimestamp,
        signature: responseSignature,
        body: text,
        toleranceMs: this.signatureToleranceMs,
        nowMs: this.now(),
      });
      if (!valid) throw new Error('signature HMAC invalide');
      const contentType = response.headers?.get('content-type') ?? '';
      let value: unknown = text;
      if (contentType.includes('json')) {
        try { value = JSON.parse(text) as unknown; } catch { throw new Error('réponse JSON externe invalide'); }
      }
      return { statusCode: response.status, value };
    });
    if (guarded.ok) {
      return { ok: true, status: 'ok', statusCode: guarded.value.statusCode, value: guarded.value.value, durationMs: guarded.durationMs };
    }
    return {
      ok: false,
      status: 'provider_error',
      error: maskProviderSecrets(guarded.error),
      durationMs: guarded.durationMs,
      providerStatus: guarded.status,
      ...(guarded.retryAfterMs !== undefined ? { retryAfterMs: guarded.retryAfterMs } : {}),
    };
  }
}
