import { managerHeaders, managerUrl } from './manager-client';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export interface ManagerAutomationsResult {
  ok: boolean;
  statusCode: number;
  automations: unknown;
  error?: string;
}

function upstreamError(status: number, body: unknown): string {
  const message = isRecord(body) && typeof body.error === 'string' && body.error.trim() ? body.error.trim() : '';
  return message ? 'HTTP ' + status + ' — ' + message : 'HTTP ' + status;
}

/** Récupère le snapshot lecture seule du centre admin des automatisations via le bot. */
export async function fetchManagerAutomations(
  baseUrl: string,
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 5000,
): Promise<ManagerAutomationsResult> {
  try {
    const headers = { ...managerHeaders(apiKey), 'x-admin-token': apiKey.trim() };
    const response = await fetchImpl(managerUrl(baseUrl, '/api/automations'), {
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
    if (response.ok && isRecord(body)) return { ok: true, statusCode: response.status, automations: body };
    if (response.ok) return { ok: false, statusCode: response.status, automations: null, error: 'réponse automatisations invalide' };
    return { ok: false, statusCode: response.status, automations: null, error: upstreamError(response.status, body) };
  } catch (err) {
    return {
      ok: false,
      statusCode: 0,
      automations: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
