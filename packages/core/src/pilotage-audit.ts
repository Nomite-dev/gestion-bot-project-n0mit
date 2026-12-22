/**
 * V2-81 - Contrat de pilotage unifie et d'auditabilite des actions client.
 * Module pur, sans base ni Discord : agrege moduleHealth, cacheHealth et le statut
 * de configuration par module avec bornage strict et masquage des secrets.
 */
import { redactAuditMetadata } from './audit';
import { redactSecrets } from './observability';
import {
  fingerprintAccessKey,
  hasPermission,
  verifyAccessKey,
  type AccessKeyRecord,
} from './security';

export const PILOTAGE_LIMITS = {
  maxModules: 64,
  maxCaches: 10,
  maxAlerts: 8,
  maxAuditEntries: 200,
  maxAuditRead: 50,
  maxAuditScan: 500,
  maxText: 160,
  maxId: 80,
  maxMetadataKeys: 12,
  maxMetadataDepth: 3,
  maxMetadataArray: 8,
  maxCounter: 1_000_000_000,
} as const;

export type PilotageRole = 'owner' | 'admin' | 'moderator' | 'viewer' | 'anonymous';
export type PilotageAction = 'pilotage.read' | 'pilotage.audit.read' | 'pilotage.module.toggle' | 'pilotage.config.update';
export type PilotageConfigStatus = 'configured' | 'partial' | 'unconfigured' | 'disabled' | 'unknown';
export type PilotageModuleHealthStatus = 'ok' | 'degraded' | 'cut' | 'unknown';

export const PILOTAGE_ACTIONS: readonly PilotageAction[] = [
  'pilotage.read',
  'pilotage.audit.read',
  'pilotage.module.toggle',
  'pilotage.config.update',
];

export const PILOTAGE_ROLE_GRANTS: Record<PilotageRole, readonly string[]> = {
  owner: ['pilotage.*'],
  admin: ['pilotage.read', 'pilotage.audit.read', 'pilotage.module.toggle', 'pilotage.config.update'],
  moderator: ['pilotage.read', 'pilotage.audit.read'],
  viewer: ['pilotage.read'],
  anonymous: [],
};

export const PILOTAGE_ACTION_SCOPES: Record<PilotageAction, string> = {
  'pilotage.read': 'audit.read',
  'pilotage.audit.read': 'audit.read',
  'pilotage.module.toggle': 'modules.manage',
  'pilotage.config.update': 'guilds.manage',
};

export interface PilotageActorFacts {
  userId?: unknown;
  guildOwnerId?: unknown;
  botOwnerId?: unknown;
  hasManageGuild?: boolean;
  panelAdmin?: boolean;
  scopes?: unknown;
  roleHint?: unknown;
}

export interface PilotageActor {
  id: string;
  role: PilotageRole;
  granted: string[];
  via: 'discord' | 'panel' | 'none';
}

export interface PilotageAccessDecision {
  ok: boolean;
  status: 200 | 401 | 403;
  role: PilotageRole;
  actorId: string;
  action: PilotageAction | null;
  reason: string;
  missing: string[];
}

export interface PilotageCacheEntry {
  name: string;
  entries: number;
  maxEntries: number;
  utilization: number;
}

export interface PilotageModuleEntry {
  id: string;
  version: string | null;
  enabled: boolean;
  cut: boolean;
  configStatus: PilotageConfigStatus;
  configuredItems: number;
  requiredItems: number;
  healthStatus: PilotageModuleHealthStatus;
  executions: number;
  faultsRecent: number;
  lastFaultAgeSec: number | null;
}

export interface PilotageAuditSummary {
  tracked: number;
  denied: number;
  lastAt: string | null;
}

export interface PilotageAuditReport {
  ok: boolean;
  status: 'ok' | 'degraded';
  generatedAt: string;
  version: string | null;
  revision: string | null;
  moduleHealth: {
    ok: boolean;
    status: 'ok' | 'degraded' | 'unknown';
    modules: number;
    cut: number;
    faultsRecent: number;
    alerts: string[];
  };
  cacheHealth: {
    ok: boolean;
    caches: number;
    entries: number;
    maxEntries: number;
    hits: number;
    misses: number;
    evictions: number;
    top: PilotageCacheEntry[];
  };
  modules: PilotageModuleEntry[];
  totals: {
    modules: number;
    configured: number;
    partial: number;
    unconfigured: number;
    disabled: number;
    unknown: number;
    cut: number;
  };
  audit: PilotageAuditSummary;
  unavailable: string[];
  alerts: string[];
}

