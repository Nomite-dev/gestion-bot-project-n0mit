import { describe, expect, it, vi } from 'vitest';
import { AlertThrottle, buildModuleAlertText, deliverModuleAlert, type AlertFetch } from './module-alerts';

const alert = {
  botId: 'bot-1',
  botName: 'Nomite',
  moduleId: 'moderation',
  disabled: true,
  error: new Error('Bearer abc.def.ghi token=topsecret https://user:pass@example.test vhp_1234567890abcdef'),
};

describe('alertes de module V2-55', () => {
  it('masque strictement les secrets dans le texte', () => {
    const text = buildModuleAlertText(alert);
    expect(text).toContain('Alerte module');
    expect(text).toContain('coupe apres erreurs repetees');
    expect(text).not.toContain('abc.def.ghi');
    expect(text).not.toContain('topsecret');
    expect(text).not.toContain('user:pass');
    expect(text).not.toContain('vhp_1234567890abcdef');
    expect(text).toContain('[REDACTED]');
  });

  it('applique un anti-spam par module et par etat', () => {
    const throttle = new AlertThrottle(60_000);
    expect(throttle.allow('b:m:cut', 1000)).toBe(true);
    expect(throttle.allow('b:m:cut', 30_000)).toBe(false);
    expect(throttle.allow('b:m:fault', 30_000)).toBe(true);
    expect(throttle.allow('b:m:cut', 61_001)).toBe(true);
    throttle.reset();
    expect(throttle.allow('b:m:cut', 61_002)).toBe(true);
  });

  it('envoie au webhook optionnel avec un contenu assaini', async () => {
    const fetchImpl = vi.fn<AlertFetch>(async () => ({ ok: true }));
    const throttle = new AlertThrottle(60_000);
    const result = await deliverModuleAlert({
      alert,
      webhookUrl: 'https://discord.com/api/webhooks/123/secret-webhook',
      throttle,
      fetchImpl,
      now: 1000,
    });
    expect(result).toEqual({ sent: true, webhook: true, ownerDm: false, throttled: false });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toContain('/api/webhooks/123/');
    expect(init.method).toBe('POST');
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(init.body).toContain('[Nomite]');
    expect(init.body).not.toContain('topsecret');
    expect(init.body).not.toContain('vhp_1234567890abcdef');
    const blocked = await deliverModuleAlert({ alert, webhookUrl: 'https://example.test/hook', throttle, fetchImpl, now: 2000 });
    expect(blocked.throttled).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('bascule sur le MP proprietaire quand le webhook echoue ou absent', async () => {
    const sendOwnerDm = vi.fn<(message: string) => Promise<boolean>>(async () => true);
    const fetchImpl = vi.fn<AlertFetch>(async () => { throw new Error('reseau'); });
    const result = await deliverModuleAlert({ alert, webhookUrl: 'https://example.test/hook', sendOwnerDm, fetchImpl });
    expect(result).toEqual({ sent: true, webhook: false, ownerDm: true, throttled: false });
    expect(sendOwnerDm).toHaveBeenCalledTimes(1);
    expect(sendOwnerDm.mock.calls[0]![0]).not.toContain('topsecret');
    const noWebhook = await deliverModuleAlert({ alert, sendOwnerDm: vi.fn(async () => true) });
    expect(noWebhook.sent).toBe(true);
    expect(noWebhook.ownerDm).toBe(true);
    expect(noWebhook.webhook).toBe(false);
  });

  it('reste totalement silencieux sans canal configure', async () => {
    const fetchImpl = vi.fn<AlertFetch>(async () => ({ ok: true }));
    const result = await deliverModuleAlert({ alert, fetchImpl });
    expect(result).toEqual({ sent: false, webhook: false, ownerDm: false, throttled: false, skipped: true });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
