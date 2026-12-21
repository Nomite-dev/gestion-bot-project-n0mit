import { describe, expect, it, vi } from 'vitest';
import { signWebhookPayload, verifyWebhookSignature } from './outbound-webhooks';
import {
  ConnectorPublicationRegistry,
  EXTERNAL_CONNECTORS_ENABLED_BY_DEFAULT,
  ExternalHttpConnector,
  type ConnectorFetch,
  type ConnectorFetchResponse,
} from './external-connector';

const NOW = 1_700_000_000_000;
const SECRET = 'vhp_test_secret_external_connector';
const ENDPOINT = 'https://vps.example.test/webhook';

function fakeResponse(body: string, headers: Record<string, string>, status = 200): ConnectorFetchResponse {
  const map = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => map.get(name.toLowerCase()) ?? null },
    text: async () => body,
  };
}

function signedHeaders(body: string, timestamp = String(NOW)): Record<string, string> {
  return {
    'content-type': 'application/json',
    'x-nomite-timestamp': timestamp,
    'x-nomite-signature': signWebhookPayload(SECRET, timestamp, body),
  };
}

function connector(fetchImpl: ConnectorFetch, extra: { status?: 'draft' | 'pending_review' | 'approved' | 'invalid'; timeoutMs?: number; failureThreshold?: number; maxResponseBytes?: number; registry?: ConnectorPublicationRegistry } = {}) {
  return new ExternalHttpConnector({
    extensionId: 'vps-bridge',
    endpoint: ENDPOINT,
    secret: SECRET,
    status: extra.status ?? 'approved',
    timeoutMs: extra.timeoutMs ?? 500,
    failureThreshold: extra.failureThreshold ?? 2,
    cooldownMs: 60_000,
    maxResponseBytes: extra.maxResponseBytes ?? 4096,
    signatureToleranceMs: 5 * 60_000,
    fetchImpl,
    now: () => NOW,
    ...(extra.registry ? { registry: extra.registry } : {}),
  });
}

describe('V2-51 — socle connecteurs externes sécurisé', () => {
  it('bloque toute exécution si le statut de revue n’est pas approved', async () => {
    const fetchMock = vi.fn<ConnectorFetch>();
    const registry = new ConnectorPublicationRegistry(() => NOW);
    const ext = connector(fetchMock, { status: 'draft', registry });
    expect(EXTERNAL_CONNECTORS_ENABLED_BY_DEFAULT).toBe(false);
    for (const status of ['draft', 'pending_review', 'invalid'] as const) {
      ext.setStatus(status);
      const blocked = await ext.execute({ ping: true });
      expect(blocked.ok).toBe(false);
      if (!blocked.ok) {
        expect(blocked.status).toBe('blocked');
        expect(blocked.error).toContain(status);
      }
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(registry.isApproved('vps-bridge')).toBe(false);
    ext.setStatus('approved', 'revue sécurité validée');
    expect(registry.isApproved('vps-bridge')).toBe(true);
    expect(ext.publicationStatus()).toBe('approved');
  });

  it('signe la requête et rejette une signature HMAC de réponse invalide', async () => {
    let captured: { headers: Record<string, string>; body: string } | undefined;
    const fetchMock: ConnectorFetch = async (_url, init) => {
      captured = { headers: init.headers, body: init.body };
      const body = '{"reply":"pong"}';
      return fakeResponse(body, { 'content-type': 'application/json', 'x-nomite-timestamp': String(NOW), 'x-nomite-signature': 'sha256=deadbeef' });
    };
    const ext = connector(fetchMock);
    const result = await ext.execute({ ping: true });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe('provider_error');
      expect(result.error).toMatch(/signature HMAC invalide/);
    }
    expect(captured).toBeDefined();
    const timestamp = captured?.headers['x-nomite-timestamp'] ?? '';
    const signature = captured?.headers['x-nomite-signature'] ?? '';
    expect(verifyWebhookSignature({ secret: SECRET, timestamp, signature, body: captured?.body ?? '', toleranceMs: 60_000, nowMs: NOW })).toBe(true);
  });

  it('retourne provider_error sur timeout strict sans faire planter le processus', async () => {
    const fetchMock = vi.fn<ConnectorFetch>(() => new Promise<ConnectorFetchResponse>(() => {}));
    const ext = connector(fetchMock, { timeoutMs: 25 });
    const result = await ext.execute({ slow: true });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe('provider_error');
      expect(result.providerStatus).toBe('timeout');
      expect(result.error).toMatch(/timeout/i);
    }
    expect(ext.health().totalFailures).toBe(1);
  });

  it('accepte une réponse signée et borne la taille de réponse', async () => {
    const body = '{"reply":"pong","ok":true}';
    const fetchMock = vi.fn<ConnectorFetch>(async () => fakeResponse(body, signedHeaders(body)));
    const ext = connector(fetchMock);
    const ok = await ext.execute({ ping: true });
    expect(ok).toMatchObject({ ok: true, status: 'ok', statusCode: 200, value: { reply: 'pong', ok: true } });

    const large = JSON.stringify({ data: 'x'.repeat(500) });
    const largeFetch = vi.fn<ConnectorFetch>(async () => fakeResponse(large, signedHeaders(large)));
    const limited = connector(largeFetch, { maxResponseBytes: 64 });
    const tooLarge = await limited.execute({});
    expect(tooLarge.ok).toBe(false);
    if (!tooLarge.ok) {
      expect(tooLarge.status).toBe('provider_error');
      expect(tooLarge.error).toMatch(/volumineuse/);
    }
  });

  it('ouvre le disjoncteur après échecs répétés et masque les secrets dans les erreurs', async () => {
    const fetchMock = vi.fn<ConnectorFetch>(async () => {
      throw new Error('panne fournisseur token=supersecret vhp_ABCDEFGH1234');
    });
    const ext = connector(fetchMock, { failureThreshold: 2, timeoutMs: 200 });
    const first = await ext.execute({});
    const second = await ext.execute({});
    const third = await ext.execute({});
    expect(first.ok).toBe(false);
    expect(second.ok).toBe(false);
    expect(third.ok).toBe(false);
    if (!first.ok) {
      expect(first.status).toBe('provider_error');
      expect(first.error).not.toContain('supersecret');
      expect(first.error).not.toContain('vhp_ABCDEFGH1234');
      expect(first.error).toContain('vhp_••••••••');
    }
    if (!third.ok) {
      expect(third.status).toBe('provider_error');
      expect(third.providerStatus).toBe('circuit_open');
      expect(third.retryAfterMs).toBeGreaterThan(0);
    }
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(ext.health().status).toBe('cooldown');
  });
});
