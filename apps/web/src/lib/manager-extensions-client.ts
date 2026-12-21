import { managerHeaders, managerUrl } from './manager-client';

export interface ManagerExtensionsFetchResult {
  ok: boolean;
  statusCode: number;
  data: unknown;
  error?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function upstreamError(status: number, body: unknown): string {
  const text = isRecord(body)
    ? (typeof body.error === 'string' && body.error.trim() ? body.error.trim() : typeof body.message === 'string' && body.message.trim() ? body.message.trim() : '')
    : '';
  return text ? 'HTTP ' + status + ' — ' + text : 'HTTP ' + status;
}

/** Appelle l'API extensions du bot côté serveur avec le jeton manager, jamais exposé au navigateur. */
export async function fetchManagerExtensions(input: {
  baseUrl: string;
  apiKey: string;
  botId: string;
  guildId: string;
  method?: 'GET' | 'POST';
  body?: Record<string, unknown>;
}, fetchImpl: typeof fetch = fetch, timeoutMs = 5000): Promise<ManagerExtensionsFetchResult> {
  const method = input.method ?? 'GET';
  const path = '/api/bots/' + encodeURIComponent(input.botId) + '/guilds/' + encodeURIComponent(input.guildId) + '/extensions';
  try {
    const headers: Record<string, string> = { ...managerHeaders(input.apiKey), 'x-admin-token': input.apiKey.trim() };
    if (method === 'POST') headers['content-type'] = 'application/json';
    const response = await fetchImpl(managerUrl(input.baseUrl, path), {
      method,
      headers,
      ...(method === 'POST' ? { body: JSON.stringify(input.body ?? {}) } : {}),
      signal: AbortSignal.timeout(timeoutMs),
    });
    let body: unknown = null;
    try { body = await response.json(); } catch { body = null; }
    if (response.ok && isRecord(body)) return { ok: true, statusCode: response.status, data: body };
    if (response.ok) return { ok: false, statusCode: response.status, data: null, error: 'réponse extensions invalide' };
    return { ok: false, statusCode: response.status, data: body, error: upstreamError(response.status, body) };
  } catch (err) {
    return { ok: false, statusCode: 0, data: null, error: err instanceof Error ? err.message : String(err) };
  }
}