export interface PilotageAuditEntry {
  id: string;
  at: string;
  actorId: string;
  actorRole: PilotageRole;
  action: string;
  target: string | null;
  guildId: string | null;
  source: string;
  outcome: string;
  detail: string | null;
  metadata: Record<string, unknown>;
}

export interface PilotageAuditEntryInput {
  actorId?: unknown;
  actorRole?: unknown;
  action?: unknown;
  target?: unknown;
  guildId?: unknown;
  source?: unknown;
  outcome?: unknown;
  detail?: unknown;
  metadata?: unknown;
  at?: unknown;
}

export interface PilotageAuditSources {
  moduleHealth?: unknown;
  cacheHealth?: unknown;
  modules?: unknown;
  configuration?: unknown;
  audit?: unknown;
  version?: unknown;
  revision?: unknown;
  generatedAt?: unknown;
}

const SECRET_TEXT = /(secret|password|passwd|api[_-]?key|bearer|token|vhp_|ghp_|github_pat_|nt-[0-9a-f]{4})/i;
const VALID_CONFIG_STATUS: readonly PilotageConfigStatus[] = ['configured', 'partial', 'unconfigured', 'disabled', 'unknown'];
const VALID_HEALTH_STATUS: readonly PilotageModuleHealthStatus[] = ['ok', 'degraded', 'cut', 'unknown'];
const VALID_ROLES: readonly PilotageRole[] = ['owner', 'admin', 'moderator', 'viewer', 'anonymous'];
const VALID_OUTCOMES = new Set(['success', 'succeeded', 'allowed', 'denied', 'failed', 'error', 'info']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function toBoundedInt(value: unknown, max: number = PILOTAGE_LIMITS.maxCounter): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : 0;
  return Math.max(0, Math.min(max, n));
}

function toBoundedFloat(value: unknown, max: number = 1): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return Math.max(0, Math.min(max, n));
}

function toBool(value: unknown, fallback: boolean = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function safeText(value: unknown, max: number = PILOTAGE_LIMITS.maxText): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = redactSecrets(value.trim());
  return cleaned ? cleaned.slice(0, max) : null;
}

function safeId(value: unknown, fallback: string = 'masque'): string | null {
  if (typeof value !== 'string') return null;
  const raw = value.trim().toLowerCase();
  if (!raw) return null;
  if (SECRET_TEXT.test(raw)) return fallback;
  const cleaned = raw.replace(/[^a-z0-9:._-]+/g, '-').replace(/-+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, PILOTAGE_LIMITS.maxId);
  return cleaned || null;
}

function safeActorId(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(Math.max(0, Math.floor(value))).slice(0, PILOTAGE_LIMITS.maxId);
  if (typeof value !== 'string') return 'inconnu';
  const raw = value.trim();
  if (!raw) return 'inconnu';
  if (SECRET_TEXT.test(raw)) return 'acteur-masque';
  const cleaned = redactSecrets(raw).replace(/[^A-Za-z0-9:._@-]+/g, '-').slice(0, PILOTAGE_LIMITS.maxId);
  return cleaned || 'inconnu';
}

function safeIsoDate(value: unknown, fallback: number = Date.now()): string {
  if (typeof value === 'number' && Number.isFinite(value)) return new Date(Math.max(0, value)).toISOString();
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value.trim());
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  }
  return new Date(fallback).toISOString();
}

function safeRole(value: unknown, fallback: PilotageRole = 'anonymous'): PilotageRole {
  return typeof value === 'string' && (VALID_ROLES as readonly string[]).includes(value) ? value as PilotageRole : fallback;
}

function normalizeActionName(value: unknown): string {
  if (typeof value !== 'string') return 'action.inconnue';
  const raw = value.trim().toLowerCase();
  if (!raw) return 'action.inconnue';
  if (SECRET_TEXT.test(raw)) return 'action.masquee';
  const cleaned = raw.replace(/[^a-z0-9:._-]+/g, '.').replace(/\.+/g, '.').replace(/^[.]+|[.]+$/g, '').slice(0, PILOTAGE_LIMITS.maxId);
  return cleaned || 'action.inconnue';
}

function normalizeOutcome(value: unknown): string {
  if (typeof value !== 'string') return 'info';
  const cleaned = value.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '');
  return VALID_OUTCOMES.has(cleaned) ? cleaned : 'info';
}

function normalizeSource(value: unknown): string {
  if (typeof value !== 'string') return 'system';
  const cleaned = value.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '');
  if (!cleaned) return 'system';
  if (SECRET_TEXT.test(cleaned)) return 'system';
  return cleaned.slice(0, 32);
}

