import { describe, expect, it } from 'vitest';
import {
  buildAuthorizeUrl,
  buildTokenRequest,
  codeChallengeS256,
  createOAuthState,
  oauthConfigFromEnv,
  parseCookieHeader,
  summarizeTokenResponse,
  validateOAuthState,
  type OAuthConfig,
} from './oauth';
import { jsonResponse } from './http';

const config: OAuthConfig = {
  clientId: 'client-1',
  clientSecret: 'secret-1',
  authorizationEndpoint: 'https://discord.com/oauth2/authorize',
  tokenEndpoint: 'https://discord.com/api/oauth2/token',
  redirectUri: 'https://nomite.example/api/oauth/callback',
  scopes: ['identify', 'guilds'],
};

describe('web — contrat OAuth2', () => {
  it('lit la configuration OAuth depuis l’environnement', () => {
    expect(oauthConfigFromEnv({})).toBeNull();
    const parsed = oauthConfigFromEnv({
      OAUTH_CLIENT_ID: 'id',
      OAUTH_CLIENT_SECRET: 'secret',
      OAUTH_AUTHORIZE_URL: 'https://x/authorize',
      OAUTH_TOKEN_URL: 'https://x/token',
      OAUTH_REDIRECT_URI: 'https://x/callback',
      OAUTH_SCOPES: 'identify guilds',
    });
    expect(parsed?.scopes).toEqual(['identify', 'guilds']);
  });
  it('génère state et PKCE S256 conformes RFC 7636', () => {
    const a = createOAuthState(24);
    const b = createOAuthState(24);
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(32);
    expect(codeChallengeS256('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });
  it('construit l’URL d’autorisation avec les paramètres attendus', () => {
    const url = new URL(buildAuthorizeUrl(config, { state: 'st', codeChallenge: 'ch' }));
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('client_id')).toBe('client-1');
    expect(url.searchParams.get('redirect_uri')).toBe(config.redirectUri);
    expect(url.searchParams.get('scope')).toBe('identify guilds');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  });
  it('compare le state et lit les cookies sans fuite', () => {
    expect(validateOAuthState('abc', 'abc')).toBe(true);
    expect(validateOAuthState('abc', 'abd')).toBe(false);
    expect(validateOAuthState('', '')).toBe(false);
    expect(parseCookieHeader('a=1; nomite_oauth_state=xyz%2B')).toEqual({ a: '1', nomite_oauth_state: 'xyz+' });
  });
  it('prépare la requête token et résume la réponse sans exposer le token', () => {
    const req = buildTokenRequest(config, { code: 'c', codeVerifier: 'v' });
    expect(req.init.method).toBe('POST');
    expect(req.init.body).toContain('grant_type=authorization_code');
    expect(req.init.body).toContain('code_verifier=v');
    const ok = summarizeTokenResponse(200, { access_token: 'secret-token', token_type: 'Bearer', expires_in: 3600, refresh_token: 'r' });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.token.tokenType).toBe('Bearer');
      expect(ok.token.hasRefreshToken).toBe(true);
      expect(JSON.stringify(ok)).not.toContain('secret-token');
    }
    expect(summarizeTokenResponse(400, {}).ok).toBe(false);
  });
  it('produit une réponse JSON non mise en cache', async () => {
    const res = jsonResponse({ status: 'ok' }, 201);
    expect(res.status).toBe(201);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ status: 'ok' });
  });
});
