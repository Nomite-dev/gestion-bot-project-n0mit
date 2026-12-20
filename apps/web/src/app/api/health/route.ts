import { jsonResponse } from '../../../lib/http';
import { webConfigReport } from '../../../lib/env';

export const dynamic = 'force-dynamic';

export function GET(): Response {
  const config = webConfigReport(process.env);
  return jsonResponse({
    ok: true,
    service: 'nomite-web',
    version: '1.0.0',
    checkedAt: new Date().toISOString(),
    ready: config.ready,
    configIssues: config.errors,
  });
}
