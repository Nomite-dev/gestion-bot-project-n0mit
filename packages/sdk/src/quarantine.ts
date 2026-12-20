import type { OutboundWebhookEventType } from './contracts';
import { OUTBOUND_WEBHOOK_EVENT_TYPES } from './contracts';

export interface QuarantinePolicy {
  allowedEvents: readonly OutboundWebhookEventType[];
  requireSignature: boolean;
  maxPayloadBytes: number;
  maxRetries: number;
  timeoutMs: number;
  allowPrivateNetwork: boolean;
}

export const DEFAULT_QUARANTINE_POLICY: QuarantinePolicy = {
  allowedEvents: OUTBOUND_WEBHOOK_EVENT_TYPES,
  requireSignature: true,
  maxPayloadBytes: 64_000,
  maxRetries: 3,
  timeoutMs: 5_000,
  allowPrivateNetwork: false,
};

export interface QuarantineCheckInput {
  type: string;
  payloadBytes: number;
  signatureValid: boolean;
  targetUrl?: string | null;
  retries?: number;
}

export interface QuarantineDecision {
  allowed: boolean;
  quarantine: boolean;
  reasons: string[];
}

function isPrivateTarget(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    if (!['https:', 'http:'].includes(parsed.protocol)) return true;
    const host = parsed.hostname.toLowerCase();
    return host === 'localhost' || host === '::1' || host.startsWith('127.') || host.startsWith('10.') || host.startsWith('192.168.') || /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) || host.endsWith('.local');
  } catch {
    return true;
  }
}

export function evaluateQuarantine(input: QuarantineCheckInput, policy: QuarantinePolicy = DEFAULT_QUARANTINE_POLICY): QuarantineDecision {
  const reasons: string[] = [];
  if (!policy.allowedEvents.includes(input.type as OutboundWebhookEventType)) reasons.push('événement sortant inconnu');
  if (!Number.isFinite(input.payloadBytes) || input.payloadBytes < 0 || input.payloadBytes > policy.maxPayloadBytes) reasons.push('charge utile hors limite');
  if (policy.requireSignature && !input.signatureValid) reasons.push('signature absente ou invalide');
  if (input.targetUrl && !policy.allowPrivateNetwork && isPrivateTarget(input.targetUrl)) reasons.push('cible réseau privée ou locale interdite');
  if ((input.retries ?? 0) > policy.maxRetries) reasons.push('trop de tentatives');
  return { allowed: reasons.length === 0, quarantine: reasons.length > 0, reasons };
}
