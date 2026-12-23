import { fetchManagerHealth } from '../../../../lib/manager-client';
import { jsonResponse } from '../../../../lib/http';
import { MANAGER_HTTP_RATE_LIMIT, ManagerRateLimiter } from '../../../../lib/manager-live';
import { readManagerClientConfig } from '../../../../lib/env';
import { buildHealthCenter } from '../../../../lib/health-center';

export const dynamic = 'force-dynamic';

const limiter = new ManagerRateLimiter();

function clientKey(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  const first = forwarded ? forwarded.split(',')[0] : null;
  return 'manager-health-center:' + (first?.trim() || 'local');
}

/** Centre de sante et d'incidents, lecture seule : aucune ecriture, aucun secret renvoye. */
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
  const view = buildHealthCenter({ health: result });
  return jsonResponse(
    { ...view, ok: view.status !== 'critical', managerOk: result.ok },
    view.status === 'critical' ? 503 : 200,
    {
      'x-ratelimit-limit': String(MANAGER_HTTP_RATE_LIMIT.limit),
      'x-ratelimit-remaining': String(limited.remaining),
    },
  );
}
