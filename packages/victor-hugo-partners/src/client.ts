import { readPartnerMemberCount, sanitizePartnerEvent, sanitizePartnerLink, sanitizePartnerProfile } from './sanitize';
import type {
  PartnerEvent,
  PartnerEventsResponse,
  PartnerLink,
  PartnerLinksResponse,
  PartnerLookupResponse,
  PartnerRequestResponse,
  PartnerServerInput,
  PartnerServerResponse,
} from './types';

export type FetchLikeResponse = {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
};

export type FetchLike = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<FetchLikeResponse>;

export interface VictorHugoPartnersClientOptions {
  apiKey: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: FetchLike;
}

export class VhPartnerApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfterSec: number | null;
  readonly details: unknown;

  constructor(message: string, status: number, code: string, retryAfterSec: number | null = null, details: unknown = null) {
    super(message);
    this.name = 'VhPartnerApiError';
    this.status = status;
    this.code = code;
    this.retryAfterSec = retryAfterSec;
    this.details = details;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function scrubSecret(text: string, secret: string): string {
  return secret ? text.split(secret).join('[REDACTED]') : text;
}

/** Masque toujours la clé : le préfixe seul est conservé, jamais le secret. */
export function maskPartnerKey(raw: unknown): string {
  const value = String(raw ?? '').trim();
  if (!value) return 'non configuree';
  return value.startsWith('vhp_') ? 'vhp_••••••••' : '••••••••';
}

function normalizeApiKey(raw: string): string {
  const value = String(raw ?? '').trim();
  if (!/^vhp_[A-Za-z0-9._-]{4,}$/.test(value)) {
    throw new Error('Cle API Partenariats invalide (prefixe vhp_ attendu)');
  }
  return value;
}

function normalizeServerInput(profile: PartnerServerInput): PartnerServerInput {
  const members = readPartnerMemberCount(profile.member_count) ?? readPartnerMemberCount(profile.members);
  if (members === undefined || members <= 0) return profile;
  return { ...profile, members, member_count: members };
}

function normalizeGuildId(raw: string): string {
  const value = String(raw ?? '').trim();
  if (!/^[0-9]{17,20}$/.test(value)) {
    throw new VhPartnerApiError('guild_id invalide (17 a 20 chiffres attendus)', 400, 'invalid_guild_id');
  }
  return value;
}

function normalizePartnerCode(raw: string): string {
  const value = String(raw ?? '').trim().toUpperCase();
  if (!/^VH-[A-Z0-9]{6}$/.test(value)) {
    throw new VhPartnerApiError('code partenaire invalide (format VH-XXXXXX attendu)', 400, 'invalid_code');
  }
  return value;
}

function normalizeLinkId(raw: number | string): string {
  const value = String(raw ?? '').trim();
  if (!/^[0-9A-Za-z_-]{1,64}$/.test(value)) {
    throw new VhPartnerApiError('identifiant de lien invalide', 400, 'invalid_link_id');
  }
  return value;
}

function parseRetryAfter(response: FetchLikeResponse, body: unknown): number | null {
  const header = response.headers.get('retry-after');
  const fromHeader = header === null ? NaN : Number(header);
  if (Number.isFinite(fromHeader) && fromHeader >= 0) return Math.ceil(fromHeader);
  if (isRecord(body)) {
    const raw = body['retry_after'];
    const fromBody = typeof raw === 'number' ? raw : Number(raw);
    if (Number.isFinite(fromBody) && fromBody >= 0) return Math.ceil(fromBody);
  }
  return null;
}

function statusCode(status: number): string {
  if (status === 400) return 'bad_request';
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 409) return 'conflict';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'server_error';
  return 'api_error';
}