function boundMetadataValue(value: unknown, depth: number = 0): unknown {
  if (depth > PILOTAGE_LIMITS.maxMetadataDepth) return '[profondeur max]';
  if (typeof value === 'string') return redactSecrets(value).slice(0, PILOTAGE_LIMITS.maxText);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 0;
    return Math.max(-PILOTAGE_LIMITS.maxCounter, Math.min(PILOTAGE_LIMITS.maxCounter, value));
  }
  if (typeof value === 'boolean' || value === null) return value;
  if (Array.isArray(value)) return value.slice(0, PILOTAGE_LIMITS.maxMetadataArray).map((item) => boundMetadataValue(item, depth + 1));
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    let count = 0;
    for (const [key, item] of Object.entries(value)) {
      if (count >= PILOTAGE_LIMITS.maxMetadataKeys) break;
      const safeKey = key.trim().slice(0, 48);
      if (!safeKey) continue;
      out[safeKey] = boundMetadataValue(item, depth + 1);
      count += 1;
    }
    return out;
  }
  return String(value).slice(0, PILOTAGE_LIMITS.maxText);
}

function boundMetadata(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) return {};
  return boundMetadataValue(redactAuditMetadata(value), 0) as Record<string, unknown>;
}

export function resolvePilotageActor(facts: PilotageActorFacts = {}): PilotageActor {
  const rawId = typeof facts.userId === 'string' ? facts.userId.trim() : typeof facts.userId === 'number' ? String(facts.userId) : '';
  const id = rawId ? safeActorId(rawId) : '';
  if (facts.panelAdmin === true) {
    return { id: id || 'panel-admin', role: 'owner', granted: [...PILOTAGE_ROLE_GRANTS.owner], via: 'panel' };
  }
  const scopes = Array.isArray(facts.scopes)
    ? facts.scopes.filter((scope): scope is string => typeof scope === 'string' && scope.trim().length > 0).slice(0, 32)
    : [];
  if (scopes.length > 0) {
    const granted: string[] = [];
    if (hasPermission(scopes, 'audit.read')) granted.push('pilotage.read', 'pilotage.audit.read');
    if (hasPermission(scopes, 'modules.manage')) granted.push('pilotage.module.toggle');
    if (hasPermission(scopes, 'guilds.manage')) granted.push('pilotage.config.update');
    if (hasPermission(scopes, '*')) granted.splice(0, granted.length, 'pilotage.*');
    const role: PilotageRole = granted.includes('pilotage.*')
      ? 'owner'
      : (granted.includes('pilotage.module.toggle') || granted.includes('pilotage.config.update')
        ? 'admin'
        : (granted.includes('pilotage.audit.read') ? 'moderator' : (granted.includes('pilotage.read') ? 'viewer' : 'anonymous')));
    return { id: id || 'panel-key', role, granted, via: 'panel' };
  }
  const guildOwnerId = typeof facts.guildOwnerId === 'string' || typeof facts.guildOwnerId === 'number' ? String(facts.guildOwnerId).trim() : '';
  const botOwnerId = typeof facts.botOwnerId === 'string' || typeof facts.botOwnerId === 'number' ? String(facts.botOwnerId).trim() : '';
  if (id && ((guildOwnerId && rawId === guildOwnerId) || (botOwnerId && rawId === botOwnerId))) {
    return { id, role: 'owner', granted: [...PILOTAGE_ROLE_GRANTS.owner], via: 'discord' };
  }
  if (facts.hasManageGuild === true && id) {
    return { id, role: 'admin', granted: [...PILOTAGE_ROLE_GRANTS.admin], via: 'discord' };
  }
  const hint = typeof facts.roleHint === 'string' ? safeRole(facts.roleHint, 'anonymous') : 'anonymous';
  if (id && (hint === 'moderator' || hint === 'viewer')) {
    return { id, role: hint, granted: [...PILOTAGE_ROLE_GRANTS[hint]], via: 'discord' };
  }
  return { id: id || 'anonyme', role: 'anonymous', granted: [], via: 'none' };
}

export function authorizePilotageAction(actor: PilotageActor, action: PilotageAction): PilotageAccessDecision {
  const valid = PILOTAGE_ACTIONS.includes(action);
  if (!valid) {
    return { ok: false, status: 403, role: actor.role, actorId: actor.id, action: null, reason: 'action inconnue', missing: [] };
  }
  if (!actor.id || actor.role === 'anonymous') {
    return { ok: false, status: 401, role: actor.role, actorId: actor.id || 'anonyme', action, reason: 'authentification requise', missing: [] };
  }
  if (!hasPermission(actor.granted, action)) {
    return { ok: false, status: 403, role: actor.role, actorId: actor.id, action, reason: 'permission manquante', missing: [action] };
  }
  return { ok: true, status: 200, role: actor.role, actorId: actor.id, action, reason: 'autorise', missing: [] };
}

