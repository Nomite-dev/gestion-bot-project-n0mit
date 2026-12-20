import { managerHeaders, managerUrl } from './manager-client';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export interface ManagerStateResult {
  ok: boolean;
  statusCode: number;
  state: unknown;
  error?: string;
}

function upstreamError(status: number, body: unknown): string {
  const message = isRecord(body) && typeof body.error === 'string' && body.error.trim() ? body.error.trim() : '';
  return message ? 'HTTP ' + status + ' — ' + message : 'HTTP ' + status;
}

/** Lit l'état réel du bot (/api/state) côté serveur avec le jeton admin, jamais exposé au navigateur. */
export async function fetchManagerState(
  baseUrl: string,
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 5000,
): Promise<ManagerStateResult> {
  try {
    const headers = { ...managerHeaders(apiKey), 'x-admin-token': apiKey.trim() };
    const response = await fetchImpl(managerUrl(baseUrl, '/api/state'), {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    if (response.ok && isRecord(body)) return { ok: true, statusCode: response.status, state: body };
    if (response.ok) return { ok: false, statusCode: response.status, state: null, error: 'réponse état manager invalide' };
    return { ok: false, statusCode: response.status, state: null, error: upstreamError(response.status, body) };
  } catch (err) {
    return {
      ok: false,
      statusCode: 0,
      state: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