/** Client HTTP pur pour https://api.ac-victorhugo.fr (aucun log de clé). */
export class VictorHugoPartnersClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: FetchLike;

  constructor(options: VictorHugoPartnersClientOptions) {
    this.apiKey = normalizeApiKey(options.apiKey);
    this.baseUrl = String(options.baseUrl ?? 'https://api.ac-victorhugo.fr').replace(/\/+$/, '');
    this.timeoutMs = Math.max(1, Math.floor(options.timeoutMs ?? 10000));
    const fetchCandidate = options.fetchImpl ?? (globalThis as unknown as { fetch?: FetchLike }).fetch;
    if (!fetchCandidate) throw new Error('fetch indisponible pour le client Partenariats');
    this.fetchImpl = fetchCandidate;
  }

  get apiKeyMasked(): string {
    return maskPartnerKey(this.apiKey);
  }

  private async request<T>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    path: string,
    options: { body?: unknown; query?: Record<string, string | number | boolean | undefined>; timeoutMs?: number } = {},
  ): Promise<T> {
    const url = new URL(this.baseUrl + path);
    if (options.query) {
      for (const [key, value] of Object.entries(options.query)) {
        if (value !== undefined) url.searchParams.set(key, String(value));
      }
    }
    const headers: Record<string, string> = {
      Authorization: 'Bearer ' + this.apiKey,
      Accept: 'application/json',
      'User-Agent': 'n0mit-GestionBot-Ext/0.1 (Partenariats)',
    };
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(1, Math.floor(options.timeoutMs ?? this.timeoutMs)));
    let response: FetchLikeResponse;
    try {
      response = await this.fetchImpl(url.toString(), {
        method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted) {
        throw new VhPartnerApiError('Delai API Partenariats depasse', 0, 'timeout');
      }
      const detail = error instanceof Error ? scrubSecret(error.message, this.apiKey) : 'erreur reseau';
      throw new VhPartnerApiError('API Partenariats injoignable', 0, 'network', null, detail);
    } finally {
      clearTimeout(timer);
    }

    const text = await response.text();
    let data: unknown = null;
    if (text.trim()) {
      try {
        data = JSON.parse(text);
      } catch {
        if (response.ok) throw new VhPartnerApiError('Reponse API Partenariats invalide', response.status, 'invalid_json');
      }
    }
    const failedEnvelope = isRecord(data) && data['ok'] === false;
    if (!response.ok || failedEnvelope) {
      const record = isRecord(data) ? data : {};
      const nestedError = isRecord(record['error']) ? record['error'] : null;
      const rawMessage =
        typeof record['error'] === 'string'
          ? record['error']
          : nestedError && typeof nestedError['message'] === 'string'
            ? nestedError['message']
            : 'Erreur API Partenariats (HTTP ' + response.status + ')';
      const message = scrubSecret(rawMessage, this.apiKey).slice(0, 300);
      throw new VhPartnerApiError(message, response.status, statusCode(response.status), parseRetryAfter(response, data), data);
    }
    // Certaines versions de l API enveloppent la reponse dans { ok, data }. On
    // normalise sans perdre les champs de premier niveau deja documentes.
    if (isRecord(data) && isRecord(data['data'])) {
      return { ...data, ...data['data'] } as T;
    }
    return data as T;
  }

  async putServer(guildId: string, profile: PartnerServerInput): Promise<PartnerServerResponse> {
    const response = await this.request<PartnerServerResponse>('PUT', '/v1/partners/servers/' + encodeURIComponent(normalizeGuildId(guildId)), {
      body: normalizeServerInput(profile),
    });
    return this.sanitizeServerResponse(response);
  }

  async getServer(guildId: string): Promise<PartnerServerResponse> {
    const response = await this.request<PartnerServerResponse>('GET', '/v1/partners/servers/' + encodeURIComponent(normalizeGuildId(guildId)));
    return this.sanitizeServerResponse(response);
  }

  async deleteServer(guildId: string): Promise<PartnerServerResponse> {
    const response = await this.request<PartnerServerResponse>('DELETE', '/v1/partners/servers/' + encodeURIComponent(normalizeGuildId(guildId)));
    return this.sanitizeServerResponse(response);
  }

  async lookup(code: string): Promise<PartnerLookupResponse> {
    const response = await this.request<PartnerLookupResponse>('GET', '/v1/partners/lookup/' + encodeURIComponent(normalizePartnerCode(code)));
    return { ...response, server: sanitizePartnerProfile(response.server) ?? undefined };
  }

  async createRequest(input: { guild_id: string; code: string; by?: string }): Promise<PartnerRequestResponse> {
    const response = await this.request<PartnerRequestResponse>('POST', '/v1/partners/requests', {
      body: {
        guild_id: normalizeGuildId(input.guild_id),
        code: normalizePartnerCode(input.code),
        ...(input.by ? { by: input.by } : {}),
      },
    });
    return this.sanitizeRequestResponse(response);
  }

  async acceptRequest(id: number | string, input: { guild_id: string; by?: string }): Promise<PartnerRequestResponse> {
    const response = await this.request<PartnerRequestResponse>(
      'POST',
      '/v1/partners/requests/' + encodeURIComponent(normalizeLinkId(id)) + '/accept',
      { body: { guild_id: normalizeGuildId(input.guild_id), ...(input.by ? { by: input.by } : {}) } },
    );
    return this.sanitizeRequestResponse(response);
  }

  async refuseRequest(id: number | string, input: { guild_id: string; by?: string }): Promise<PartnerRequestResponse> {
    const response = await this.request<PartnerRequestResponse>(
      'POST',
      '/v1/partners/requests/' + encodeURIComponent(normalizeLinkId(id)) + '/refuse',
      { body: { guild_id: normalizeGuildId(input.guild_id), ...(input.by ? { by: input.by } : {}) } },
    );
    return this.sanitizeRequestResponse(response);
  }

  async cancelRequest(id: number | string, input: { guild_id: string }): Promise<PartnerRequestResponse> {
    const response = await this.request<PartnerRequestResponse>(
      'POST',
      '/v1/partners/requests/' + encodeURIComponent(normalizeLinkId(id)) + '/cancel',
      { body: { guild_id: normalizeGuildId(input.guild_id) } },
    );
    return this.sanitizeRequestResponse(response);
  }

  async endLink(id: number | string, input: { guild_id: string; by?: string }): Promise<PartnerRequestResponse> {
    const response = await this.request<PartnerRequestResponse>(
      'POST',
      '/v1/partners/links/' + encodeURIComponent(normalizeLinkId(id)) + '/end',
      { body: { guild_id: normalizeGuildId(input.guild_id), ...(input.by ? { by: input.by } : {}) } },
    );
    return this.sanitizeRequestResponse(response);
  }

  async listLinks(guild_id: string, status = 'active'): Promise<PartnerLinksResponse> {
    const response = await this.request<PartnerLinksResponse>('GET', '/v1/partners/links', {
      query: { guild_id: normalizeGuildId(guild_id), status },
    });
    const links = Array.isArray(response.links) ? response.links.map((link) => sanitizePartnerLink(link)).filter((link): link is PartnerLink => link !== null) : [];
    return { ...response, links, ...(response.link ? { link: sanitizePartnerLink(response.link) ?? undefined } : {}) };
  }

  async getLink(id: number | string, guild_id: string): Promise<PartnerLinksResponse> {
    const response = await this.request<PartnerLinksResponse>(
      'GET',
      '/v1/partners/links/' + encodeURIComponent(normalizeLinkId(id)),
      { query: { guild_id: normalizeGuildId(guild_id) } },
    );
    return { ...response, ...(response.link ? { link: sanitizePartnerLink(response.link) ?? undefined } : {}) };
  }

  async getEvents(input: { after?: number; wait?: number } = {}): Promise<PartnerEventsResponse> {
    const rawAfter = Number(input.after ?? 0);
    const after = Number.isFinite(rawAfter) && rawAfter > 0 ? Math.floor(rawAfter) : 0;
    const rawWait = Number(input.wait ?? 25);
    const wait = Number.isFinite(rawWait) ? Math.max(0, Math.min(50, Math.floor(rawWait))) : 25;
    const response = await this.request<PartnerEventsResponse>('GET', '/v1/partners/events', {
      query: { after, wait },
      timeoutMs: Math.max(this.timeoutMs, wait * 1000 + 5000),
    });
    const events = Array.isArray(response.events) ? response.events.map(sanitizePartnerEvent) : [];
    return { ...response, events };
  }

  private sanitizeServerResponse(response: PartnerServerResponse): PartnerServerResponse {
    const server = sanitizePartnerProfile(response.server) ?? undefined;
    return { ...response, ...(server ? { server } : {}) };
  }

  private sanitizeRequestResponse(response: PartnerRequestResponse): PartnerRequestResponse {
    const link = sanitizePartnerLink(response.link) ?? undefined;
    const request = sanitizePartnerLink(response.request) ?? undefined;
    return { ...response, ...(link ? { link } : {}), ...(request ? { request } : {}) };
  }
}
