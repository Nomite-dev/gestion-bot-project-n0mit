import {
  createAdminAuditEntry,
  createPlatformEvent,
  sanitizePlatformPayload,
  fingerprintAccessKey,
  formatAuditLine,
  redactAuditMetadata,
  revokeAccessKey,
  verifyAccessKey,
  type AccessKeyRecord,
  type AdminAuditEntry,
  type AuditSeverity,
  type PlatformEvent,
} from '@nomite/core';

export type ManagerAction =
  | 'bot.restart'
  | 'bot.stop'
  | 'module.toggle'
  | 'guild.config.update'
  | 'licence.suspend'
  | 'licence.resume'
  | 'key.revoke'
  | 'audit.read'
  | 'extensions.read'
  | 'extension.toggle'
  | 'extension.isolate'
  | 'extension.trial'
  | 'extension.declare'
  | 'extension.validate'
  | 'extension.install'
  | 'extension.uninstall';

export const MANAGER_ACTION_SCOPES: Record<ManagerAction, string> = {
  'bot.restart': 'bots.manage',
  'bot.stop': 'bots.manage',
  'module.toggle': 'modules.manage',
  'guild.config.update': 'guilds.manage',
  'licence.suspend': 'licences.manage',
  'licence.resume': 'licences.manage',
  'key.revoke': 'keys.revoke',
  'audit.read': 'audit.read',
  'extensions.read': 'extensions.manage',
  'extension.toggle': 'extensions.manage',
  'extension.isolate': 'extensions.manage',
  'extension.trial': 'extensions.manage',
  'extension.declare': 'extensions.manage',
  'extension.validate': 'extensions.manage',
  'extension.install': 'extensions.manage',
  'extension.uninstall': 'extensions.manage',
};

export interface ManagerAdminStore {
  keys: Map<string, AccessKeyRecord>;
  audit: AdminAuditEntry[];
  /** Evenements unifies (PlatformEvent) pour rendre chaque mutation observable dans le panneau. */
  events: PlatformEvent[];
}

export function createManagerAdminStore(input: { keys?: AccessKeyRecord[]; audit?: AdminAuditEntry[] } = {}): ManagerAdminStore {
  const keys = new Map<string, AccessKeyRecord>();
  for (const key of input.keys ?? []) keys.set(key.fingerprint, key);
  return { keys, audit: [...(input.audit ?? [])], events: [] };
}

/** Ajoute une clé à partir de la clé brute uniquement en mémoire : seule l'empreinte est conservée. */
export function addManagerAccessKey(
  store: ManagerAdminStore,
  input: { id: string; rawKey: string; scopes: string[]; createdAt?: string; expiresAt?: string | null },
): AccessKeyRecord {
  const record: AccessKeyRecord = {
    id: input.id,
    fingerprint: fingerprintAccessKey(input.rawKey),
    scopes: [...input.scopes],
    createdAt: input.createdAt ?? new Date().toISOString(),
    expiresAt: input.expiresAt ?? null,
    revokedAt: null,
    revokedReason: null,
  };
  store.keys.set(record.fingerprint, record);
  return record;
}

export function parseManagerAdminKeys(raw: string | undefined): AccessKeyRecord[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((record): record is AccessKeyRecord => Boolean(record)
      && typeof record === 'object'
      && typeof (record as AccessKeyRecord).id === 'string'
      && typeof (record as AccessKeyRecord).fingerprint === 'string'
      && Array.isArray((record as AccessKeyRecord).scopes));
  } catch {
    return [];
  }
}

function findKeyById(store: ManagerAdminStore, id: string): AccessKeyRecord | null {
  for (const record of store.keys.values()) if (record.id === id) return record;
  return null;
}

function severityFor(action: ManagerAction): AuditSeverity {
  if (action === 'key.revoke' || action === 'licence.suspend' || action === 'extension.uninstall') return 'critical';
  if (action === 'bot.restart' || action === 'bot.stop') return 'warning';
  return 'info';
}

function audit(store: ManagerAdminStore, actorId: string, action: string, target: string | null, guildId: string | null, metadata: Record<string, unknown>, severity: AuditSeverity, now: number): AdminAuditEntry {
  const entry = createAdminAuditEntry({
    actorId,
    action,
    target,
    guildId,
    severity,
    metadata: sanitizePlatformPayload(redactAuditMetadata(metadata)) as Record<string, unknown>,
  }, now);
  store.audit.push(entry);
  return entry;
}

export interface ManagerAdminActionInput {
  rawKey: string;
  correlationId?: string;
  actorId?: string;
  action: ManagerAction;
  target?: string | null;
  guildId?: string | null;
  metadata?: Record<string, unknown>;
  now?: number;
}

export type ManagerAdminActionResult =
  | { ok: true; entry: AdminAuditEntry; line: string; result: Record<string, unknown>; event: PlatformEvent }
  | { ok: false; status: number; error: string; reason?: string; missing?: string[] };

