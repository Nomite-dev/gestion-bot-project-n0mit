import { buildObservabilityReport, detailedHealthComponents } from '@nomite/core';
import { jsonResponse } from '../../../../lib/http';
import { webConfigReport } from '../../../../lib/env';

export const dynamic = 'force-dynamic';

export function GET(): Response {
  const config = webConfigReport(process.env);
  const components = detailedHealthComponents({
    bot: 'unknown',
    web: config.ready ? 'ok' : 'degraded',
    database: process.env.DATABASE_URL ? 'unknown' : 'down',
    migrations: { applied: false },
  });
  const report = buildObservabilityReport({
    components,
    errors: config.errors.map((message) => ({ component: 'web', message })),
    version: '1.0.0',
  });
  return jsonResponse({ ...report, ready: config.ready, configIssues: config.errors });
}
