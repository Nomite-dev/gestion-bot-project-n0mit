import { jsonResponse } from '../../../../lib/http';
import { readManagerClientConfig } from '../../../../lib/env';
import { MANAGER_HTTP_RATE_LIMIT, ManagerRateLimiter } from '../../../../lib/manager-live';
import { fetchManagerState } from '../../../../lib/manager-state-client';
import { buildPilotageState } from '../../../../lib/pilotage';

export const dynamic = 'force-dynamic';

const limiter = new ManagerRateLimiter();

function clientKey(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  const first = forwarded ? forwarded.split(',')[0] : null;
  return 'manager-state:' + (first?.trim() || 'local');
}

/** Vue de pilotage assainie : licences masquées, aucun jeton ni secret ne sort du serveur. */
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
  const result = await fetchManagerState(cfg.config.baseUrl, cfg.config.apiKey);
  if (!result.ok) {
    return jsonResponse({ ok: false, error: result.error, statusCode: result.statusCode }, 502);
  }
  const state = buildPilotageState(result.state);
  return jsonResponse({ ok: state.available, statusCode: result.statusCode, state }, state.available ? 200 : 502, {
    'x-ratelimit-limit': String(MANAGER_HTTP_RATE_LIMIT.limit),
    'x-ratelimit-remaining': String(limited.remaining),
  });
}
