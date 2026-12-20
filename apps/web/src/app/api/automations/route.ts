import { fetchManagerAutomations } from '../../../../lib/automation-client';
import { jsonResponse } from '../../../../lib/http';
import { MANAGER_HTTP_RATE_LIMIT, ManagerRateLimiter } from '../../../../lib/manager-live';
import { readManagerClientConfig } from '../../../../lib/env';

export const dynamic = 'force-dynamic';

const limiter = new ManagerRateLimiter();

function clientKey(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  const first = forwarded ? forwarded.split(',')[0] : null;
  return 'automations:' + (first?.trim() || 'local');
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
  const result = await fetchManagerAutomations(cfg.config.baseUrl, cfg.config.apiKey);
  if (result.ok) return jsonResponse({ ok: true, statusCode: result.statusCode, automations: result.automations }, 200);
  return jsonResponse({ ok: false, error: result.error, statusCode: result.statusCode }, 502);
}
