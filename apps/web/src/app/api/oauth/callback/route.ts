import { exchangeCodeForToken, oauthConfigFromEnv, parseCookieHeader, validateOAuthState } from '../../../../lib/oauth';

export const dynamic = 'force-dynamic';

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const oauthError = url.searchParams.get('error');
  if (oauthError) return json({ error: 'oauth_refuse', detail: oauthError }, 400);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!code || !state) return json({ error: 'code_ou_state_manquant' }, 400);
  const cookies = parseCookieHeader(req.headers.get('cookie'));
  if (!validateOAuthState(cookies.nomite_oauth_state, state)) return json({ error: 'state_invalide' }, 400);
  const verifier = cookies.nomite_oauth_verifier;
  if (!verifier) return json({ error: 'verifier_pkce_manquant' }, 400);
  const config = oauthConfigFromEnv(process.env);
  if (!config) return json({ error: 'oauth_non_configure' }, 503);
  try {
    const result = await exchangeCodeForToken(config, { code, codeVerifier: verifier });
    if ('token' in result) return json({ ok: true, connected: true, token: result.token }, 200);
    return json({ error: result.error }, 502);
  } catch (err) {
    return json({ error: 'echange_oauth_impossible', detail: err instanceof Error ? err.message : String(err) }, 502);
  }
}
