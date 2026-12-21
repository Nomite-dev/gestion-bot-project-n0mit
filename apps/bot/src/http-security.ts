import { createHash, timingSafeEqual } from 'node:crypto';
import { applyRateLimit, type RateLimitBucket, type RateLimitResult, type RateLimitRule } from '@nomite/core';

export const PANEL_POST_RATE_LIMIT: RateLimitRule = { limit: 60, windowMs: 60_000 };
export const CSRF_HEADER = 'x-csrf-token';
export const CSRF_COOKIE = 'nt_csrf';

/** Limiteur par IP pour toutes les routes POST du panneau. */
export class PanelPostRateLimiter {
  private readonly buckets = new Map<string, RateLimitBucket>();

  constructor(private readonly rule: RateLimitRule = PANEL_POST_RATE_LIMIT) {}

  check(key: string, now: number = Date.now()): RateLimitResult {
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

export function buildCsrfCookie(value: string, maxAgeSec: number, secure: boolean): string {
  return CSRF_COOKIE + '=' + value + '; Path=/; SameSite=Strict; Max-Age=' + maxAgeSec + (secure ? '; Secure' : '');
}
