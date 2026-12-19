import { jsonResponse } from '../../../../lib/http';
import {
  createManagerAdminStore,
  listManagerAudit,
  parseManagerAdminKeys,
  performManagerAdminAction,
  type ManagerAction,
} from '../../../../lib/manager-admin';

export const dynamic = 'force-dynamic';

const store = createManagerAdminStore({ keys: parseManagerAdminKeys(process.env.MANAGER_ADMIN_KEYS_JSON) });

function bearer(request: Request): string {
  const header = request.headers.get('authorization') ?? '';
  if (header.toLowerCase().startsWith('bearer ')) return header.slice(7).trim();
  return '';
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const limit = Number(url.searchParams.get('limit') ?? '50');
  const result = listManagerAudit(store, bearer(request), limit);
  if (!result.ok) return jsonResponse({ ok: false, error: result.error, reason: result.reason }, result.status);
  return jsonResponse({ ok: true, entries: result.entries }, 200);
}

export async function POST(request: Request): Promise<Response> {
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
    actorId: typeof body.actorId === 'string' ? body.actorId : undefined,
    action,
    target: typeof body.target === 'string' ? body.target : null,
    guildId: typeof body.guildId === 'string' ? body.guildId : null,
    metadata,
  });
  if (!result.ok) {
    return jsonResponse({ ok: false, error: result.error, reason: result.reason, missing: result.missing }, result.status);
  }
  return jsonResponse({ ok: true, entry: result.entry, line: result.line, result: result.result }, 200);
}
