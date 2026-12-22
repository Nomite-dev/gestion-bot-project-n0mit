import { createHash, timingSafeEqual } from 'node:crypto';
import { applyRateLimit, type RateLimitBucket, type RateLimitResult, type RateLimitRule } from '@nomite/core';

export const PANEL_POST_RATE_LIMIT: RateLimitRule = { limit: 60, windowMs: 60_000 };
export const CSRF_HEADER = 'x-csrf-token';
export const CSRF_COOKIE = 'nt_csrf';

/** Limiteur par IP pour toutes les routes POST du panneau, memoire bornee. */
export class PanelPostRateLimiter {
  private readonly buckets = new Map<string, RateLimitBucket>();
  private readonly maxEntries: number;

  constructor(private readonly rule: RateLimitRule = PANEL_POST_RATE_LIMIT, maxEntries: number = 5000) {
    this.maxEntries = Math.max(1, Math.floor(Number.isFinite(maxEntries) ? maxEntries : 5000));
  }

  get size(): number {
    return this.buckets.size;
  }

  private makeRoom(now: number, incomingKey: string): void {
    if (this.buckets.has(incomingKey) || this.buckets.size < this.maxEntries) return;
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(key);
    }
    while (this.buckets.size >= this.maxEntries) {
      const oldest = this.buckets.keys().next().value;
      if (oldest === undefined) break;
      this.buckets.delete(oldest);
    }
  }

  check(key: string, now: number = Date.now()): RateLimitResult {
    this.makeRoom(now, key);
    const result = applyRateLimit(this.buckets.get(key), this.rule, now);
    this.buckets.set(key, result.bucket);
    return result;
  }
}

export function csrfTokenValid(
  expected: string | null | undefined,
  provided: string | string[] | undefined,
): boolean {
  if (typeof expected !== 'string' || !expected || typeof provided !== 'string' || !provided) return false;
  const left = createHash('sha256').update(expected).digest();
  const right = createHash('sha256').update(provided).digest();
  return timingSafeEqual(left, right);
}

/** Cookie CSRF lisible par app.js (donc sans HttpOnly), SameSite Strict et valeur encodee. */
export function buildCsrfCookie(value: string, maxAgeSec: number, secure: boolean): string {
  const safeValue = encodeURIComponent(value);
  const safeMaxAge = Number.isFinite(maxAgeSec) ? Math.max(0, Math.floor(maxAgeSec)) : 0;
  return CSRF_COOKIE + '=' + safeValue + '; Path=/; SameSite=Strict; Max-Age=' + safeMaxAge + (secure ? '; Secure' : '');
}
