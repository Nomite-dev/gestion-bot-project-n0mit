import { createHash, timingSafeEqual } from 'node:crypto';

/** Vérification de permissions à scope hiérarchique (`tickets.*`, `*`). */
export function permissionMatches(granted: string, required: string): boolean {
  const g = granted.trim().toLowerCase();
  const r = required.trim().toLowerCase();
  if (!g || !r) return false;
  if (g === '*' || g === r) return true;
  if (g.endsWith('.*')) return r.startsWith(g.slice(0, -1));
  if (g.endsWith('*')) return r.startsWith(g.slice(0, -1));
  return false;
}

export function hasPermission(granted: readonly string[], required: string): boolean {
  return granted.some((g) => permissionMatches(g, required));
}

export function missingPermissions(granted: readonly string[], required: readonly string[]): string[] {
  return required.filter((scope) => !hasPermission(granted, scope));
}

export class PermissionDeniedError extends Error {
  readonly missing: string[];
  constructor(missing: string[]) {
    super(`Permissions manquantes : ${missing.join(', ')}`);
    this.name = 'PermissionDeniedError';
    this.missing = missing;
  }
}

export function assertPermissions(granted: readonly string[], required: readonly string[]): void {
  const missing = missingPermissions(granted, required);
  if (missing.length) throw new PermissionDeniedError(missing);
}

/** Les clés brutes ne sont jamais stockées : seule leur empreinte SHA-256 est conservée. */
export function fingerprintAccessKey(rawKey: string): string {
  return createHash('sha256').update(rawKey.trim()).digest('hex');
}

export interface AccessKeyRecord {
  id: string;
  fingerprint: string;
  scopes: string[];
  createdAt: string;
  expiresAt?: string | null;
  revokedAt?: string | null;
  revokedReason?: string | null;
}

export type KeyVerification =
  | { ok: true; keyId: string }
  | { ok: false; reason: 'empreinte invalide' | 'clé révoquée' | 'clé expirée' | 'permission manquante'; missing?: string[] };

function safeFingerprintEquals(a: string, b: string): boolean {
  if (!/^[0-9a-f]{64}$/i.test(a) || !/^[0-9a-f]{64}$/i.test(b)) return false;
  const left = Buffer.from(a.toLowerCase(), 'hex');
  const right = Buffer.from(b.toLowerCase(), 'hex');
  return left.length === right.length && timingSafeEqual(left, right);
}

export function verifyAccessKey(
  record: AccessKeyRecord | null | undefined,
  rawKey: string,
  requiredScopes: readonly string[] = [],
  now: number = Date.now(),
): KeyVerification {
  if (!record || !rawKey || !safeFingerprintEquals(record.fingerprint, fingerprintAccessKey(rawKey))) {
    return { ok: false, reason: 'empreinte invalide' };
  }
  if (record.revokedAt) return { ok: false, reason: 'clé révoquée' };
  if (record.expiresAt && Date.parse(record.expiresAt) <= now) return { ok: false, reason: 'clé expirée' };
  const missing = missingPermissions(record.scopes, requiredScopes);
  if (missing.length) return { ok: false, reason: 'permission manquante', missing };
  return { ok: true, keyId: record.id };
}

export function revokeAccessKey(record: AccessKeyRecord, reason: string, at: Date = new Date()): AccessKeyRecord {
  return { ...record, revokedAt: at.toISOString(), revokedReason: reason.trim() || 'révocation manuelle' };
}

export type ManagerState = 'ok' | 'degraded' | 'reconnecting' | 'revoked';

export interface ManagerHealthInput {
  connected: boolean;
  guilds: number;
  pingMs: number;
  attempts?: number;
  tokenRevoked?: boolean;
  cutModules?: number;
  lastHeartbeatAt?: string | null;
}

/** Contrat de santé commun au bot et à l'app web. */
export function managerState(input: ManagerHealthInput): ManagerState {
  if (input.tokenRevoked) return 'revoked';
  if (!input.connected) return (input.attempts ?? 0) > 0 ? 'reconnecting' : 'degraded';
  if (input.pingMs < 0 || (input.cutModules ?? 0) > 0) return 'degraded';
  return 'ok';
}

export function managerHealthPayload(input: ManagerHealthInput, now: number = Date.now()) {
  const state = managerState(input);
  return {
    ok: input.connected && !input.tokenRevoked,
    state,
    guilds: input.guilds,
    pingMs: input.pingMs,
    attempts: input.attempts ?? 0,
    cutModules: input.cutModules ?? 0,
    lastHeartbeatAt: input.lastHeartbeatAt ?? null,
    reconnectRequired: state === 'reconnecting' || state === 'revoked',
    checkedAt: new Date(now).toISOString(),
  };
}

export function canAttemptReconnect(input: { attempts: number; maxAttempts?: number; tokenRevoked?: boolean }): boolean {
  if (input.tokenRevoked) return false;
  return input.attempts < (input.maxAttempts ?? 10);
}

