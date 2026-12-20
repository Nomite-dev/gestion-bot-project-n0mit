import { describe, expect, it } from 'vitest';
import { OutboundWebhookDispatcher, signWebhookPayload, verifyWebhookSignature, type WebhookEndpoint, type WebhookFetch } from './outbound-webhooks';

const NOW = 1797770000000;
const event = (over: Record<string, unknown> = {}) => ({ id: 'evt-1', type: 'ticket.created', version: 1, createdAt: '2026-12-20T12:00:00.000Z', botId: 'bot-1', guildId: 'g1', data: { ticketId: 't1' }, ...over });
const endpoint = (over: Partial<WebhookEndpoint> = {}): WebhookEndpoint => ({ id: 'ep1', url: 'https://hooks.example.com/nomite', secret: 's3cret-hmac', events: ['ticket.created'], ...over });

describe('V2-10 — webhooks sortants signés, retry et déduplication', () => {
  it('signe et vérifie HMAC-SHA256, refuse altération et horodatage expiré', () => {
    const ts = String(NOW);
    const body = '{"id":"evt-1"}';
    const sig = signWebhookPayload('secret', ts, body);
    expect(sig.startsWith('sha256=')).toBe(true);
    expect(verifyWebhookSignature({ secret: 'secret', timestamp: ts, body, signature: sig, toleranceMs: 60_000, nowMs: NOW + 5_000 })).toBe(true);
    expect(verifyWebhookSignature({ secret: 'secret', timestamp: ts, body: body + '!', signature: sig })).toBe(false);
    expect(verifyWebhookSignature({ secret: 'autre', timestamp: ts, body, signature: sig })).toBe(false);
    expect(verifyWebhookSignature({ secret: 'secret', timestamp: ts, body, signature: sig, toleranceMs: 1_000, nowMs: NOW + 10_000 })).toBe(false);
  });

  it('livre un événement signé avec les en-têtes attendus', async () => {
    const calls: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
    const fetchImpl: WebhookFetch = async (url, init) => { calls.push({ url, headers: init.headers, body: init.body }); return { ok: true, status: 204 }; };
    const dispatcher = new OutboundWebhookDispatcher({ fetchImpl, nowMs: () => NOW, retryDelayMs: 0 });
    const result = await dispatcher.deliver(endpoint(), event());
    expect(result).toMatchObject({ status: 'delivered', attempts: 1, statusCode: 204 });
    expect(calls).toHaveLength(1);
    const call = calls[0]!;
    expect(call.headers['x-nomite-event']).toBe('ticket.created');
    expect(call.headers['x-nomite-event-id']).toBe('evt-1');
    expect(call.headers['x-nomite-timestamp']).toBe(String(NOW));
    expect(verifyWebhookSignature({ secret: 's3cret-hmac', timestamp: call.headers['x-nomite-timestamp']!, body: call.body, signature: call.headers['x-nomite-signature']!, toleranceMs: 60_000, nowMs: NOW })).toBe(true);
  });

  it('réessaie avec borne puis échoue proprement', async () => {
    let calls = 0;
    const fetchImpl: WebhookFetch = async () => {
      calls += 1;
      if (calls === 1) throw new Error('réseau coupé');
      if (calls === 2) return { ok: false, status: 503 };
      return { ok: true, status: 200 };
    };
    const dispatcher = new OutboundWebhookDispatcher({ fetchImpl, nowMs: () => NOW, retryDelayMs: 0, policy: { maxRetries: 3 } });
    const ok = await dispatcher.deliver(endpoint(), event({ id: 'evt-retry' }));
    expect(ok).toMatchObject({ status: 'delivered', attempts: 3, statusCode: 200 });
    expect(calls).toBe(3);

    const failFetch: WebhookFetch = async () => ({ ok: false, status: 500 });
    const failing = new OutboundWebhookDispatcher({ fetchImpl: failFetch, nowMs: () => NOW, retryDelayMs: 0, policy: { maxRetries: 1 } });
    const ko = await failing.deliver(endpoint(), event({ id: 'evt-fail' }));
    expect(ko).toMatchObject({ status: 'failed', attempts: 2, statusCode: 500, error: 'HTTP 500' });
    expect(failing.deliveries()).toHaveLength(1);
  });

  it('déduplique par point de terminaison et identifiant d’événement', async () => {
    let calls = 0;
    const fetchImpl: WebhookFetch = async () => { calls += 1; return { ok: true, status: 200 }; };
    const dispatcher = new OutboundWebhookDispatcher({ fetchImpl, nowMs: () => NOW, retryDelayMs: 0 });
    expect((await dispatcher.deliver(endpoint(), event())).status).toBe('delivered');
    const dup = await dispatcher.deliver(endpoint(), event());
    expect(dup).toMatchObject({ status: 'duplicate', attempts: 0 });
    expect(calls).toBe(1);
    expect(dispatcher.hasBeenSeen('ep1', 'evt-1')).toBe(true);
    expect((await dispatcher.deliver(endpoint({ id: 'ep2' }), event())).status).toBe('delivered');
    expect(calls).toBe(2);
  });

  it('met en quarantaine cible privée, charge excessive, abonnement absent ou événement invalide', async () => {
    let calls = 0;
    const fetchImpl: WebhookFetch = async () => { calls += 1; return { ok: true, status: 200 }; };
    const dispatcher = new OutboundWebhookDispatcher({ fetchImpl, nowMs: () => NOW, retryDelayMs: 0 });
    const priv = await dispatcher.deliver(endpoint({ id: 'p', url: 'http://127.0.0.1:3000/hook' }), event({ id: 'e1' }));
    expect(priv.status).toBe('quarantined');
    expect(priv.reasons).toEqual(expect.arrayContaining(['cible réseau privée ou locale interdite']));
    const big = await dispatcher.deliver(endpoint({ id: 'b' }), event({ id: 'e2', data: { blob: 'x'.repeat(70_000) } }));
    expect(big.status).toBe('quarantined');
    expect(big.reasons).toEqual(expect.arrayContaining(['charge utile hors limite']));
    const unsub = await dispatcher.deliver(endpoint({ id: 'u', events: [] }), event({ id: 'e3' }));
    expect(unsub.status).toBe('quarantined');
    const invalid = await dispatcher.deliver(endpoint(), { id: 'e4', type: 'inconnu' });
    expect(invalid.status).toBe('invalid');
    expect(calls).toBe(0);
  });
});