export function performManagerAdminAction(store: ManagerAdminStore, input: ManagerAdminActionInput): ManagerAdminActionResult {
  const now = input.now ?? Date.now();
  const required = MANAGER_ACTION_SCOPES[input.action];
  if (!required) return { ok: false, status: 400, error: 'action manager inconnue' };
  const rawKey = input.rawKey.trim();
  if (!rawKey) return { ok: false, status: 401, error: 'clé manager absente' };

  const record = store.keys.get(fingerprintAccessKey(rawKey));
  const verification = verifyAccessKey(record, rawKey, [required], now);
  if (!verification.ok) {
    const actorId = record?.id ?? (input.actorId?.trim() || 'inconnu');
    audit(store, actorId, input.action, input.target ?? null, input.guildId ?? null, {
      outcome: 'refusé',
      reason: verification.reason,
      missing: verification.missing ?? [],
    }, 'warning', now);
    const status = verification.reason === 'permission manquante' ? 403 : 401;
    const denied = createPlatformEvent({
      type: 'admin.' + input.action,
      correlationId: input.correlationId,
      source: 'manager',
      status: 'denied',
      actorId,
      target: input.target ?? null,
      guildId: input.guildId ?? null,
      payload: { ...(input.metadata ?? {}), reason: verification.reason, missing: verification.missing ?? [] },
      error: verification.reason,
    }, now);
    store.events.push(denied);
    return { ok: false, status, error: 'action manager refusée', reason: verification.reason, missing: verification.missing };
  }

  const actorId = input.actorId?.trim() || verification.keyId;
  let result: Record<string, unknown> = { action: input.action };
  if (input.action === 'key.revoke') {
    const targetId = input.target?.trim();
    if (!targetId) return { ok: false, status: 400, error: 'clé cible obligatoire' };
    const target = findKeyById(store, targetId);
    if (!target) return { ok: false, status: 404, error: 'clé cible introuvable' };
    const reason = typeof input.metadata?.reason === 'string' ? input.metadata.reason : 'révocation administrateur';
    const revoked = revokeAccessKey(target, reason, new Date(now));
    store.keys.set(revoked.fingerprint, revoked);
    result = { keyId: revoked.id, revokedAt: revoked.revokedAt, reason: revoked.revokedReason };
  }

  if (input.action.startsWith('extension.')) {
    const extensionId = input.target?.trim();
    if (!extensionId) return { ok: false, status: 400, error: 'extension cible obligatoire' };
    const states: Record<string, string> = { 'extension.declare': 'declared', 'extension.validate': 'authorized', 'extension.install': 'installed', 'extension.toggle': 'toggled', 'extension.isolate': 'isolated', 'extension.trial': 'trial_started', 'extension.uninstall': 'removed' };
    result = { extensionId, state: states[input.action] ?? 'updated', guildId: input.guildId ?? null, changedAt: new Date(now).toISOString() };
  }

  if (input.action === 'licence.suspend' || input.action === 'licence.resume') {
    const licenceId = input.target?.trim();
    if (!licenceId) return { ok: false, status: 400, error: 'licence cible obligatoire' };
    const suspended = input.action === 'licence.suspend';
    const reason = typeof input.metadata?.reason === 'string' && input.metadata.reason.trim()
      ? input.metadata.reason.trim()
      : suspended ? 'suspension administrateur' : 'réactivation administrateur';
    result = { licenceId, state: suspended ? 'SUSPENDED' : 'ACTIVE', reason, changedAt: new Date(now).toISOString() };
  }

  const baseMetadata = { ...(input.metadata ?? {}), targetKeyId: input.action === 'key.revoke' ? input.target ?? null : undefined, result };
  const entry = audit(store, actorId, input.action, input.target ?? null, input.guildId ?? null, baseMetadata, severityFor(input.action), now);
  const event = createPlatformEvent({
    type: 'admin.' + input.action,
    correlationId: input.correlationId,
    source: 'manager',
    status: 'succeeded',
    actorId,
    target: input.target ?? null,
    guildId: input.guildId ?? null,
    payload: { metadata: baseMetadata, result },
  }, now);
  store.events.push(event);
  return { ok: true, entry, line: formatAuditLine(entry), result, event };
}

export type ManagerScopeAuthResult =
  | { ok: true; keyId: string }
  | { ok: false; status: number; error: string; reason?: string; missing?: string[] };

/** Contrôle owner/manager par scope, sans écrire d'audit (lecture ou pré-contrôle). */
export function authorizeManagerScope(store: ManagerAdminStore, rawKey: string, scope: string, now: number = Date.now()): ManagerScopeAuthResult {
  const cleaned = rawKey.trim();
  if (!cleaned) return { ok: false, status: 401, error: 'clé manager absente' };
  const record = store.keys.get(fingerprintAccessKey(cleaned));
  const verification = verifyAccessKey(record, cleaned, [scope], now);
  if (!verification.ok) return { ok: false, status: verification.reason === 'permission manquante' ? 403 : 401, error: 'permission extensions requise', reason: verification.reason, ...(verification.missing ? { missing: verification.missing } : {}) };
  return { ok: true, keyId: verification.keyId };
}

export type ManagerAuditListResult =
  | { ok: true; entries: AdminAuditEntry[]; events: PlatformEvent[] }
  | { ok: false; status: number; error: string; reason?: string };

export function listManagerAudit(store: ManagerAdminStore, rawKey: string, limit: number = 50, now: number = Date.now()): ManagerAuditListResult {
  const cleaned = rawKey.trim();
  if (!cleaned) return { ok: false, status: 401, error: 'clé manager absente' };
  const record = store.keys.get(fingerprintAccessKey(cleaned));
  const verification = verifyAccessKey(record, cleaned, [MANAGER_ACTION_SCOPES['audit.read']], now);
  if (!verification.ok) {
    return { ok: false, status: verification.reason === 'permission manquante' ? 403 : 401, error: 'lecture audit refusée', reason: verification.reason };
  }
  const bounded = Math.max(1, Math.min(200, Math.floor(Number.isFinite(limit) ? limit : 50)));
  const entries = store.audit.slice(-bounded).reverse();
  const events = store.events.slice(-bounded).reverse();
  return { ok: true, entries, events };
}
