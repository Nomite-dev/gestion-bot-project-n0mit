import { describe, expect, it } from 'vitest';
import { signWebhookPayload, type ConnectorFetch } from '@nomite/sdk';
import { ConnectorRuntime, parseBooleanFlag, resolveConnectorRuntimeConfig } from './connector-runtime';

function signedResponse(body: string, secret: string, nowMs: number, signature?: string) {
  const timestamp = String(Math.floor(nowMs));
  const sig = signature ?? signWebhookPayload(secret, timestamp, body);
  return {
    ok: true,
    status: 200,
    headers: {
      get(name: string): string | null {
        const key = name.toLowerCase();
        if (key === 'content-type') return 'application/json';
        if (key === 'x-nomite-timestamp') return timestamp;
        if (key === 'x-nomite-signature') return sig;
        return null;
      },
    },
    async text(): Promise<string> { return body; },
  };
}

const SECRET = 'hmac-secret-v253-test';
const ENDPOINT = 'https://vps.example.test/webhook';

describe('V2-53 — flags connecteurs externes', () => {
  it('désactive par défaut et lit les drapeaux explicitement', () => {
    expect(parseBooleanFlag(undefined)).toBe(false);
    expect(parseBooleanFlag('')).toBe(false);
    expect(parseBooleanFlag('true')).toBe(true);
    expect(parseBooleanFlag('OUI')).toBe(true);
    expect(parseBooleanFlag('1')).toBe(true);
    expect(parseBooleanFlag('false')).toBe(false);
    expect(parseBooleanFlag('0')).toBe(false);
    expect(parseBooleanFlag('peut-etre', true)).toBe(true);
    expect(resolveConnectorRuntimeConfig({}).enabledByDefault).toBe(false);
    expect(resolveConnectorRuntimeConfig({ EXTERNAL_CONNECTORS_ENABLED_BY_DEFAULT: 'false' }).enabledByDefault).toBe(false);
    expect(resolveConnectorRuntimeConfig({ EXTERNAL_CONNECTORS_ENABLED_BY_DEFAULT: 'true' }).enabledByDefault).toBe(true);
  });
});

describe('V2-53 — ConnectorRuntime désactivé par défaut', () => {
  it('démarre en brouillon, ramène toute activation automatique et bloque sans appel réseau', async () => {
    let calls = 0;
    const fetchImpl: ConnectorFetch = async () => { calls += 1; return signedResponse('{"ok":true}', SECRET, Date.now()); };
    const runtime = new ConnectorRuntime({ fetchImpl });
    const draft = runtime.registerConnector({ extensionId: 'vps-bridge', endpoint: ENDPOINT, secret: SECRET });
    expect(draft.status).toBe('draft');
    expect(draft.downgraded).toBe(false);
    const forced = runtime.registerConnector({ extensionId: 'auto-approve', endpoint: ENDPOINT, secret: SECRET, status: 'approved' });
    expect(forced.status).toBe('pending_review');
    expect(forced.downgraded).toBe(true);
    const blocked = await runtime.execute('auto-approve', { ping: true });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.status).toBe('blocked');
      expect(blocked.durationMs).toBe(0);
      expect(blocked.error).toContain('non approuvé');
    }
    expect(calls).toBe(0);
    const snap = runtime.snapshot();
    expect(snap.enabledByDefault).toBe(false);
    expect(snap.sdkDefault).toBe(false);
    expect(snap.total).toBe(2);
    expect(snap.approved).toBe(0);
    expect(snap.blocked).toBe(2);
    expect(snap.draft).toBe(1);
    expect(snap.pendingReview).toBe(1);
    expect(JSON.stringify(snap)).not.toContain(SECRET);
  });

  it('refuse les entrées invalides et protège les erreurs', async () => {
    const runtime = new ConnectorRuntime({ fetchImpl: async () => signedResponse('{}', SECRET, Date.now()) });
    expect(() => runtime.registerConnector({ extensionId: 'bad-id', endpoint: 'http://insecure.test/hook', secret: SECRET })).toThrow(/HTTPS/);
    expect(() => runtime.registerConnector({ extensionId: 'bad-id', endpoint: ENDPOINT, secret: '' })).toThrow(/secret HMAC/);
    expect(() => runtime.setStatus('inconnu', 'approved')).toThrow(/inconnu/);
    const unknown = await runtime.execute('inconnu', {});
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.status).toBe('blocked');
  });
});

