import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export interface OAuthConfig {
  clientId: string;
  clientSecret: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  redirectUri: string;
  scopes: string[];
}

export function oauthConfigFromEnv(env: Record<string, string | undefined>): OAuthConfig | null {
  const clientId = env.OAUTH_CLIENT_ID?.trim();
  const clientSecret = env.OAUTH_CLIENT_SECRET?.trim();
  const authorizationEndpoint = env.OAUTH_AUTHORIZE_URL?.trim();
  const tokenEndpoint = env.OAUTH_TOKEN_URL?.trim();
  const redirectUri = env.OAUTH_REDIRECT_URI?.trim();
  if (!clientId || !clientSecret || !authorizationEndpoint || !tokenEndpoint || !redirectUri) return null;
  const scopes = (env.OAUTH_SCOPES ?? 'identify guilds').split(/\s+/).map((s) => s.trim()).filter(Boolean);
  return { clientId, clientSecret, authorizationEndpoint, tokenEndpoint, redirectUri, scopes };
}

export function createOAuthState(size = 32): string {
  return randomBytes(size).toString('base64url');
}

export function codeChallengeS256(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

export function buildAuthorizeUrl(
  config: OAuthConfig,
  input: { state: string; codeChallenge: string; redirectUri?: string },
): string {
  if (!input.state || !input.codeChallenge) throw new Error('state et codeChallenge sont obligatoires');
  const url = new URL(config.authorizationEndpoint);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', config.clientId);
  url.searchParams.set('redirect_uri', input.redirectUri ?? config.redirectUri);
  url.searchParams.set('scope', config.scopes.join(' '));
  url.searchParams.set('state', input.state);
  url.searchParams.set('code_challenge', input.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}

export function validateOAuthState(expected: string | null | undefined, received: string | null | undefined): boolean {
  if (!expected || !received) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(received);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function parseCookieHeader(header: string | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const name = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (!name) continue;
    try {
      out[name] = decodeURIComponent(value);
    } catch {
      out[name] = value;
    }
  }
  return out;
}

export interface OAuthTokenRequest {
  url: string;
  init: { method: 'POST'; headers: Record<string, string>; body: string };
}

export function buildTokenRequest(
  config: OAuthConfig,
  input: { code: string; codeVerifier: string; redirectUri?: string },
): OAuthTokenRequest {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code: input.code,
    redirect_uri: input.redirectUri ?? config.redirectUri,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    code_verifier: input.codeVerifier,
  });
  return {
    url: config.tokenEndpoint,
    init: {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: body.toString(),
    },
  };
}

export interface OAuthTokenSummary {
  tokenType: string;
  expiresIn: number | null;
  scope: string | null;
  hasRefreshToken: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function summarizeTokenResponse(
  status: number,
  payload: unknown,
): { ok: true; token: OAuthTokenSummary } | { ok: false; error: string } {
  if (status < 200 || status >= 300) return { ok: false, error: `échange du code refusé (HTTP ${status})` };
  if (!isRecord(payload) || typeof payload.access_token !== 'string' || !payload.access_token) {
    return { ok: false, error: 'réponse OAuth sans access_token' };
  }
  return {
    ok: true,
    token: {
      tokenType: typeof payload.token_type === 'string' ? payload.token_type : 'Bearer',
      expiresIn: typeof payload.expires_in === 'number' ? payload.expires_in : null,
      scope: typeof payload.scope === 'string' ? payload.scope : null,
      hasRefreshToken: typeof payload.refresh_token === 'string' && payload.refresh_token.length > 0,
    },
  };
}

export async function exchangeCodeForToken(
  config: OAuthConfig,
  input: { code: string; codeVerifier: string; redirectUri?: string },
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; token: OAuthTokenSummary } | { ok: false; error: string }> {
  const request = buildTokenRequest(config, input);
  const response = await fetchImpl(request.url, request.init);
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  return summarizeTokenResponse(response.status, payload);
}