export function authorizePilotageKey(
  records: readonly AccessKeyRecord[] | null | undefined,
  rawKey: string,
  action: PilotageAction,
  now: number = Date.now(),
): PilotageAccessDecision {
  const scope = PILOTAGE_ACTION_SCOPES[action];
  if (!scope) {
    return { ok: false, status: 403, role: 'anonymous', actorId: 'inconnu', action: null, reason: 'action inconnue', missing: [] };
  }
  const raw = typeof rawKey === 'string' ? rawKey.trim() : '';
  if (!raw) {
    return { ok: false, status: 401, role: 'anonymous', actorId: 'inconnu', action, reason: 'cle absente', missing: [] };
  }
  let record: AccessKeyRecord | undefined;
  try {
    const fp = fingerprintAccessKey(raw);
    record = (records ?? []).slice(0, 200).find((item) => item && item.fingerprint === fp);
  } catch {
    record = undefined;
  }
  const verification = verifyAccessKey(record, raw, [scope], now);
  if (!verification.ok) {
    const status = verification.reason === 'permission manquante' ? 403 : 401;
    const role: PilotageRole = record ? resolvePilotageActor({ scopes: record.scopes }).role : 'anonymous';
    return {
      ok: false,
      status,
      role,
      actorId: record?.id ?? 'inconnu',
      action,
      reason: verification.reason,
      missing: verification.reason === 'permission manquante' ? [action] : [],
    };
  }
  const actor = resolvePilotageActor({ userId: verification.keyId, scopes: record?.scopes ?? [] });
  return authorizePilotageAction(actor, action);
}

export class PilotageAuditTrail {
  private readonly entries: PilotageAuditEntry[] = [];
  private readonly capacity: number;
  private readonly now: () => number;
  private seq = 0;

  constructor(options: { maxEntries?: number; now?: () => number } = {}) {
    this.capacity = Math.max(1, Math.min(PILOTAGE_LIMITS.maxAuditEntries, Math.floor(Number.isFinite(options.maxEntries) ? Number(options.maxEntries) : PILOTAGE_LIMITS.maxAuditEntries)));
    this.now = options.now ?? (() => Date.now());
  }

  record(input: PilotageAuditEntryInput = {}): PilotageAuditEntry {
    const timestamp = this.now();
    const at = safeIsoDate(input.at, timestamp);
    const entry: PilotageAuditEntry = {
      id: 'pa-' + timestamp.toString(36) + '-' + (this.seq++).toString(36),
      at,
      actorId: safeActorId(input.actorId),
      actorRole: safeRole(input.actorRole, 'viewer'),
      action: normalizeActionName(input.action),
      target: safeText(input.target, 120),
      guildId: safeText(input.guildId, PILOTAGE_LIMITS.maxId),
      source: normalizeSource(input.source),
      outcome: normalizeOutcome(input.outcome),
      detail: safeText(input.detail, PILOTAGE_LIMITS.maxText),
      metadata: boundMetadata(input.metadata),
    };
    this.entries.push(entry);
    if (this.entries.length > this.capacity) this.entries.splice(0, this.entries.length - this.capacity);
    return entry;
  }

  list(limit: number = 20): PilotageAuditEntry[] {
    const max = Math.max(1, Math.min(PILOTAGE_LIMITS.maxAuditRead, Math.floor(Number.isFinite(limit) ? limit : 20)));
    return this.entries.slice(-max).reverse().map((entry) => ({ ...entry, metadata: boundMetadata(entry.metadata) }));
  }

  summary(): PilotageAuditSummary {
    let denied = 0;
    for (const entry of this.entries) if (entry.outcome === 'denied') denied += 1;
    return {
      tracked: this.entries.length,
      denied,
      lastAt: this.entries.length ? this.entries[this.entries.length - 1]!.at : null,
    };
  }

  clear(): void {
    this.entries.splice(0, this.entries.length);
  }
}