describe('V2-53 — exécution approuvée, HMAC et limites', () => {
  it('exécute un connecteur approuvé avec signature HMAC, timeout et taille bornée', async () => {
    const clock = 1_700_000_000_000;
    let capturedUrl = '';
    let capturedHeaders: Record<string, string> = {};
    let capturedBody = '';
    const fetchImpl: ConnectorFetch = async (url, init) => {
      capturedUrl = url;
      capturedHeaders = init.headers;
      capturedBody = init.body;
      return signedResponse('{"pong":true}', SECRET, clock);
    };
    const runtime = new ConnectorRuntime({ enabledByDefault: true, fetchImpl, now: () => clock, maxResponseBytes: 1024, guard: { timeoutMs: 500 } });
    const reg = runtime.registerConnector({ extensionId: 'vps-bridge', endpoint: ENDPOINT, secret: SECRET });
    expect(reg.status).toBe('approved');
    const result = await runtime.execute('vps-bridge', { ping: true });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.statusCode).toBe(200);
      expect(result.value).toEqual({ pong: true });
    }
    expect(capturedUrl).toBe(ENDPOINT);
    expect(capturedHeaders['x-nomite-extension']).toBe('vps-bridge');
    expect(capturedHeaders['x-nomite-timestamp']).toBe(String(clock));
    expect(capturedHeaders['x-nomite-signature']).toMatch(/^sha256=/);
    expect(capturedBody).toBe(JSON.stringify({ ping: true }));
    const snap = runtime.snapshot();
    expect(snap.approved).toBe(1);
    expect(snap.blocked).toBe(0);
    expect(snap.connectors[0]?.health.totalCalls).toBe(1);
    expect(snap.connectors[0]?.health.lastStatus).toBe('ok');
  });

  it('rejette une signature HMAC invalide sans crash', async () => {
    const clock = 1_700_000_000_000;
    const fetchImpl: ConnectorFetch = async () => signedResponse('{"pong":true}', SECRET, clock, 'sha256=deadbeef');
    const runtime = new ConnectorRuntime({ enabledByDefault: true, fetchImpl, now: () => clock });
    runtime.registerConnector({ extensionId: 'vps-bridge', endpoint: ENDPOINT, secret: SECRET });
    const result = await runtime.execute('vps-bridge', {});
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe('provider_error');
      expect(result.error).toContain('signature HMAC invalide');
    }
  });

  it('rejette une réponse trop volumineuse', async () => {
    const clock = 1_700_000_000_000;
    const big = JSON.stringify({ data: 'x'.repeat(2048) });
    const fetchImpl: ConnectorFetch = async () => signedResponse(big, SECRET, clock);
    const runtime = new ConnectorRuntime({ enabledByDefault: true, fetchImpl, now: () => clock, maxResponseBytes: 512 });
    runtime.registerConnector({ extensionId: 'vps-bridge', endpoint: ENDPOINT, secret: SECRET });
    const result = await runtime.execute('vps-bridge', {});
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe('provider_error');
      expect(result.error).toContain('trop volumineuse');
    }
  });

  it('coupe au timeout sans faire tomber le processus', async () => {
    const hangingFetch: ConnectorFetch = (_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new Error('aborted')));
    });
    const runtime = new ConnectorRuntime({ enabledByDefault: true, fetchImpl: hangingFetch, guard: { timeoutMs: 20 } });
    runtime.registerConnector({ extensionId: 'slow', endpoint: ENDPOINT, secret: SECRET });
    const result = await runtime.execute('slow', {});
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe('provider_error');
      expect(result.providerStatus).toBe('timeout');
      expect(result.error).toContain('timeout');
    }
    expect(runtime.snapshot().connectors[0]?.health.lastStatus).toBe('timeout');
  });
});

describe('V2-53 — disjoncteur et masquage', () => {
  it('ouvre le disjoncteur après échecs répétés, masque le secret et se rétablit', async () => {
    let clock = 1_700_000_000_000;
    let calls = 0;
    let failing = true;
    const fetchImpl: ConnectorFetch = async () => {
      calls += 1;
      if (failing) throw new Error('échec réseau avec jeton vhp_livesecret123');
      return signedResponse('{"ok":true}', SECRET, clock);
    };
    const runtime = new ConnectorRuntime({
      enabledByDefault: true,
      fetchImpl,
      now: () => clock,
      guard: { failureThreshold: 2, cooldownMs: 5000, timeoutMs: 500 },
    });
    runtime.registerConnector({ extensionId: 'flaky', endpoint: ENDPOINT, secret: SECRET });
    const first = await runtime.execute('flaky', {});
    expect(first.ok).toBe(false);
    const second = await runtime.execute('flaky', {});
    expect(second.ok).toBe(false);
    expect(calls).toBe(2);
    const snap = runtime.snapshot();
    const entry = snap.connectors[0];
    expect(entry?.health.circuitOpen).toBe(true);
    expect(entry?.health.lastError).toContain('vhp_••••••••');
    expect(JSON.stringify(snap)).not.toContain('livesecret123');
    expect(JSON.stringify(snap)).not.toContain(SECRET);
    const third = await runtime.execute('flaky', {});
    expect(third.ok).toBe(false);
    if (!third.ok) {
      expect(third.providerStatus).toBe('circuit_open');
      expect(third.retryAfterMs).toBeGreaterThan(0);
    }
    expect(calls).toBe(2);
    clock += 5001;
    failing = false;
    const recovered = await runtime.execute('flaky', {});
    expect(recovered.ok).toBe(true);
    expect(calls).toBe(3);
    expect(runtime.snapshot().connectors[0]?.health.circuitOpen).toBe(false);
  });
});
