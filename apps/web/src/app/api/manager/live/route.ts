import { jsonResponse } from '../../../../lib/http';
import { MANAGER_HTTP_RATE_LIMIT, ManagerLiveSession, ManagerRateLimiter, type ManagerLiveSessionResult } from '../../../../lib/manager-live';

export const dynamic = 'force-dynamic';

const limiter = new ManagerRateLimiter();
const sessions = new Map<string, ManagerLiveSession>();

function clientKey(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  const first = forwarded ? forwarded.split(',')[0] : null;
  return 'manager-live:' + (first?.trim() || 'local');
}

function sessionFor(request: Request, role: 'bot' | 'dashboard'): ManagerLiveSession {
  const key = role + ':' + clientKey(request);
  const existing = sessions.get(key);
  if (existing) return existing;
  const session = new ManagerLiveSession(role, {
    limiter,
    rateKey: key,
    rule: MANAGER_HTTP_RATE_LIMIT,
  });
  sessions.set(key, session);
  return session;
}

function toResponse(result: ManagerLiveSessionResult): Response {
  if ('message' in result) {
    return jsonResponse({ ok: true, message: result.message }, 200);
  }
  const headers: Record<string, string> = {};
  if (result.retryAfterMs !== undefined) headers['retry-after'] = String(Math.max(1, Math.ceil(result.retryAfterMs / 1000)));
  return jsonResponse({ ok: false, error: result.error, retryAfterMs: result.retryAfterMs }, result.status, headers);
}

export async function GET(): Promise<Response> {
  return jsonResponse({
    ok: true,
    protocol: 1,
    events: ['hello', 'heartbeat', 'heartbeat_ack', 'tick', 'disconnect'],
  });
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
  const event = String(body.event ?? '');
  const role: 'bot' | 'dashboard' = body.role === 'bot' ? 'bot' : 'dashboard';
  const session = sessionFor(request, role);
  const now = Date.now();

  if (event === 'hello') {
    return toResponse(session.open(typeof body.lastSeq === 'number' ? body.lastSeq : 0, now));
  }
  if (event === 'heartbeat' || event === 'heartbeat_ack') {
    const message = body.message && typeof body.message === 'object' ? body.message : body;
    return toResponse(session.handle(message, now));
  }
  if (event === 'tick') {
    return toResponse(session.tick(now));
  }
  if (event === 'disconnect') {
    return toResponse(session.disconnect({
      tokenRevoked: body.tokenRevoked === true,
      closeCode: typeof body.closeCode === 'number' ? body.closeCode : undefined,
      now,
    }));
  }
  if (event === 'status') {
    return jsonResponse({ ok: true, status: session.snapshot(now) }, 200);
  }
  return jsonResponse({ ok: false, error: 'événement inconnu' }, 400);
}
