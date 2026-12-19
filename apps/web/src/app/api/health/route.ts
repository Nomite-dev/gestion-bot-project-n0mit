import { jsonResponse } from '../../../../lib/http';

export const dynamic = 'force-dynamic';

export function GET(): Response {
  return jsonResponse({ ok: true, service: 'nomite-web', version: '1.0.0', checkedAt: new Date().toISOString() });
}
