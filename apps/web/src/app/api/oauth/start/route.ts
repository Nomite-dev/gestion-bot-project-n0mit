import { buildAuthorizeUrl, codeChallengeS256, createOAuthState, oauthConfigFromEnv } from '../../../../lib/oauth';

export const dynamic = 'force-dynamic';

function cookie(name: string, value: string): string {
  return `${name}=${encodeURIComponent(value)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600`;
}

export function GET(): Response {
  const config = oauthConfigFromEnv(process.env);
  if (!config) {
    return new Response(JSON.stringify({ error: 'oauth_non_configure' }), {
      status: 503,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    });
  }
  const state = createOAuthState();
  const verifier = createOAuthState(48);
  const authorizeUrl = buildAuthorizeUrl(config, { state, codeChallenge: codeChallengeS256(verifier) });
  const headers = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  headers.append('set-cookie', cookie('nomite_oauth_state', state));
  headers.append('set-cookie', cookie('nomite_oauth_verifier', verifier));
  return new Response(JSON.stringify({ authorizeUrl }), { status: 200, headers });
}