export function buildPilotageAuditList(raw: unknown, limit: number = 20): PilotageAuditEntry[] {
  const max = Math.max(1, Math.min(PILOTAGE_LIMITS.maxAuditRead, Math.floor(Number.isFinite(limit) ? limit : 20)));
  const rows = Array.isArray(raw) ? raw : (isRecord(raw) && Array.isArray(raw.entries) ? raw.entries : []);
  const trail = new PilotageAuditTrail({ maxEntries: Math.min(PILOTAGE_LIMITS.maxAuditEntries, Math.max(max * 2, 20)) });
  const seen = new Set<string>();
  const out: PilotageAuditEntry[] = [];
  const now = Date.now();
  for (const item of rows.slice(0, PILOTAGE_LIMITS.maxAuditScan)) {
    if (!isRecord(item)) continue;
    const candidate = item as Record<string, unknown>;
    const entry = trail.record({
      actorId: candidate.actorId ?? candidate.actor,
      actorRole: candidate.actorRole ?? candidate.role,
      action: candidate.action ?? candidate.type,
      target: candidate.target,
      guildId: candidate.guildId ?? candidate.guild,
      source: candidate.source,
      outcome: candidate.outcome ?? candidate.status,
      detail: candidate.detail ?? candidate.command ?? candidate.error,
      metadata: candidate.metadata ?? candidate.payload,
      at: candidate.at ?? candidate.createdAt ?? candidate.occurredAt ?? now,
    });
    const key = [entry.actorId, entry.action, entry.target ?? '', entry.guildId ?? '', entry.detail ?? '', entry.outcome].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(entry);
  }
  return out
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, max)
    .map((entry) => ({ ...entry, metadata: boundMetadata(entry.metadata) }));
}

function readSource(source: unknown): { ok: boolean; value: unknown } {
  try {
    return { ok: true, value: typeof source === 'function' ? (source as () => unknown)() : source };
  } catch {
    return { ok: false, value: null };
  }
}

function parseModuleHealth(raw: unknown, unavailable: string[]): {
  ok: boolean;
  status: 'ok' | 'degraded' | 'unknown';
  modules: number;
  cut: number;
  faultsRecent: number;
  alerts: string[];
  entries: Map<string, { cut: boolean; status: PilotageModuleHealthStatus; executions: number; faultsRecent: number; lastFaultAgeSec: number | null }>;
} {
  const entries = new Map<string, { cut: boolean; status: PilotageModuleHealthStatus; executions: number; faultsRecent: number; lastFaultAgeSec: number | null }>();
  if (raw === undefined || raw === null) {
    unavailable.push('moduleHealth');
    return { ok: false, status: 'unknown', modules: 0, cut: 0, faultsRecent: 0, alerts: ['sante des modules indisponible'], entries };
  }
  const source = Array.isArray(raw) ? { modules: raw } : raw;
  if (!isRecord(source)) {
    if (!unavailable.includes('moduleHealth')) unavailable.push('moduleHealth');
    return { ok: false, status: 'unknown', modules: 0, cut: 0, faultsRecent: 0, alerts: ['sante des modules invalide'], entries };
  }
  const rawModules = Array.isArray(source.modules) ? source.modules : [];
  for (const item of rawModules.slice(0, PILOTAGE_LIMITS.maxModules)) {
    if (!isRecord(item)) continue;
    const id = safeId(item.id ?? item.moduleId, 'module-masque');
    if (!id) continue;
    const cut = item.cut === true || item.status === 'cut';
    const statusRaw = typeof item.status === 'string' && (VALID_HEALTH_STATUS as readonly string[]).includes(item.status) ? item.status as PilotageModuleHealthStatus : (cut ? 'cut' : 'ok');
    const lastFaultAgeSec = item.lastFaultAgeSec === null || item.lastFaultAgeSec === undefined ? null : toBoundedInt(item.lastFaultAgeSec, 31_536_000);
    entries.set(id, {
      cut,
      status: statusRaw,
      executions: toBoundedInt(item.executions),
      faultsRecent: toBoundedInt(item.faultsRecent ?? item.faults),
      lastFaultAgeSec,
    });
  }
  const alertsRaw = Array.isArray(source.alerts) ? source.alerts : [];
  const alerts: string[] = [];
  for (const alert of alertsRaw.slice(0, PILOTAGE_LIMITS.maxAlerts)) {
    const text = safeText(alert, PILOTAGE_LIMITS.maxText);
    if (text && !alerts.includes(text)) alerts.push(text);
  }
  const cutFromEntries = [...entries.values()].filter((entry) => entry.cut).length;
  const totals = isRecord(source.totals) ? source.totals : {};
  const cut = Math.max(toBoundedInt(totals.cut ?? source.cut), cutFromEntries);
  const faultsRecent = Math.max(toBoundedInt(totals.faultsRecent ?? source.faultsRecent), [...entries.values()].reduce((sum, entry) => sum + entry.faultsRecent, 0));
  const modules = Math.max(toBoundedInt(totals.modules ?? source.modules), entries.size);
  const status = source.status === 'degraded' || cut > 0 || faultsRecent > 0 || alerts.length > 0
    ? 'degraded'
    : (source.status === 'unknown' ? 'unknown' : 'ok');
  const ok = source.ok === true || (source.ok === undefined && status === 'ok');
  return { ok, status, modules: Math.min(modules, PILOTAGE_LIMITS.maxCounter), cut, faultsRecent, alerts, entries };
}