export function nextReconnectDelayMs(
  attempt: number,
  options: { baseMs?: number; maxMs?: number; jitterRatio?: number; random?: () => number } = {},
): number {
  const base = options.baseMs ?? 1000;
  const max = options.maxMs ?? 60000;
  const jitterRatio = Math.max(0, Math.min(0.5, options.jitterRatio ?? 0.2));
  const random = options.random ?? Math.random;
  const exponential = Math.min(max, base * 2 ** Math.max(0, attempt - 1));
  return Math.round(exponential * (1 - jitterRatio + random() * jitterRatio * 2));
}

export interface RateLimitRule {
  limit: number;
  windowMs: number;
}

export interface RateLimitBucket {
  count: number;
  resetAt: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
  bucket: RateLimitBucket;
}

/** Limiteur à fenêtre fixe, pur et testable ; l’appelant conserve le bucket par clé. */
export function applyRateLimit(bucket: RateLimitBucket | null | undefined, rule: RateLimitRule, now: number = Date.now()): RateLimitResult {
  const limit = Math.max(1, Math.floor(rule.limit));
  const windowMs = Math.max(1, Math.floor(rule.windowMs));
  if (!bucket || bucket.resetAt <= now) {
    const next = { count: 1, resetAt: now + windowMs };
    return { allowed: true, remaining: Math.max(0, limit - 1), retryAfterMs: 0, bucket: next };
  }
  if (bucket.count >= limit) {
    return { allowed: false, remaining: 0, retryAfterMs: Math.max(0, bucket.resetAt - now), bucket };
  }
  const next = { count: bucket.count + 1, resetAt: bucket.resetAt };
  return { allowed: true, remaining: Math.max(0, limit - next.count), retryAfterMs: 0, bucket: next };
}

export const MANAGER_WS_PROTOCOL = 1;

export interface ManagerWsHello {
  type: 'hello';
  protocol: typeof MANAGER_WS_PROTOCOL;
  role: 'bot' | 'dashboard';
  lastSeq: number;
  sentAt: string;
}

export interface ManagerWsHeartbeat {
  type: 'heartbeat';
  protocol: typeof MANAGER_WS_PROTOCOL;
  seq: number;
  sentAt: string;
}

export interface ManagerWsHeartbeatAck {
  type: 'heartbeat_ack';
  protocol: typeof MANAGER_WS_PROTOCOL;
  seq: number;
  receivedAt: string;
}

export interface ManagerWsReconnectPlan {
  canRetry: boolean;
  attempt: number;
  delayMs: number;
  reason: string;
}

export function isHeartbeatDue(lastHeartbeatAt: string | null | undefined, now: number = Date.now(), intervalMs: number = 30_000, graceMs: number = 10_000): boolean {
  if (!lastHeartbeatAt) return true;
  const last = Date.parse(lastHeartbeatAt);
  if (!Number.isFinite(last)) return true;
  return now - last >= Math.max(1, intervalMs) + Math.max(0, graceMs);
}

export function managerWsHello(role: 'bot' | 'dashboard', lastSeq: number = 0, now: number = Date.now()): ManagerWsHello {
  return { type: 'hello', protocol: MANAGER_WS_PROTOCOL, role, lastSeq: Math.max(0, Math.floor(lastSeq)), sentAt: new Date(now).toISOString() };
}

export function managerWsHeartbeat(seq: number, now: number = Date.now()): ManagerWsHeartbeat {
  return { type: 'heartbeat', protocol: MANAGER_WS_PROTOCOL, seq: Math.max(0, Math.floor(seq)), sentAt: new Date(now).toISOString() };
}

export function managerWsHeartbeatAck(message: ManagerWsHeartbeat, now: number = Date.now()): ManagerWsHeartbeatAck {
  return { type: 'heartbeat_ack', protocol: message.protocol, seq: message.seq, receivedAt: new Date(now).toISOString() };
}

export function planManagerWsReconnect(input: { attempt: number; tokenRevoked?: boolean; closeCode?: number; maxAttempts?: number; baseMs?: number; maxMs?: number; jitterRatio?: number; random?: () => number }): ManagerWsReconnectPlan {
  if (input.tokenRevoked) return { canRetry: false, attempt: input.attempt, delayMs: 0, reason: 'jeton révoqué' };
  if (input.closeCode === 4401 || input.closeCode === 4403) return { canRetry: false, attempt: input.attempt, delayMs: 0, reason: 'fermeture d’authentification' };
  const attempt = Math.max(1, Math.floor(input.attempt));
  if (!canAttemptReconnect({ attempts: attempt, maxAttempts: input.maxAttempts, tokenRevoked: false })) return { canRetry: false, attempt, delayMs: 0, reason: 'tentatives épuisées' };
  return { canRetry: true, attempt, delayMs: nextReconnectDelayMs(attempt, { baseMs: input.baseMs, maxMs: input.maxMs, jitterRatio: input.jitterRatio, random: input.random }), reason: 'reconnexion programmée' };
}
