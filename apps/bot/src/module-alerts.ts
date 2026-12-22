import { redactSecrets, sanitizeErrorText } from '@nomite/core';
import { BoundedCache } from './cache-policy';

/** Rapport transmis par ModuleManager quand un module leve une erreur ou est coupe. */
export interface ModuleAlertInput {
  botId: string;
  botName: string;
  moduleId: string;
  disabled: boolean;
  error: unknown;
}

export interface ModuleAlertDeliveryResult {
  sent: boolean;
  webhook: boolean;
  ownerDm: boolean;
  throttled: boolean;
  skipped?: boolean;
}

export type AlertFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean }>;

export interface AlertThrottleOptions {
  name?: string;
  maxEntries?: number;
  register?: boolean;
}

/** Anti-spam simple : un envoi maximum par cle pendant la fenetre de refroidissement. */
export class AlertThrottle {
  private readonly sentAt: BoundedCache<number>;
  private readonly cooldownMs: number;

  constructor(cooldownMs: number = 5 * 60_000, options: AlertThrottleOptions = {}) {
    this.cooldownMs = Math.max(1, Math.floor(cooldownMs));
    this.sentAt = new BoundedCache<number>({
      name: options.name ?? 'alerts.throttle',
      ttlMs: this.cooldownMs,
      maxEntries: options.maxEntries ?? 2000,
      register: options.register,
    });
  }

  allow(key: string, now: number = Date.now()): boolean {
    const last = this.sentAt.get(key, now);
    if (last !== undefined && now - last < this.cooldownMs) return false;
    this.sentAt.set(key, now, now);
    return true;
  }

  reset(): void {
    this.sentAt.clear();
  }
}

/** Construit un message borne et strictement assaini (aucun secret brut). */
export function buildModuleAlertText(alert: ModuleAlertInput): string {
  const state = alert.disabled ? 'coupe apres erreurs repetees' : 'en erreur';
  const bot = redactSecrets(String(alert.botName || alert.botId || 'bot inconnu'));
  const moduleId = redactSecrets(String(alert.moduleId || 'module inconnu'));
  const detail = sanitizeErrorText(alert.error);
  return redactSecrets(
    '[Nomite] Alerte module — ' + moduleId + ' ' + state + ' (bot ' + bot + '). Erreur : ' + detail,
  ).slice(0, 1800);
}

export async function deliverModuleAlert(input: {
  alert: ModuleAlertInput;
  webhookUrl?: string | null;
  sendOwnerDm?: (message: string) => Promise<boolean>;
  throttle?: AlertThrottle;
  fetchImpl?: AlertFetch;
  now?: number;
}): Promise<ModuleAlertDeliveryResult> {
  const url = String(input.webhookUrl ?? '').trim();
  const validWebhook = /^https?:\/\//i.test(url);
  if (!validWebhook && !input.sendOwnerDm) {
    return { sent: false, webhook: false, ownerDm: false, throttled: false, skipped: true };
  }
  const throttle = input.throttle ?? new AlertThrottle(5 * 60_000, { name: 'alerts.throttle.ephemeral', maxEntries: 100, register: false });
  const key = input.alert.botId + ':' + input.alert.moduleId + ':' + (input.alert.disabled ? 'cut' : 'fault');
  if (!throttle.allow(key, input.now ?? Date.now())) {
    return { sent: false, webhook: false, ownerDm: false, throttled: true };
  }

  const text = buildModuleAlertText(input.alert);
  let webhook = false;
  let ownerDm = false;

  if (validWebhook) {
    try {
      const fetchFn = input.fetchImpl ?? (fetch as unknown as AlertFetch);
      const res = await fetchFn(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: text }),
      });
      webhook = Boolean(res.ok);
    } catch {
      webhook = false;
    }
  }

  if (input.sendOwnerDm) {
    try {
      ownerDm = Boolean(await input.sendOwnerDm(text));
    } catch {
      ownerDm = false;
    }
  }

  return { sent: webhook || ownerDm, webhook, ownerDm, throttled: false };
}