function parseCacheHealth(raw: unknown, unavailable: string[]): PilotageAuditReport['cacheHealth'] {
  const empty = { ok: false, caches: 0, entries: 0, maxEntries: 0, hits: 0, misses: 0, evictions: 0, top: [] as PilotageCacheEntry[] };
  if (raw === undefined || raw === null) {
    if (!unavailable.includes('cacheHealth')) unavailable.push('cacheHealth');
    return empty;
  }
  if (!isRecord(raw)) {
    if (!unavailable.includes('cacheHealth')) unavailable.push('cacheHealth');
    return empty;
  }
  const totals = isRecord(raw.totals) ? raw.totals : {};
  const rawTop = Array.isArray(raw.items) ? raw.items : (Array.isArray(raw.top) ? raw.top : []);
  const top: PilotageCacheEntry[] = [];
  for (const item of rawTop.slice(0, PILOTAGE_LIMITS.maxCaches)) {
    if (!isRecord(item)) continue;
    const name = safeId(item.name, 'cache-masque');
    if (!name) continue;
    const maxEntries = Math.max(1, toBoundedInt(item.maxEntries, 100_000));
    const entries = Math.min(toBoundedInt(item.entries, 100_000), 100_000);
    top.push({
      name,
      entries,
      maxEntries,
      utilization: toBoundedFloat(item.utilization, 1) || Math.min(1, entries / maxEntries),
    });
  }
  return {
    ok: toBool(raw.ok, false),
    caches: toBoundedInt(raw.caches ?? raw.count),
    entries: Math.max(toBoundedInt(totals.entries ?? raw.entries), top.reduce((sum, item) => sum + item.entries, 0)),
    maxEntries: Math.max(toBoundedInt(totals.maxEntries ?? raw.maxEntries, 100_000), top.reduce((sum, item) => sum + item.maxEntries, 0)),
    hits: toBoundedInt(totals.hits ?? raw.hits),
    misses: toBoundedInt(totals.misses ?? raw.misses),
    evictions: toBoundedInt(totals.evictions ?? raw.evictions),
    top,
  };
}

interface ConfigEntry {
  id: string;
  version: string | null;
  enabled: boolean | null;
  cut: boolean | null;
  configStatus: PilotageConfigStatus | null;
  configuredItems: number;
  requiredItems: number;
  healthStatus: PilotageModuleHealthStatus | null;
  executions: number;
  faultsRecent: number;
  lastFaultAgeSec: number | null;
}

function parseConfiguration(raw: unknown): Map<string, ConfigEntry> {
  const out = new Map<string, ConfigEntry>();
  const rows: unknown[] = Array.isArray(raw)
    ? raw
    : (isRecord(raw) && Array.isArray(raw.modules) ? raw.modules : []);
  for (const item of rows.slice(0, PILOTAGE_LIMITS.maxModules)) {
    if (!isRecord(item)) continue;
    const id = safeId(item.id ?? item.moduleId ?? item.name, 'module-masque');
    if (!id) continue;
    const enabled = typeof item.enabled === 'boolean' ? item.enabled : null;
    const cut = typeof item.cut === 'boolean' ? item.cut : null;
    const configRaw = typeof item.configStatus === 'string' && (VALID_CONFIG_STATUS as readonly string[]).includes(item.configStatus) ? item.configStatus as PilotageConfigStatus : null;
    const healthRaw = typeof item.healthStatus === 'string' && (VALID_HEALTH_STATUS as readonly string[]).includes(item.healthStatus)
      ? item.healthStatus as PilotageModuleHealthStatus
      : (typeof item.health === 'string' && (VALID_HEALTH_STATUS as readonly string[]).includes(item.health) ? item.health as PilotageModuleHealthStatus : null);
    const version = safeText(item.version, 40);
    const configuredItems = toBoundedInt(item.configuredItems ?? item.configuredCount, 1000);
    const requiredItems = toBoundedInt(item.requiredItems ?? item.requiredCount, 1000);
    const lastFaultAgeSec = item.lastFaultAgeSec === null || item.lastFaultAgeSec === undefined ? null : toBoundedInt(item.lastFaultAgeSec, 31_536_000);
    out.set(id, {
      id,
      version,
      enabled,
      cut,
      configStatus: configRaw,
      configuredItems,
      requiredItems,
      healthStatus: healthRaw,
      executions: toBoundedInt(item.executions),
      faultsRecent: toBoundedInt(item.faultsRecent),
      lastFaultAgeSec,
    });
  }
  return out;
}

