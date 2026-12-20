import { fetchManagerHealth } from '../../../../lib/manager-client';
import { jsonResponse } from '../../../../lib/http';
import { MANAGER_HTTP_RATE_LIMIT, ManagerRateLimiter } from '../../../../lib/manager-live';
import { readManagerClientConfig } from '../../../../lib/env';

export const dynamic = 'force-dynamic';

const limiter = new ManagerRateLimiter();

function clientKey(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  const first = forwarded ? forwarded.split(',')[0] : null;
  return 'manager-health:' + (first?.trim() || 'local');
}

export async function GET(request: Request): Promise<Response> {
  const limited = limiter.check(clientKey(request), MANAGER_HTTP_RATE_LIMIT);
  if (!limited.allowed) {
    return jsonResponse(
      { ok: false, error: 'rate_limited', retryAfterMs: limited.retryAfterMs },
      429,
      { 'retry-after': String(Math.max(1, Math.ceil(limited.retryAfterMs / 1000))) },
    );
  }
  const cfg = readManagerClientConfig(process.env);
  if (!cfg.ok || !cfg.config) {
    return jsonResponse({ ok: false, error: 'panel_non_configure', details: cfg.errors }, 503);
  }
  const result = await fetchManagerHealth(cfg.config.baseUrl, cfg.config.apiKey);
  return new Response(JSON.stringify(result), {
    status: result.ok ? 200 : 502,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-ratelimit-limit': String(MANAGER_HTTP_RATE_LIMIT.limit),
      'x-ratelimit-remaining': String(limited.remaining),
    },
  });
}
