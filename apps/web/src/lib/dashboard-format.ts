const SECRET_KEY = /(secret|password|passwd|token|authorization|api[-_]?key|access[-_]?key|private[-_]?key|credential|cookie)/i;
const SAFE_KEYS = /^(keyId|targetKeyId|moduleId|guildId|actorId|requestId|traceId)$/i;

function maskString(value: string): string {
  return value
    .replace(/\bvhp_[A-Za-z0-9._-]+/g, 'vhp_••••••••')
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer ••••••')
    .replace(/(token|secret|password|api[_-]?key)\s*[:=]\s*[^\s,;]+/gi, '$1: ••••••');
}

/** Masque récursivement les secrets avant tout affichage ou copie dans le panel. */
export function maskSecrets(value: unknown, seen = new WeakSet<object>()): unknown {
  if (typeof value === 'string') return maskString(value);
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return '[circular]';
  seen.add(value);
  if (Array.isArray(value)) return value.map((item) => maskSecrets(item, seen));
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    out[key] = isSecretKey(key) ? '••••••' : maskSecrets(item, seen);
  }
  return out;
}

export function isSecretKey(key: string): boolean {
  return !SAFE_KEYS.test(key) && SECRET_KEY.test(key);
}

export function prettySafe(value: unknown): string {
  if (value === undefined) return '—';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(maskSecrets(value), null, 2);
  } catch {
    return String(value);
  }
}