function deriveConfigStatus(entry: ConfigEntry, enabled: boolean, cut: boolean): PilotageConfigStatus {
  if (enabled === false || cut) return 'disabled';
  if (entry.configStatus) return entry.configStatus;
  if (entry.requiredItems > 0) {
    if (entry.configuredItems >= entry.requiredItems) return 'configured';
    if (entry.configuredItems > 0) return 'partial';
    return 'unconfigured';
  }
  if (entry.configuredItems > 0) return 'configured';
  if (entry.enabled === true) return 'configured';
  return 'unknown';
}

function parseAuditSummary(raw: unknown): PilotageAuditSummary {
  if (Array.isArray(raw)) {
    const rows = raw.slice(0, PILOTAGE_LIMITS.maxAuditScan);
    let denied = 0;
    let lastAt: string | null = null;
    for (const item of rows) {
      if (!isRecord(item)) continue;
      const outcome = normalizeOutcome(item.outcome ?? item.status);
      if (outcome === 'denied') denied += 1;
      const at = safeText(item.at ?? item.createdAt ?? item.occurredAt, 40);
      if (at) {
        const parsed = Date.parse(at);
        if (Number.isFinite(parsed) && (!lastAt || parsed > Date.parse(lastAt))) lastAt = new Date(parsed).toISOString();
      }
    }
    return { tracked: rows.length, denied, lastAt };
  }
  if (!isRecord(raw)) return { tracked: 0, denied: 0, lastAt: null };
  const lastRaw = raw.lastAt;
  const lastAt = typeof lastRaw === 'string' && Number.isFinite(Date.parse(lastRaw)) ? new Date(Date.parse(lastRaw)).toISOString() : null;
  return {
    tracked: toBoundedInt(raw.tracked ?? raw.entries ?? raw.count, PILOTAGE_LIMITS.maxCounter),
    denied: toBoundedInt(raw.denied, PILOTAGE_LIMITS.maxCounter),
    lastAt,
  };
}

function fallbackReport(now: number = Date.now()): PilotageAuditReport {
  return {
    ok: false,
    status: 'degraded',
    generatedAt: new Date(now).toISOString(),
    version: null,
    revision: null,
    moduleHealth: { ok: false, status: 'unknown', modules: 0, cut: 0, faultsRecent: 0, alerts: ['sante des modules indisponible'] },
    cacheHealth: { ok: false, caches: 0, entries: 0, maxEntries: 0, hits: 0, misses: 0, evictions: 0, top: [] },
    modules: [],
    totals: { modules: 0, configured: 0, partial: 0, unconfigured: 0, disabled: 0, unknown: 0, cut: 0 },
    audit: { tracked: 0, denied: 0, lastAt: null },
    unavailable: ['moduleHealth', 'cacheHealth'],
    alerts: ['contrat pilotage indisponible'],
  };
}

