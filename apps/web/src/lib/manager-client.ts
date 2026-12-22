import { managerHealthPayload, type ManagerHealthInput } from '@nomite/core';

export function managerUrl(baseUrl: string, path: string): string {
  const clean = baseUrl.trim().replace(/\/+$/, '');
  const suffix = path.startsWith('/') ? path : `/${path}`;
  return `${clean}${suffix}`;
}

export function managerHeaders(apiKey?: string, traceId?: string): Record<string, string> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (apiKey?.trim()) headers.authorization = `Bearer ${apiKey.trim()}`;
  if (traceId?.trim()) headers['x-request-id'] = traceId.trim();
  return headers;
}

export interface ManagerHealthResponse {
  ok: boolean;
  state: string;
  statusCode: number;
  guilds?: number;
  pingMs?: number;
  reconnectRequired?: boolean;
  error?: string;
  /** Etat reel du bot : version applicative, revision de deploiement, demarrage. */
  version?: string | null;
  revision?: string | null;
  startedAt?: string | null;
  uptimeSec?: number | null;
  starting?: boolean;
  serviceStatus?: string | null;
  /** Etat reel des modules (id, version, cut, error) pour le panneau. */
  modules?: unknown[];
  /** Contrat de pilotage unifie V2-81 : sante modules, caches et configuration. */
  moduleHealth?: unknown;
  cacheHealth?: unknown;
  pilotage?: unknown;
  errors?: unknown[];
  cutModules?: number;
  lastHeartbeatAt?: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseManagerHealth(status: number, body: unknown): ManagerHealthResponse {
  if (status !== 200) return { ok: false, state: 'unreachable', statusCode: status, error: `manager HTTP ${status}` };
  if (!isRecord(body)) return { ok: false, state: 'invalid', statusCode: status, error: 'réponse health du manager invalide' };
  const hasConnected = typeof body.connected === 'boolean';
  const hasOk = typeof body.ok === 'boolean';
  if (!hasConnected && !hasOk) return { ok: false, state: 'invalid', statusCode: status, error: 'réponse health du manager invalide' };
  const input: ManagerHealthInput = {
    connected: hasConnected ? (body.connected as boolean) : (body.ok as boolean),
    guilds: typeof body.guilds === 'number' ? body.guilds : 0,
    pingMs: typeof body.pingMs === 'number' ? body.pingMs : 0,
  };
  if (typeof body.attempts === 'number') input.attempts = body.attempts;
  if (typeof body.tokenRevoked === 'boolean') input.tokenRevoked = body.tokenRevoked;
  if (typeof body.cutModules === 'number') input.cutModules = body.cutModules;
  if (typeof body.lastHeartbeatAt === 'string' || body.lastHeartbeatAt === null) input.lastHeartbeatAt = body.lastHeartbeatAt as string | null;
  const payload = managerHealthPayload(input);
  const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);
  const modules = Array.isArray(body.modules) ? body.modules : Array.isArray(body.moduleHealth) ? body.moduleHealth : undefined;
  const errors = Array.isArray(body.errors) ? body.errors : undefined;
  return {
    ...payload,
    state: text(body.status) === 'starting' ? 'reconnecting' : payload.state,
    statusCode: status,
    version: text(body.version),
    revision: text(body.revision) ?? text(body.commit) ?? text(body.gitSha),
    startedAt: text(body.startedAt) ?? text(body.deployedAt),
    uptimeSec: typeof body.uptimeSec === 'number' ? body.uptimeSec : null,
    starting: body.starting === true || text(body.status) === 'starting',
    serviceStatus: text(body.status),
    ...(modules ? { modules } : {}),
    ...(body.moduleHealth !== undefined ? { moduleHealth: body.moduleHealth } : {}),
    ...(body.cacheHealth !== undefined ? { cacheHealth: body.cacheHealth } : {}),
    ...(body.pilotage !== undefined ? { pilotage: body.pilotage } : {}),
    ...(errors ? { errors } : {}),
    ...(typeof body.cutModules === 'number' ? { cutModules: body.cutModules } : {}),
    lastHeartbeatAt: typeof body.lastHeartbeatAt === 'string' || body.lastHeartbeatAt === null ? body.lastHeartbeatAt as string | null : payload.lastHeartbeatAt,
  };
}

export async function fetchManagerHealth(
  baseUrl: string,
  apiKey?: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 5000,
): Promise<ManagerHealthResponse> {
  try {
    const response = await fetchImpl(managerUrl(baseUrl, '/health'), {
      method: 'GET',
      headers: managerHeaders(apiKey),
      signal: AbortSignal.timeout(timeoutMs),
    });
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    return parseManagerHealth(response.status, body);
  } catch (err) {
    return {
      ok: false,
      state: 'unreachable',
      statusCode: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
