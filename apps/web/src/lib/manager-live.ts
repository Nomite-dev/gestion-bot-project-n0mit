import {
  applyRateLimit,
  isHeartbeatDue,
  managerWsHeartbeat,
  managerWsHeartbeatAck,
  managerWsHello,
  planManagerWsReconnect,
  MANAGER_WS_PROTOCOL,
  type ManagerWsHeartbeat,
  type ManagerWsHeartbeatAck,
  type ManagerWsHello,
  type ManagerWsReconnectPlan,
  type RateLimitBucket,
  type RateLimitResult,
  type RateLimitRule,
} from '@nomite/core';

export const MANAGER_LIVE_PROTOCOL = MANAGER_WS_PROTOCOL;
export const MANAGER_HTTP_RATE_LIMIT: RateLimitRule = { limit: 120, windowMs: 60_000 };
export const MANAGER_LIVE_RATE_LIMIT: RateLimitRule = { limit: 30, windowMs: 10_000 };

/** Limiteur en mémoire par clé (IP ou session) construit sur applyRateLimit. */
export class ManagerRateLimiter {
  private readonly buckets = new Map<string, RateLimitBucket>();

  check(key: string, rule: RateLimitRule = MANAGER_HTTP_RATE_LIMIT, now: number = Date.now()): RateLimitResult {
    const result = applyRateLimit(this.buckets.get(key), rule, now);
    this.buckets.set(key, result.bucket);
    return result;
  }

  reset(): void {
    this.buckets.clear();
  }

  size(): number {
    return this.buckets.size;
  }
}

export type ManagerLiveMessage = ManagerWsHello | ManagerWsHeartbeat | ManagerWsHeartbeatAck;
export type ManagerLiveSessionResult =
  | { ok: true; message: ManagerLiveMessage | ManagerWsReconnectPlan | null }
  | { ok: false; status: number; error: string; retryAfterMs?: number };

export interface ManagerLiveOptions {
  limiter?: ManagerRateLimiter;
  rateKey?: string;
  rule?: RateLimitRule;
  intervalMs?: number;
  graceMs?: number;
  maxAttempts?: number;
  random?: () => number;
  now?: () => number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Machine d'état transport-agnostique du WebSocket manager : hello, heartbeat, ack, reconnexion. */
export class ManagerLiveSession {
  readonly role: 'bot' | 'dashboard';
  private readonly limiter?: ManagerRateLimiter;
  private readonly rateKey: string;
  private readonly rule: RateLimitRule;
  private readonly intervalMs: number;
  private readonly graceMs: number;
  private readonly maxAttempts: number;
  private readonly random?: () => number;
  private readonly clock: () => number;
  private connected = false;
  private lastSeq = 0;
  private lastHeartbeatAt: string | null = null;
  private attempts = 0;
  private heartbeatSeq = 0;

  constructor(role: 'bot' | 'dashboard', options: ManagerLiveOptions = {}) {
    this.role = role;
    this.limiter = options.limiter;
    this.rateKey = options.rateKey ?? 'manager-live:' + role;
    this.rule = options.rule ?? MANAGER_LIVE_RATE_LIMIT;
    this.intervalMs = options.intervalMs ?? 30_000;
    this.graceMs = options.graceMs ?? 10_000;
    this.maxAttempts = options.maxAttempts ?? 10;
    this.random = options.random;
    this.clock = options.now ?? (() => Date.now());
  }

  private rateCheck(now: number): ManagerLiveSessionResult | null {
    if (!this.limiter) return null;
    const limited = this.limiter.check(this.rateKey, this.rule, now);
    if (limited.allowed) return null;
    return {
      ok: false,
      status: 429,
      error: 'trop de messages manager',
      retryAfterMs: limited.retryAfterMs,
    };
  }

  open(lastSeq: number = 0, now: number = this.clock()): ManagerLiveSessionResult {
    const blocked = this.rateCheck(now);
    if (blocked) return blocked;
    this.connected = true;
    this.lastSeq = Math.max(0, Math.floor(Number.isFinite(lastSeq) ? lastSeq : 0));
    this.attempts = 0;
    this.lastHeartbeatAt = new Date(now).toISOString();
    return { ok: true, message: managerWsHello(this.role, this.lastSeq, now) };
  }

