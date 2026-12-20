import { createHmac, timingSafeEqual } from 'node:crypto';
import { outboundWebhookEventSchema, type OutboundWebhookEventType, type OutboundWebhookEventV2 } from './contracts';
import { DEFAULT_QUARANTINE_POLICY, evaluateQuarantine, type QuarantinePolicy } from './quarantine';

export function signWebhookPayload(secret: string, timestamp: string, body: string): string {
  const mac = createHmac('sha256', secret).update(timestamp + '.' + body).digest('hex');
  return 'sha256=' + mac;
}

export interface WebhookSignatureCheck {
  secret: string;
  timestamp: string;
  body: string;
  signature: string;
  toleranceMs?: number;
  nowMs?: number;
}

export function verifyWebhookSignature(check: WebhookSignatureCheck): boolean {
  if (!check.secret || !check.signature.startsWith('sha256=')) return false;
  const ts = Number(check.timestamp);
  if (!Number.isFinite(ts)) return false;
  if (check.toleranceMs !== undefined) {
    const now = check.nowMs ?? Date.now();
    if (Math.abs(now - ts) > check.toleranceMs) return false;
  }
  const expected = signWebhookPayload(check.secret, check.timestamp, check.body);
  const a = Buffer.from(expected);
  const b = Buffer.from(check.signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface WebhookEndpoint {
  id: string;
  url: string;
  secret: string;
  events: readonly OutboundWebhookEventType[];
}

export interface WebhookFetchResponse {
  ok: boolean;
  status: number;
}

export type WebhookFetch = (
  url: string,
  init: { method: 'POST'; headers: Record<string, string>; body: string },
) => Promise<WebhookFetchResponse>;

export interface OutboundWebhookDispatcherOptions {
  fetchImpl?: WebhookFetch;
  policy?: Partial<QuarantinePolicy>;
  nowMs?: () => number;
  sleep?: (ms: number) => Promise<void>;
  retryDelayMs?: number;
}

export type WebhookDeliveryStatus = 'delivered' | 'duplicate' | 'quarantined' | 'failed' | 'invalid';

export interface WebhookDeliveryResult {
  endpointId: string;
  eventId: string;
  status: WebhookDeliveryStatus;
  attempts: number;
  statusCode?: number;
  reasons?: string[];
  error?: string;
}

/**
 * Émetteur de webhooks sortants signés (HMAC-SHA256), avec quarantaine, déduplication
 * par (point de terminaison, événement) et retry exponentiel borné.
 */
export class OutboundWebhookDispatcher {
  private readonly fetchImpl: WebhookFetch;
  private readonly policy: QuarantinePolicy;
  private readonly nowMs: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly retryDelayMs: number;
  private readonly seen = new Set<string>();
  private readonly history: WebhookDeliveryResult[] = [];

  constructor(options: OutboundWebhookDispatcherOptions = {}) {
    const fallback = (globalThis as { fetch?: unknown }).fetch;
    if (!options.fetchImpl && typeof fallback !== 'function') throw new Error('fetch indisponible : injecter fetchImpl');
    this.fetchImpl = options.fetchImpl ?? (fallback as WebhookFetch);
    this.policy = { ...DEFAULT_QUARANTINE_POLICY, ...(options.policy ?? {}) };
    this.nowMs = options.nowMs ?? (() => Date.now());
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.retryDelayMs = options.retryDelayMs ?? 250;
  }

  async deliver(endpoint: WebhookEndpoint, rawEvent: unknown): Promise<WebhookDeliveryResult> {
    const parsed = outboundWebhookEventSchema.safeParse(rawEvent);
    if (!parsed.success) {
      const result: WebhookDeliveryResult = { endpointId: endpoint.id, eventId: 'inconnu', status: 'invalid', attempts: 0, reasons: parsed.error.issues.map((i) => i.path.join('.') + ' : ' + i.message) };
      this.record(result);
      return result;
    }
    const event: OutboundWebhookEventV2 = parsed.data;
    const body = JSON.stringify(event);
    const timestamp = String(Math.floor(this.nowMs()));
    const signature = endpoint.secret ? signWebhookPayload(endpoint.secret, timestamp, body) : '';
    const policy = this.policy;
    const decision = evaluateQuarantine({ type: event.type, payloadBytes: Buffer.byteLength(body, 'utf8'), signatureValid: Boolean(signature), targetUrl: endpoint.url, retries: 0 }, policy);
    if (!decision.allowed) {
      const result: WebhookDeliveryResult = { endpointId: endpoint.id, eventId: event.id, status: 'quarantined', attempts: 0, reasons: decision.reasons };
      this.record(result);
      return result;
    }
    if (!endpoint.events.includes(event.type)) {
      const result: WebhookDeliveryResult = { endpointId: endpoint.id, eventId: event.id, status: 'quarantined', attempts: 0, reasons: ['événement non abonné par le point de terminaison'] };
      this.record(result);
      return result;
    }
    const dedupeKey = endpoint.id + ':' + event.id;
    if (this.seen.has(dedupeKey)) {
      const result: WebhookDeliveryResult = { endpointId: endpoint.id, eventId: event.id, status: 'duplicate', attempts: 0 };
      this.record(result);
      return result;
    }
    this.seen.add(dedupeKey);
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      'x-nomite-event': event.type,
      'x-nomite-event-id': event.id,
      'x-nomite-timestamp': timestamp,
      'x-nomite-signature': signature,
    };
    let attempts = 0;
    let lastStatus: number | undefined;
    let lastError: string | undefined;
    const maxAttempts = Math.max(1, Math.floor(policy.maxRetries) + 1);
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      attempts = attempt;
      try {
        const response = await this.fetchImpl(endpoint.url, { method: 'POST', headers: { ...headers }, body });
        lastStatus = response.status;
        if (response.ok) {
          const result: WebhookDeliveryResult = { endpointId: endpoint.id, eventId: event.id, status: 'delivered', attempts, statusCode: response.status };
          this.record(result);
          return result;
        }
        lastError = 'HTTP ' + response.status;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
      if (attempt < maxAttempts && this.retryDelayMs > 0) await this.sleep(this.retryDelayMs * 2 ** (attempt - 1));
    }
    const result: WebhookDeliveryResult = { endpointId: endpoint.id, eventId: event.id, status: 'failed', attempts, ...(lastStatus !== undefined ? { statusCode: lastStatus } : {}), ...(lastError ? { error: lastError } : {}) };
    this.record(result);
    return result;
  }

  hasBeenSeen(endpointId: string, eventId: string): boolean {
    return this.seen.has(endpointId + ':' + eventId);
  }

  deliveries(): WebhookDeliveryResult[] {
    return this.history.map((d) => ({ ...d }));
  }

  private record(result: WebhookDeliveryResult): void {
    this.history.push(result);
    if (this.history.length > 200) this.history.shift();
  }
}
