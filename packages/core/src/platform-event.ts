/** Contrat d'événement unifié : corrélation, source, statut et masquage des secrets. */
export type PlatformEventStatus = 'received' | 'processing' | 'succeeded' | 'failed' | 'denied' | 'skipped';
export type PlatformEventSource = 'bot' | 'web' | 'manager' | 'module' | 'system';

export interface PlatformEventInput {
  id?: string;
  type: string;
  correlationId?: string;
  source?: PlatformEventSource;
  status?: PlatformEventStatus;
  actorId?: string | null;
  target?: string | null;
  guildId?: string | null;
  payload?: Record<string, unknown>;
  error?: string | null;
}

export interface PlatformEvent {
  id: string;
  type: string;
  correlationId: string;
  source: PlatformEventSource;
  status: PlatformEventStatus;
  occurredAt: string;
  actorId: string | null;
  target: string | null;
  guildId: string | null;
  payload: Record<string, unknown>;
  error: string | null;
}

const SENSITIVE_KEY = /(token|secret|password|passwd|api[-_]?key|authorization|cookie|session|credential|private[-_]?key)/i;
const BEARER = /Bearer\s+[A-Za-z0-9._~+\/=-]+/gi;
const INLINE_SECRET = /(token|secret|password|api[-_]?key)\s*[:=]\s*[^\s,;]+/gi;

/** Masque les secrets contenus dans un texte libre (en-tête Bearer, token: ..., etc.). */
export function maskEventText(value: string): string {
  return value.replace(BEARER, 'Bearer ••••••').replace(INLINE_SECRET, '$1: ••••••');
}

/** Masque récursivement un payload : clés sensibles et valeurs textuelles porteuses de secrets. */
export function sanitizePlatformPayload(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return maskEventText(value);
  if (value === null || typeof value !== 'object') return value;
  if (depth > 8) return '[profondeur max]';
  if (Array.isArray(value)) return value.map((item) => sanitizePlatformPayload(item, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    out[key] = SENSITIVE_KEY.test(key) ? '[masqué]' : sanitizePlatformPayload(item, depth + 1);
  }
  return out;
}

export function resolveCorrelationId(correlationId?: string | null, now: number = Date.now()): string {
  const cleaned = (correlationId ?? '').trim();
  if (cleaned) return cleaned.slice(0, 128);
  return 'corr-' + now.toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

export function createPlatformEvent(input: PlatformEventInput, now: number = Date.now()): PlatformEvent {
  const type = input.type.trim();
  if (!type) throw new Error('PlatformEvent : type obligatoire');
  const correlationId = resolveCorrelationId(input.correlationId, now);
  const payloadInput = input.payload && typeof input.payload === 'object' && !Array.isArray(input.payload) ? input.payload : {};
  const payload = sanitizePlatformPayload(payloadInput) as Record<string, unknown>;
  return {
    id: (input.id ?? '').trim() || 'evt-' + correlationId + '-' + now.toString(36),
    type,
    correlationId,
    source: input.source ?? 'system',
    status: input.status ?? 'received',
    occurredAt: new Date(now).toISOString(),
    actorId: input.actorId?.trim() || null,
    target: input.target?.trim() || null,
    guildId: input.guildId?.trim() || null,
    payload,
    error: input.error ? maskEventText(input.error) : null,
  };
}
