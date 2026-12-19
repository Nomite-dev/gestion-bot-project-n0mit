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