  handle(raw: unknown, now: number = this.clock()): ManagerLiveSessionResult {
    if (!this.connected) return { ok: false, status: 409, error: 'session manager non ouverte' };
    const blocked = this.rateCheck(now);
    if (blocked) return blocked;

    let value: unknown = raw;
    if (typeof raw === 'string') {
      try {
        value = JSON.parse(raw);
      } catch {
        return { ok: false, status: 400, error: 'JSON manager invalide' };
      }
    }
    if (!isRecord(value)) return { ok: false, status: 400, error: 'message manager invalide' };
    if (value.protocol !== MANAGER_LIVE_PROTOCOL) {
      return { ok: false, status: 400, error: 'protocole manager invalide' };
    }
    const type = value.type;
    if (type === 'heartbeat') {
      const seq = Number(value.seq);
      if (!Number.isInteger(seq) || seq < 0) return { ok: false, status: 400, error: 'séquence heartbeat invalide' };
      const sentAt = typeof value.sentAt === 'string' ? value.sentAt : new Date(now).toISOString();
      const message: ManagerWsHeartbeat = { type: 'heartbeat', protocol: MANAGER_LIVE_PROTOCOL, seq, sentAt };
      this.lastHeartbeatAt = new Date(now).toISOString();
      this.lastSeq = Math.max(this.lastSeq, seq);
      return { ok: true, message: managerWsHeartbeatAck(message, now) };
    }
    if (type === 'heartbeat_ack') {
      const seq = Number(value.seq);
      if (!Number.isInteger(seq) || seq < 0) return { ok: false, status: 400, error: 'séquence ack invalide' };
      this.lastHeartbeatAt = new Date(now).toISOString();
      this.lastSeq = Math.max(this.lastSeq, seq);
      return { ok: true, message: null };
    }
    if (type === 'hello') {
      if (typeof value.lastSeq === 'number' && Number.isFinite(value.lastSeq)) {
        this.lastSeq = Math.max(this.lastSeq, Math.max(0, Math.floor(value.lastSeq)));
      }
      return { ok: true, message: managerWsHello(this.role, this.lastSeq, now) };
    }
    return { ok: false, status: 400, error: 'type de message manager inconnu' };
  }

  /** À appeler périodiquement : émet un heartbeat si la fenêtre est due, sinon null. */
  tick(now: number = this.clock()): ManagerLiveSessionResult {
    if (!this.connected) return { ok: false, status: 409, error: 'session manager non ouverte' };
    const blocked = this.rateCheck(now);
    if (blocked) return blocked;
    if (!isHeartbeatDue(this.lastHeartbeatAt, now, this.intervalMs, this.graceMs)) {
      return { ok: true, message: null };
    }
    this.heartbeatSeq += 1;
    return { ok: true, message: managerWsHeartbeat(this.heartbeatSeq, now) };
  }

  disconnect(options: { tokenRevoked?: boolean; closeCode?: number; now?: number } = {}): ManagerLiveSessionResult {
    this.connected = false;
    this.attempts += 1;
    const plan = planManagerWsReconnect({
      attempt: this.attempts,
      tokenRevoked: options.tokenRevoked,
      closeCode: options.closeCode,
      maxAttempts: this.maxAttempts,
      baseMs: 1000,
      maxMs: 60_000,
      jitterRatio: 0,
      random: this.random,
    });
    return { ok: true, message: plan };
  }

  snapshot(now: number = this.clock()): { connected: boolean; lastSeq: number; attempts: number; heartbeatDue: boolean } {
    return {
      connected: this.connected,
      lastSeq: this.lastSeq,
      attempts: this.attempts,
      heartbeatDue: isHeartbeatDue(this.lastHeartbeatAt, now, this.intervalMs, this.graceMs),
    };
  }
}
