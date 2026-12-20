import { jsonResponse } from '../../../../lib/http';
import {
  createManagerAdminStore,
  listManagerAudit,
  performManagerAdminAction,
  type ManagerAction,
} from '../../../../lib/manager-admin';
import { readManagerAdminConfig } from '../../../../lib/env';
import { maskSecrets } from '../../../../lib/dashboard-format';

export const dynamic = 'force-dynamic';

const adminConfig = readManagerAdminConfig(process.env);
const store = adminConfig.ok ? createManagerAdminStore({ keys: adminConfig.keys }) : null;

function notConfigured(): Response {
  return jsonResponse({ ok: false, error: 'panel_non_configure', details: adminConfig.errors }, 503);
}

function bearer(request: Request): string {
  const header = request.headers.get('authorization') ?? '';
  if (header.toLowerCase().startsWith('bearer ')) return header.slice(7).trim();
  return '';
}

export async function GET(request: Request): Promise<Response> {
  if (!store) return notConfigured();
  const url = new URL(request.url);
  const limit = Number(url.searchParams.get('limit') ?? '50');
  const result = listManagerAudit(store, bearer(request), limit);
  if ('entries' in result) {
    return jsonResponse({
      ok: true,
      entries: result.entries.map((entry) => maskSecrets(entry)),
      events: result.events.map((event) => maskSecrets(event)),
    }, 200);
  }
  return jsonResponse({ ok: false, error: result.error, reason: result.reason }, result.status);
}

export async function POST(request: Request): Promise<Response> {
  if (!store) return notConfigured();
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'JSON invalide' }, 400);
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return jsonResponse({ ok: false, error: 'corps JSON invalide' }, 400);
  }
  const body = payload as Record<string, unknown>;
  const action = typeof body.action === 'string' ? body.action as ManagerAction : '' as ManagerAction;
  const metadata = body.metadata && typeof body.metadata === 'object' && !Array.isArray(body.metadata)
    ? body.metadata as Record<string, unknown>
    : {};
  const result = performManagerAdminAction(store, {
    rawKey: bearer(request),
    correlationId: typeof body.correlationId === 'string' ? body.correlationId : undefined,
    actorId: typeof body.actorId === 'string' ? body.actorId : undefined,
    action,
    target: typeof body.target === 'string' ? body.target : null,
    guildId: typeof body.guildId === 'string' ? body.guildId : null,
    metadata,
  });
  if ('entry' in result) {
    return jsonResponse(maskSecrets({ ok: true, entry: result.entry, line: result.line, result: result.result, event: result.event }) as Record<string, unknown>, 200);
  }
  return jsonResponse({ ok: false, error: result.error, reason: result.reason, missing: result.missing }, result.status);
}