export function buildPilotageAuditReport(sources: PilotageAuditSources = {}): PilotageAuditReport {
  try {
    if (!isRecord(sources)) return fallbackReport();
    const now = Date.now();
    const unavailable: string[] = [];
    const moduleSource = readSource(sources.moduleHealth);
    const parsedModuleHealth = parseModuleHealth(moduleSource.ok ? moduleSource.value : undefined, unavailable);
    if (!moduleSource.ok && parsedModuleHealth.alerts.length === 0) parsedModuleHealth.alerts.push('sante des modules indisponible');
    const cacheSource = readSource(sources.cacheHealth);
    const parsedCache = parseCacheHealth(cacheSource.ok ? cacheSource.value : undefined, unavailable);
    const configSource = readSource(sources.configuration);
    const configEntries = configSource.ok ? parseConfiguration(configSource.value) : new Map<string, ConfigEntry>();
    if (!configSource.ok && !unavailable.includes('configuration')) unavailable.push('configuration');
    const modulesSource = readSource(sources.modules);
    const healthList = new Map<string, { version: string | null; cut: boolean }>();
    if (modulesSource.ok && Array.isArray(modulesSource.value)) {
      for (const item of modulesSource.value.slice(0, PILOTAGE_LIMITS.maxModules)) {
        if (!isRecord(item)) continue;
        const id = safeId(item.id ?? item.moduleId, 'module-masque');
        if (!id) continue;
        healthList.set(id, { version: safeText(item.version, 40), cut: item.cut === true });
      }
    }
    const ids = new Set<string>([...parsedModuleHealth.entries.keys(), ...configEntries.keys(), ...healthList.keys()]);
    const modules: PilotageModuleEntry[] = [];
    for (const id of [...ids].sort().slice(0, PILOTAGE_LIMITS.maxModules)) {
      const hm = parsedModuleHealth.entries.get(id);
      const cfg = configEntries.get(id);
      const hl = healthList.get(id);
      const cut = cfg?.cut ?? hl?.cut ?? hm?.cut ?? false;
      const enabled = cfg?.enabled ?? !cut;
      const configStatus = cfg ? deriveConfigStatus(cfg, enabled, cut) : (enabled ? 'unknown' : 'disabled');
      const healthStatus: PilotageModuleHealthStatus = cut
        ? 'cut'
        : (hm?.status ?? cfg?.healthStatus ?? (enabled ? 'ok' : 'unknown'));
      modules.push({
        id,
        version: hl?.version ?? cfg?.version ?? null,
        enabled,
        cut,
        configStatus,
        configuredItems: cfg?.configuredItems ?? 0,
        requiredItems: cfg?.requiredItems ?? 0,
        healthStatus,
        executions: hm?.executions ?? cfg?.executions ?? 0,
        faultsRecent: hm?.faultsRecent ?? cfg?.faultsRecent ?? 0,
        lastFaultAgeSec: hm?.lastFaultAgeSec ?? cfg?.lastFaultAgeSec ?? null,
      });
    }
    const totals = { modules: modules.length, configured: 0, partial: 0, unconfigured: 0, disabled: 0, unknown: 0, cut: 0 };
    for (const mod of modules) {
      totals[mod.configStatus] += 1;
      if (mod.cut) totals.cut += 1;
    }
    const auditSource = readSource(sources.audit);
    const audit = auditSource.ok ? parseAuditSummary(auditSource.value) : { tracked: 0, denied: 0, lastAt: null };
    if (!auditSource.ok && !unavailable.includes('audit')) unavailable.push('audit');
    const alerts: string[] = [];
    const pushAlert = (text: string | null) => {
      if (!text) return;
      const bounded = text.slice(0, PILOTAGE_LIMITS.maxText);
      if (alerts.length < PILOTAGE_LIMITS.maxAlerts && !alerts.includes(bounded)) alerts.push(bounded);
    };
    for (const alert of parsedModuleHealth.alerts) pushAlert(alert);
    if (!cacheSource.ok || cacheSource.value === null || cacheSource.value === undefined) pushAlert('sante des caches indisponible');
    else if (!parsedCache.ok) pushAlert('sante des caches degradee');
    if (!configSource.ok) pushAlert('statut de configuration indisponible');
    if (totals.cut > 0) pushAlert(totals.cut + ' module(s) coupe(s)');
    if (totals.unconfigured > 0) pushAlert(totals.unconfigured + ' module(s) non configure(s)');
    if (totals.partial > 0) pushAlert(totals.partial + ' module(s) partiellement configure(s)');
    const ok = unavailable.length === 0 && parsedModuleHealth.ok && parsedCache.ok && totals.cut === 0 && alerts.length === 0;
    return {
      ok,
      status: ok ? 'ok' : 'degraded',
      generatedAt: safeIsoDate(sources.generatedAt, now),
      version: safeText(sources.version, 40),
      revision: safeText(sources.revision, 64),
      moduleHealth: {
        ok: parsedModuleHealth.ok,
        status: parsedModuleHealth.status,
        modules: parsedModuleHealth.modules,
        cut: parsedModuleHealth.cut,
        faultsRecent: parsedModuleHealth.faultsRecent,
        alerts: parsedModuleHealth.alerts.slice(0, PILOTAGE_LIMITS.maxAlerts),
      },
      cacheHealth: parsedCache,
      modules,
      totals,
      audit,
      unavailable: unavailable.slice(0, PILOTAGE_LIMITS.maxAlerts),
      alerts: alerts.slice(0, PILOTAGE_LIMITS.maxAlerts),
    };
  } catch {
    return fallbackReport();
  }
}

export function normalizePilotageAuditReport(raw: unknown): PilotageAuditReport {
  if (!isRecord(raw)) return fallbackReport();
  return buildPilotageAuditReport({
    moduleHealth: raw.moduleHealth,
    cacheHealth: raw.cacheHealth,
    modules: Array.isArray(raw.modules) ? raw.modules.map((item) => (isRecord(item) ? { id: item.id, version: item.version, cut: item.cut } : item)) : [],
    configuration: raw.modules,
    audit: raw.audit,
    version: raw.version,
    revision: raw.revision,
    generatedAt: raw.generatedAt,
  });
}
