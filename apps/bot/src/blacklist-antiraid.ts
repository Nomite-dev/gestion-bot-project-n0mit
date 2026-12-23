/**
 * V2-86 - socle Blacklist anti-raideurs opt-in.
 * L API externe ne peut que soumettre un signalement PENDING avec preuves bornees.
 * Toute decision (validation, ajout direct, revocation, whitelist) est reservee au panneau admin.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { BoundedCache } from './cache-policy';
import { PanelPostRateLimiter } from './http-security';

export const BLACKLIST_ENABLED_BY_DEFAULT = false;
export const BLACKLIST_STATE_GUILD_ID = '__blacklist__';
export const BLACKLIST_STATE_MODULE_ID = 'state';
export const BLACKLIST_DEFAULT_TTL_DAYS = 30;
export const BLACKLIST_MAX_TTL_DAYS = 180;
export const BLACKLIST_REPORTS_MAX = 500;
export const BLACKLIST_ENTRIES_MAX = 1000;
export const BLACKLIST_WHITELIST_MAX = 500;
export const BLACKLIST_EVIDENCE_MAX_FILES = 5;
export const BLACKLIST_EVIDENCE_MAX_BYTES = 5 * 1024 * 1024;
export const BLACKLIST_EVIDENCE_MAX_TOTAL_BYTES = 15 * 1024 * 1024;
export const BLACKLIST_EVIDENCE_MAX_URL_LENGTH = 2048;
export const BLACKLIST_EVIDENCE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const BLACKLIST_API_TIMESTAMP_SKEW_MS = 5 * 60_000;
export const BLACKLIST_API_NONCE_TTL_MS = 10 * 60_000;
export const BLACKLIST_API_MAX_BODY_BYTES = 32 * 1024;
export const BLACKLIST_API_HEADERS = {
  key: 'x-blacklist-key',
  timestamp: 'x-blacklist-timestamp',
  nonce: 'x-blacklist-nonce',
  signature: 'x-blacklist-signature',
} as const;
export const BLACKLIST_API_RATE_LIMIT = { limit: 30, windowMs: 60_000 };

const DAY_MS = 24 * 3600 * 1000;
const TARGET_RE = /^\d{15,25}$/;
const SAFE_ID_RE = /^[A-Za-z0-9_-]{4,120}$/;
const MIME_SET = new Set<string>(BLACKLIST_EVIDENCE_MIME_TYPES);

export type BlacklistReportStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type BlacklistEntryStatus = 'ACTIVE' | 'REVOKED';
export type BlacklistWhitelistStatus = 'ACTIVE' | 'REVOKED';

export interface BlacklistEvidence {
  url: string;
  mime: string;
  sizeBytes: number;
  fileName?: string;
}

export interface BlacklistReportRecord {
  id: string;
  targetId: string;
  reason: string;
  evidence: BlacklistEvidence[];
  source: string;
  status: BlacklistReportStatus;
  submittedAt: string;
  reviewedAt: string | null;
  reviewedBy: string | null;
  decisionReason: string | null;
  entryId: string | null;
}

export interface BlacklistEntryRecord {
  id: string;
  targetId: string;
  reason: string;
  sourceReportId: string | null;
  status: BlacklistEntryStatus;
  createdAt: string;
  createdBy: string;
  expiresAt: string | null;
  revokedAt: string | null;
  revokedBy: string | null;
  revokeReason: string | null;
}

export interface BlacklistWhitelistRecord {
  id: string;
  targetId: string;
  reason: string;
  staffExempt: boolean;
  status: BlacklistWhitelistStatus;
  createdAt: string;
  createdBy: string;
  expiresAt: string | null;
  revokedAt: string | null;
  revokedBy: string | null;
}

export interface BlacklistState {
  version: 1;
  reports: BlacklistReportRecord[];
  entries: BlacklistEntryRecord[];
  whitelist: BlacklistWhitelistRecord[];
}

export interface BlacklistStore {
  load(): Promise<unknown>;
  save(state: BlacklistState): Promise<void>;
}

export interface BlacklistPrismaLike {
  moduleSettings: {
    findUnique(args: unknown): Promise<unknown>;
    upsert(args: unknown): Promise<unknown>;
  };
}

export type BlacklistResult =
  | ({ ok: true } & Record<string, unknown>)
  | { ok: false; status: number; code: string; error: string };

export type BlacklistInputResult<T> = ({ ok: true } & T) | { ok: false; error: string };

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function asString(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  return text.length > max ? text.slice(0, max) : text;
}

function cloneReport(raw: Record<string, unknown>): BlacklistReportRecord | null {
  const id = asString(raw.id, 120);
  const targetId = asString(raw.targetId, 32);
  if (!SAFE_ID_RE.test(id) || !TARGET_RE.test(targetId)) return null;
  const status: BlacklistReportStatus = raw.status === 'APPROVED' || raw.status === 'REJECTED' ? raw.status : 'PENDING';
  const evidence: BlacklistEvidence[] = Array.isArray(raw.evidence)
    ? raw.evidence.map((item) => asRecord(item)).filter((item): item is Record<string, unknown> => Boolean(item)).map((item) => ({
      url: asString(item.url, BLACKLIST_EVIDENCE_MAX_URL_LENGTH),
      mime: asString(item.mime, 40).toLowerCase(),
      sizeBytes: Number(item.sizeBytes) || 0,
      ...(typeof item.fileName === 'string' && item.fileName.trim() ? { fileName: asString(item.fileName, 120) } : {}),
    }))
    : [];
  return {
    id,
    targetId,
    reason: asString(raw.reason, 500),
    evidence,
    source: asString(raw.source, 40) || 'external-api',
    status,
    submittedAt: asString(raw.submittedAt, 40) || new Date(0).toISOString(),
    reviewedAt: asString(raw.reviewedAt, 40) || null,
    reviewedBy: asString(raw.reviewedBy, 80) || null,
    decisionReason: asString(raw.decisionReason, 300) || null,
    entryId: asString(raw.entryId, 120) || null,
  };
}

function cloneEntry(raw: Record<string, unknown>): BlacklistEntryRecord | null {
  const id = asString(raw.id, 120);
  const targetId = asString(raw.targetId, 32);
  if (!SAFE_ID_RE.test(id) || !TARGET_RE.test(targetId)) return null;
  return {
    id,
    targetId,
    reason: asString(raw.reason, 500),
    sourceReportId: asString(raw.sourceReportId, 120) || null,
    status: raw.status === 'REVOKED' ? 'REVOKED' : 'ACTIVE',
    createdAt: asString(raw.createdAt, 40) || new Date(0).toISOString(),
    createdBy: asString(raw.createdBy, 80) || 'system',
    expiresAt: asString(raw.expiresAt, 40) || null,
    revokedAt: asString(raw.revokedAt, 40) || null,
    revokedBy: asString(raw.revokedBy, 80) || null,
    revokeReason: asString(raw.revokeReason, 300) || null,
  };
}

function cloneWhitelist(raw: Record<string, unknown>): BlacklistWhitelistRecord | null {
  const id = asString(raw.id, 120);
  const targetId = asString(raw.targetId, 32);
  if (!SAFE_ID_RE.test(id) || !TARGET_RE.test(targetId)) return null;
  return {
    id,
    targetId,
    reason: asString(raw.reason, 500),
    staffExempt: raw.staffExempt === true,
    status: raw.status === 'REVOKED' ? 'REVOKED' : 'ACTIVE',
    createdAt: asString(raw.createdAt, 40) || new Date(0).toISOString(),
    createdBy: asString(raw.createdBy, 80) || 'system',
    expiresAt: asString(raw.expiresAt, 40) || null,
    revokedAt: asString(raw.revokedAt, 40) || null,
    revokedBy: asString(raw.revokedBy, 80) || null,
  };
}

export function normaliseBlacklistState(raw: unknown): BlacklistState {
  const obj: Record<string, unknown> = asRecord(raw) ?? {};
  const reports = (Array.isArray(obj.reports) ? obj.reports : [])
    .map((item) => asRecord(item)).filter((item): item is Record<string, unknown> => Boolean(item))
    .map(cloneReport).filter((item): item is BlacklistReportRecord => Boolean(item))
    .slice(-BLACKLIST_REPORTS_MAX);
  const entries = (Array.isArray(obj.entries) ? obj.entries : [])
    .map((item) => asRecord(item)).filter((item): item is Record<string, unknown> => Boolean(item))
    .map(cloneEntry).filter((item): item is BlacklistEntryRecord => Boolean(item))
    .slice(-BLACKLIST_ENTRIES_MAX);
  const whitelist = (Array.isArray(obj.whitelist) ? obj.whitelist : [])
    .map((item) => asRecord(item)).filter((item): item is Record<string, unknown> => Boolean(item))
    .map(cloneWhitelist).filter((item): item is BlacklistWhitelistRecord => Boolean(item))
    .slice(-BLACKLIST_WHITELIST_MAX);
  return { version: 1, reports, entries, whitelist };
}

export function createPrismaBlacklistStore(prisma: BlacklistPrismaLike): BlacklistStore {
  const where = { guildId_moduleId: { guildId: BLACKLIST_STATE_GUILD_ID, moduleId: BLACKLIST_STATE_MODULE_ID } };
  return {
    async load() {
      const row = asRecord(await prisma.moduleSettings.findUnique({ where }));
      return row ? row.settings : null;
    },
    async save(state) {
      await prisma.moduleSettings.upsert({
        where,
        update: { settings: state as unknown as Record<string, unknown> },
        create: { guildId: BLACKLIST_STATE_GUILD_ID, moduleId: BLACKLIST_STATE_MODULE_ID, enabled: true, settings: state as unknown as Record<string, unknown> },
      });
    },
  };
}

export function normaliseBlacklistTarget(raw: unknown): BlacklistInputResult<{ value: string }> {
  const value = typeof raw === 'string' ? raw.trim() : typeof raw === 'number' ? String(raw) : '';
  if (!TARGET_RE.test(value)) return { ok: false, error: 'identifiant Discord cible invalide' };
  return { ok: true, value };
}

export function normaliseBlacklistReason(raw: unknown, min = 3, max = 500): BlacklistInputResult<{ value: string }> {
  const value = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  if (value.length < min) return { ok: false, error: 'motif trop court' };
  if (value.length > max) return { ok: false, error: 'motif trop long' };
  return { ok: true, value };
}

export function parseBlacklistTtlDays(raw: unknown, defaultDays: number = BLACKLIST_DEFAULT_TTL_DAYS): BlacklistInputResult<{ days: number }> {
  if (raw === undefined || raw === null || raw === '') {
    if (defaultDays < 1 || defaultDays > BLACKLIST_MAX_TTL_DAYS) return { ok: false, error: 'TTL invalide' };
    return { ok: true, days: defaultDays };
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > BLACKLIST_MAX_TTL_DAYS) {
    return { ok: false, error: 'TTL invalide : nombre de jours entre 1 et ' + BLACKLIST_MAX_TTL_DAYS };
  }
  return { ok: true, days: value };
}

function parseOptionalWhitelistTtl(raw: unknown): BlacklistInputResult<{ days: number | null }> {
  if (raw === undefined || raw === null || raw === '') return { ok: true, days: null };
  const out = parseBlacklistTtlDays(raw);
  return out.ok ? { ok: true, days: out.days } : out;
}

export function maskTargetId(raw: unknown): string {
  const value = typeof raw === 'string' ? raw : valueString(raw);
  if (!value) return '****';
  return '****' + value.slice(-4);
}

function valueString(raw: unknown): string {
  return raw === null || raw === undefined ? '' : String(raw);
}

export function maskBlacklistApiKey(raw: unknown): string | null {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) return null;
  return (value.length >= 4 ? value.slice(0, 4) : '') + '****';
}

export function blacklistApiStatus(options: { apiKey?: string | null; hmacSecret?: string | null }): Record<string, unknown> {
  const apiKey = typeof options.apiKey === 'string' ? options.apiKey.trim() : '';
  const hmacSecret = typeof options.hmacSecret === 'string' ? options.hmacSecret.trim() : '';
  return { configured: Boolean(apiKey && hmacSecret), keyMasked: maskBlacklistApiKey(apiKey), hmacConfigured: Boolean(hmacSecret) };
}

function isPublicHttpsEvidenceUrl(raw: string): boolean {
  if (!raw || raw.length > BLACKLIST_EVIDENCE_MAX_URL_LENGTH) return false;
  let url: URL;
  try { url = new URL(raw); } catch { return false; }
  if (url.protocol !== 'https:') return false;
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return false;
  if (host.startsWith('[') || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return false;
  if (!host.includes('.')) return false;
  return true;
}

export function validateBlacklistEvidence(raw: unknown): BlacklistInputResult<{ evidence: BlacklistEvidence[] }> {
  if (!Array.isArray(raw) || raw.length < 1) return { ok: false, error: 'au moins une preuve image est requise' };
  if (raw.length > BLACKLIST_EVIDENCE_MAX_FILES) return { ok: false, error: BLACKLIST_EVIDENCE_MAX_FILES + ' preuves images maximum' };
  const evidence: BlacklistEvidence[] = [];
  let total = 0;
  for (const item of raw) {
    const rec = asRecord(item);
    if (!rec) return { ok: false, error: 'preuve image invalide' };
    const url = asString(rec.url, BLACKLIST_EVIDENCE_MAX_URL_LENGTH + 1);
    if (!isPublicHttpsEvidenceUrl(url)) return { ok: false, error: 'URL de preuve invalide : HTTPS public requis, 2048 caracteres maximum' };
    const mime = asString(rec.mime, 80).toLowerCase();
    if (!MIME_SET.has(mime)) return { ok: false, error: 'type MIME image non autorise (image/png, image/jpeg, image/webp)' };
    const sizeBytes = Number(rec.sizeBytes);
    if (!Number.isInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > BLACKLIST_EVIDENCE_MAX_BYTES) {
      return { ok: false, error: 'taille image invalide : 5 Mo maximum par fichier' };
    }
    total += sizeBytes;
    if (total > BLACKLIST_EVIDENCE_MAX_TOTAL_BYTES) return { ok: false, error: 'taille totale des preuves depasse 15 Mo' };
    const fileNameRaw = typeof rec.fileName === 'string' ? rec.fileName.trim() : '';
    const fileName = fileNameRaw ? fileNameRaw.split(/[\\/]/).pop()?.slice(0, 120) : undefined;
    evidence.push({ url, mime, sizeBytes, ...(fileName ? { fileName } : {}) });
  }
  return { ok: true, evidence };
}

const FORBIDDEN_REPORT_FIELDS = ['status', 'decision', 'approved', 'revoked', 'ttlDays', 'expiresAt', 'whitelist', 'whitelisted', 'entryId', 'blacklistEntry', 'reviewedBy', 'action'];
const ALLOWED_REPORT_FIELDS = new Set(['targetId', 'reason', 'evidence', 'source']);

export type BlacklistReportSubmission =
  | { ok: true; input: { targetId: string; reason: string; evidence: BlacklistEvidence[]; source: string } }
  | { ok: false; status: number; code: string; error: string };

export function parseBlacklistReportSubmission(raw: unknown): BlacklistReportSubmission {
  const obj = asRecord(raw);
  if (!obj) return { ok: false, status: 400, code: 'invalid_body', error: 'objet JSON requis' };
  for (const field of FORBIDDEN_REPORT_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(obj, field)) {
      return { ok: false, status: 403, code: 'direct_management_forbidden', error: 'la blacklist ne peut etre modifiee que dans le panneau admin' };
    }
  }
  for (const key of Object.keys(obj)) {
    if (!ALLOWED_REPORT_FIELDS.has(key)) return { ok: false, status: 400, code: 'unknown_field', error: 'champ non autorise' };
  }
  const target = normaliseBlacklistTarget(obj.targetId);
  if (!target.ok) return { ok: false, status: 400, code: 'invalid_target', error: target.error };
  const reason = normaliseBlacklistReason(obj.reason, 3, 500);
  if (!reason.ok) return { ok: false, status: 400, code: 'invalid_reason', error: reason.error };
  const evidence = validateBlacklistEvidence(obj.evidence);
  if (!evidence.ok) return { ok: false, status: 400, code: 'invalid_evidence', error: evidence.error };
  const sourceRaw = typeof obj.source === 'string' ? obj.source.trim().toLowerCase() : '';
  if (sourceRaw && !/^[a-z0-9._-]{2,40}$/.test(sourceRaw)) return { ok: false, status: 400, code: 'invalid_source', error: 'source invalide' };
  return { ok: true, input: { targetId: target.value, reason: reason.value, evidence: evidence.evidence, source: sourceRaw || 'external-api' } };
}

function parseTime(value: string | null): number {
  if (!value) return Number.NaN;
  return Date.parse(value);
}

export function isEntryActive(entry: BlacklistEntryRecord, nowMs: number): boolean {
  if (entry.status !== 'ACTIVE') return false;
  if (!entry.expiresAt) return true;
  const exp = parseTime(entry.expiresAt);
  return Number.isFinite(exp) && exp > nowMs;
}

export function isWhitelistActive(entry: BlacklistWhitelistRecord, nowMs: number): boolean {
  if (entry.status !== 'ACTIVE') return false;
  if (!entry.expiresAt) return true;
  const exp = parseTime(entry.expiresAt);
  return Number.isFinite(exp) && exp > nowMs;
}

function activeWhitelistFor(state: BlacklistState, targetId: string, nowMs: number): BlacklistWhitelistRecord | undefined {
  return state.whitelist.find((item) => item.targetId === targetId && isWhitelistActive(item, nowMs));
}

function activeEntryFor(state: BlacklistState, targetId: string, nowMs: number): BlacklistEntryRecord | undefined {
  return state.entries.find((item) => item.targetId === targetId && isEntryActive(item, nowMs));
}

export class BlacklistService {
  private readonly now: () => number;
  private readonly newId: (prefix: string) => string;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly store: BlacklistStore, options: { now?: () => number; id?: (prefix: string) => string } = {}) {
    this.now = options.now ?? (() => Date.now());
    this.newId = options.id ?? ((prefix) => prefix + '_' + randomBytes(8).toString('hex'));
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.queue.then(operation, operation);
    this.queue = run.then(() => undefined, () => undefined);
    return run;
  }

  private async load(): Promise<BlacklistState> {
    return normaliseBlacklistState(await this.store.load());
  }

  async submitReport(input: { targetId: string; reason: string; evidence: BlacklistEvidence[]; source: string }): Promise<Record<string, unknown>> {
    return this.enqueue(async () => {
      const state = await this.load();
      const report: BlacklistReportRecord = {
        id: this.newId('rep'),
        targetId: input.targetId,
        reason: input.reason,
        evidence: input.evidence,
        source: input.source,
        status: 'PENDING',
        submittedAt: new Date(this.now()).toISOString(),
        reviewedAt: null,
        reviewedBy: null,
        decisionReason: null,
        entryId: null,
      };
      state.reports.push(report);
      state.reports = state.reports.slice(-BLACKLIST_REPORTS_MAX);
      await this.store.save(state);
      return { id: report.id, status: report.status, submittedAt: report.submittedAt, evidenceCount: report.evidence.length, targetIdMasked: maskTargetId(report.targetId) };
    });
  }

  async adminSnapshot(): Promise<Record<string, unknown>> {
    const state = await this.load();
    const now = this.now();
    return {
      ok: true,
      enabledByDefault: BLACKLIST_ENABLED_BY_DEFAULT,
      generatedAt: new Date(now).toISOString(),
      reports: state.reports.map((item) => ({ ...item, evidence: item.evidence.map((proof) => ({ ...proof })) })),
      entries: state.entries.map((item) => ({ ...item, active: isEntryActive(item, now) })),
      whitelist: state.whitelist.map((item) => ({ ...item, active: isWhitelistActive(item, now) })),
    };
  }

  async healthSnapshot(): Promise<Record<string, unknown>> {
    try {
      const state = await this.load();
      const now = this.now();
      const entryActive = state.entries.filter((item) => isEntryActive(item, now)).length;
      const entryExpired = state.entries.filter((item) => item.status === 'ACTIVE' && !isEntryActive(item, now)).length;
      const entryRevoked = state.entries.filter((item) => item.status === 'REVOKED').length;
      const whiteActive = state.whitelist.filter((item) => isWhitelistActive(item, now)).length;
      return {
        enabledByDefault: BLACKLIST_ENABLED_BY_DEFAULT,
        available: true,
        reports: {
          pending: state.reports.filter((item) => item.status === 'PENDING').length,
          approved: state.reports.filter((item) => item.status === 'APPROVED').length,
          rejected: state.reports.filter((item) => item.status === 'REJECTED').length,
          total: state.reports.length,
        },
        entries: { active: entryActive, expired: entryExpired, revoked: entryRevoked, total: state.entries.length },
        whitelist: { active: whiteActive, revoked: state.whitelist.filter((item) => item.status === 'REVOKED').length, total: state.whitelist.length },
      };
    } catch {
      return {
        enabledByDefault: BLACKLIST_ENABLED_BY_DEFAULT,
        available: false,
        reports: { pending: 0, approved: 0, rejected: 0, total: 0 },
        entries: { active: 0, expired: 0, revoked: 0, total: 0 },
        whitelist: { active: 0, revoked: 0, total: 0 },
      };
    }
  }

  async decideReport(params: { reportId: string; decision: unknown; ttlDays?: unknown; reason?: unknown; dryRun?: boolean; actor?: string }): Promise<BlacklistResult> {
    const reportId = typeof params.reportId === 'string' ? params.reportId.trim() : '';
    if (!SAFE_ID_RE.test(reportId)) return { ok: false, status: 400, code: 'invalid_report', error: 'signalement invalide' };
    const decisionRaw = typeof params.decision === 'string' ? params.decision.trim().toUpperCase() : '';
    if (decisionRaw !== 'APPROVE' && decisionRaw !== 'REJECT') return { ok: false, status: 400, code: 'invalid_decision', error: 'decision APPROVE ou REJECT requise' };
    const reasonRaw = typeof params.reason === 'string' ? params.reason.trim() : '';
    if (reasonRaw.length > 300) return { ok: false, status: 400, code: 'invalid_reason', error: 'motif trop long' };
    let ttlDays: number | null = null;
    if (decisionRaw === 'APPROVE') {
      const ttl = parseBlacklistTtlDays(params.ttlDays);
      if (!ttl.ok) return { ok: false, status: 400, code: 'invalid_ttl', error: ttl.error };
      ttlDays = ttl.days;
    }
    return this.enqueue(async () => {
      const state = await this.load();
      const now = this.now();
      const index = state.reports.findIndex((item) => item.id === reportId);
      if (index < 0) return { ok: false, status: 404, code: 'report_not_found', error: 'signalement introuvable' };
      const report = state.reports[index]!;
      if (report.status !== 'PENDING') return { ok: false, status: 409, code: 'already_reviewed', error: 'signalement deja traite' };
      const nowIso = new Date(now).toISOString();
      const actor = params.actor ?? 'panel-admin';
      if (decisionRaw === 'REJECT') {
        if (params.dryRun === true) {
          return { ok: true, dryRun: true, action: 'REJECT_REPORT', reportId, targetIdMasked: maskTargetId(report.targetId), wouldChangeStatus: 'REJECTED' };
        }
        report.status = 'REJECTED';
        report.reviewedAt = nowIso;
        report.reviewedBy = actor;
        report.decisionReason = reasonRaw || null;
        report.entryId = null;
        await this.store.save(state);
        return { ok: true, dryRun: false, action: 'REPORT_REJECTED', report };
      }
      const white = activeWhitelistFor(state, report.targetId, now);
      if (white) return { ok: false, status: 409, code: 'target_whitelisted', error: 'cible actuellement en whitelist' };
      const expiresAt = new Date(now + (ttlDays ?? BLACKLIST_DEFAULT_TTL_DAYS) * DAY_MS).toISOString();
      const existing = activeEntryFor(state, report.targetId, now);
      if (params.dryRun === true) {
        return { ok: true, dryRun: true, action: 'APPROVE_REPORT', reportId, targetIdMasked: maskTargetId(report.targetId), ttlDays: ttlDays ?? BLACKLIST_DEFAULT_TTL_DAYS, expiresAt, wouldCreateEntry: !existing, wouldUpdateEntry: Boolean(existing), entryId: existing?.id ?? null };
      }
      report.status = 'APPROVED';
      report.reviewedAt = nowIso;
      report.reviewedBy = actor;
      report.decisionReason = reasonRaw || null;
      let entry: BlacklistEntryRecord;
      if (existing) {
        existing.reason = report.reason;
        existing.sourceReportId = report.id;
        existing.expiresAt = expiresAt;
        entry = existing;
      } else {
        entry = {
          id: this.newId('bl'),
          targetId: report.targetId,
          reason: report.reason,
          sourceReportId: report.id,
          status: 'ACTIVE',
          createdAt: nowIso,
          createdBy: actor,
          expiresAt,
          revokedAt: null,
          revokedBy: null,
          revokeReason: null,
        };
        state.entries.push(entry);
        state.entries = state.entries.slice(-BLACKLIST_ENTRIES_MAX);
      }
      report.entryId = entry.id;
      await this.store.save(state);
      return { ok: true, dryRun: false, action: existing ? 'REPORT_APPROVED_ENTRY_UPDATED' : 'REPORT_APPROVED_ENTRY_CREATED', report, entry };
    });
  }

  async addEntry(params: { targetId: unknown; reason: unknown; ttlDays?: unknown; dryRun?: boolean; actor?: string }): Promise<BlacklistResult> {
    const target = normaliseBlacklistTarget(params.targetId);
    if (!target.ok) return { ok: false, status: 400, code: 'invalid_target', error: target.error };
    const reason = normaliseBlacklistReason(params.reason, 3, 500);
    if (!reason.ok) return { ok: false, status: 400, code: 'invalid_reason', error: reason.error };
    const ttl = parseBlacklistTtlDays(params.ttlDays);
    if (!ttl.ok) return { ok: false, status: 400, code: 'invalid_ttl', error: ttl.error };
    return this.enqueue(async () => {
      const state = await this.load();
      const now = this.now();
      const white = activeWhitelistFor(state, target.value, now);
      if (white) return { ok: false, status: 409, code: 'target_whitelisted', error: 'cible actuellement en whitelist' };
      const existing = activeEntryFor(state, target.value, now);
      const nowIso = new Date(now).toISOString();
      const expiresAt = new Date(now + ttl.days * DAY_MS).toISOString();
      const actor = params.actor ?? 'panel-admin';
      if (params.dryRun === true) {
        return { ok: true, dryRun: true, action: 'ADD_ENTRY', targetIdMasked: maskTargetId(target.value), ttlDays: ttl.days, expiresAt, wouldCreate: !existing, wouldUpdate: Boolean(existing), entryId: existing?.id ?? null };
      }
      let entry: BlacklistEntryRecord;
      if (existing) {
        existing.reason = reason.value;
        existing.expiresAt = expiresAt;
        entry = existing;
      } else {
        entry = { id: this.newId('bl'), targetId: target.value, reason: reason.value, sourceReportId: null, status: 'ACTIVE', createdAt: nowIso, createdBy: actor, expiresAt, revokedAt: null, revokedBy: null, revokeReason: null };
        state.entries.push(entry);
        state.entries = state.entries.slice(-BLACKLIST_ENTRIES_MAX);
      }
      await this.store.save(state);
      return { ok: true, dryRun: false, action: existing ? 'ENTRY_UPDATED' : 'ENTRY_CREATED', entry };
    });
  }

  async revokeEntry(params: { entryId: string; reason?: unknown; dryRun?: boolean; actor?: string }): Promise<BlacklistResult> {
    const entryId = typeof params.entryId === 'string' ? params.entryId.trim() : '';
    if (!SAFE_ID_RE.test(entryId)) return { ok: false, status: 400, code: 'invalid_entry', error: 'entree invalide' };
    const reason = typeof params.reason === 'string' ? params.reason.trim().slice(0, 300) : '';
    return this.enqueue(async () => {
      const state = await this.load();
      const entry = state.entries.find((item) => item.id === entryId);
      if (!entry) return { ok: false, status: 404, code: 'entry_not_found', error: 'entree introuvable' };
      if (entry.status === 'REVOKED') return { ok: false, status: 409, code: 'already_revoked', error: 'entree deja revoquee' };
      if (params.dryRun === true) return { ok: true, dryRun: true, action: 'REVOKE_ENTRY', entryId, targetIdMasked: maskTargetId(entry.targetId), wouldChangeStatus: 'REVOKED' };
      entry.status = 'REVOKED';
      entry.revokedAt = new Date(this.now()).toISOString();
      entry.revokedBy = params.actor ?? 'panel-admin';
      entry.revokeReason = reason || null;
      await this.store.save(state);
      return { ok: true, dryRun: false, action: 'ENTRY_REVOKED', entry };
    });
  }

  async addWhitelist(params: { targetId: unknown; reason: unknown; staffExempt?: unknown; ttlDays?: unknown; dryRun?: boolean; actor?: string }): Promise<BlacklistResult> {
    const target = normaliseBlacklistTarget(params.targetId);
    if (!target.ok) return { ok: false, status: 400, code: 'invalid_target', error: target.error };
    const reason = normaliseBlacklistReason(params.reason, 3, 500);
    if (!reason.ok) return { ok: false, status: 400, code: 'invalid_reason', error: reason.error };
    const ttl = parseOptionalWhitelistTtl(params.ttlDays);
    if (!ttl.ok) return { ok: false, status: 400, code: 'invalid_ttl', error: ttl.error };
    return this.enqueue(async () => {
      const state = await this.load();
      const now = this.now();
      const nowIso = new Date(now).toISOString();
      const expiresAt = ttl.days === null ? null : new Date(now + ttl.days * DAY_MS).toISOString();
      const existingActive = activeWhitelistFor(state, target.value, now);
      if (params.dryRun === true) return { ok: true, dryRun: true, action: 'ADD_WHITELIST', targetIdMasked: maskTargetId(target.value), staffExempt: params.staffExempt === true, expiresAt, wouldCreate: !existingActive, wouldUpdate: Boolean(existingActive), whitelistId: existingActive?.id ?? null };
      let record: BlacklistWhitelistRecord;
      if (existingActive) {
        existingActive.reason = reason.value;
        existingActive.staffExempt = params.staffExempt === true;
        existingActive.expiresAt = expiresAt;
        record = existingActive;
      } else {
        record = { id: this.newId('wl'), targetId: target.value, reason: reason.value, staffExempt: params.staffExempt === true, status: 'ACTIVE', createdAt: nowIso, createdBy: params.actor ?? 'panel-admin', expiresAt, revokedAt: null, revokedBy: null };
        state.whitelist.push(record);
        state.whitelist = state.whitelist.slice(-BLACKLIST_WHITELIST_MAX);
      }
      await this.store.save(state);
      return { ok: true, dryRun: false, action: existingActive ? 'WHITELIST_UPDATED' : 'WHITELIST_CREATED', whitelist: record };
    });
  }

  async revokeWhitelist(params: { whitelistId: string; dryRun?: boolean; actor?: string }): Promise<BlacklistResult> {
    const whitelistId = typeof params.whitelistId === 'string' ? params.whitelistId.trim() : '';
    if (!SAFE_ID_RE.test(whitelistId)) return { ok: false, status: 400, code: 'invalid_whitelist', error: 'entree whitelist invalide' };
    return this.enqueue(async () => {
      const state = await this.load();
      const record = state.whitelist.find((item) => item.id === whitelistId);
      if (!record) return { ok: false, status: 404, code: 'whitelist_not_found', error: 'entree whitelist introuvable' };
      if (record.status === 'REVOKED') return { ok: false, status: 409, code: 'already_revoked', error: 'whitelist deja revoquee' };
      if (params.dryRun === true) return { ok: true, dryRun: true, action: 'REVOKE_WHITELIST', whitelistId, targetIdMasked: maskTargetId(record.targetId), wouldChangeStatus: 'REVOKED' };
      record.status = 'REVOKED';
      record.revokedAt = new Date(this.now()).toISOString();
      record.revokedBy = params.actor ?? 'panel-admin';
      await this.store.save(state);
      return { ok: true, dryRun: false, action: 'WHITELIST_REVOKED', whitelist: record };
    });
  }
}

export function createBlacklistService(options: { store?: BlacklistStore; now?: () => number; id?: (prefix: string) => string } = {}): BlacklistService {
  const memory: BlacklistState = { version: 1, reports: [], entries: [], whitelist: [] };
  const fallback: BlacklistStore = {
    async load() { return JSON.parse(JSON.stringify(memory)) as unknown; },
    async save(state) { memory.reports = state.reports.map((item) => ({ ...item })); memory.entries = state.entries.map((item) => ({ ...item })); memory.whitelist = state.whitelist.map((item) => ({ ...item })); },
  };
  return new BlacklistService(options.store ?? fallback, options);
}

export function hashBlacklistBody(raw: string | Buffer): string {
  return createHash('sha256').update(raw).digest('hex');
}

export function canonicalBlacklistSignature(input: { method: string; path: string; timestamp: string; nonce: string; body: string | Buffer }): string {
  return input.method.toUpperCase() + '\n' + input.path + '\n' + input.timestamp + '\n' + input.nonce + '\n' + hashBlacklistBody(input.body);
}

export function signBlacklistRequest(input: { method: string; path: string; timestamp: string; nonce: string; body: string | Buffer; secret: string }): string {
  return createHmac('sha256', input.secret).update(canonicalBlacklistSignature(input)).digest('hex');
}

function sameSecret(a: string, b: string): boolean {
  return timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
}

type HeaderValue = string | string[] | undefined;

function headerValue(headers: Record<string, HeaderValue>, name: string): string {
  const value = headers[name] ?? headers[name.toLowerCase()];
  return typeof value === 'string' ? value.trim() : '';
}

export type BlacklistApiAuthResult =
  | { ok: true }
  | { ok: false; status: number; error: string; headers?: Record<string, string> };

export class BlacklistApiGuard {
  private readonly apiKey: string;
  private readonly hmacSecret: string;
  /** V2-99 : cle du coffre admin (stockee chiffree en base), prioritaire sur la cle d environnement. */
  private apiKeyOverride: string | null = null;
  private readonly now: () => number;
  private readonly limiter: PanelPostRateLimiter;
  private readonly nonces = new Map<string, number>();
  private readonly maxNonces = 5000;

  constructor(options: { apiKey?: string | null; hmacSecret?: string | null; now?: () => number; maxEntries?: number } = {}) {
    this.apiKey = typeof options.apiKey === 'string' ? options.apiKey.trim() : '';
    this.hmacSecret = typeof options.hmacSecret === 'string' ? options.hmacSecret.trim() : '';
    this.now = options.now ?? (() => Date.now());
    this.limiter = new PanelPostRateLimiter(BLACKLIST_API_RATE_LIMIT, options.maxEntries ?? 1000);
  }

  /** Applique ou retire la cle issue du coffre ; null revient a la cle d environnement. */
  useApiKeyOverride(apiKey: string | null | undefined): void {
    const value = typeof apiKey === 'string' ? apiKey.trim() : '';
    this.apiKeyOverride = value || null;
  }

  private effectiveApiKey(): string {
    return this.apiKeyOverride || this.apiKey;
  }

  get configured(): boolean {
    return Boolean(this.effectiveApiKey() && this.hmacSecret);
  }

  status(): Record<string, unknown> {
    return { ...blacklistApiStatus({ apiKey: this.effectiveApiKey(), hmacSecret: this.hmacSecret }), activeNonces: this.nonces.size, vaultOverride: Boolean(this.apiKeyOverride) };
  }

  private pruneNonces(now: number): void {
    for (const [nonce, expiresAt] of this.nonces) if (expiresAt <= now) this.nonces.delete(nonce);
  }

  authenticate(input: { headers: Record<string, HeaderValue>; method: string; path: string; rawBody: string | Buffer; ip: string }): BlacklistApiAuthResult {
    const now = this.now();
    const limited = this.limiter.check(input.ip || 'inconnu', now);
    if (!limited.allowed) {
      return { ok: false, status: 429, error: 'trop de requetes blacklist', headers: { 'Retry-After': String(Math.max(1, Math.ceil(limited.retryAfterMs / 1000))) } };
    }
    if (!this.configured) return { ok: false, status: 503, error: 'API blacklist non configuree' };
    const key = headerValue(input.headers, BLACKLIST_API_HEADERS.key);
    if (!key || !sameSecret(key, this.effectiveApiKey())) return { ok: false, status: 401, error: 'authentification blacklist invalide' };
    const timestampRaw = headerValue(input.headers, BLACKLIST_API_HEADERS.timestamp);
    if (!/^\d{10,13}$/.test(timestampRaw)) return { ok: false, status: 401, error: 'timestamp blacklist invalide' };
    const timestampMs = timestampRaw.length === 10 ? Number(timestampRaw) * 1000 : Number(timestampRaw);
    if (!Number.isFinite(timestampMs) || Math.abs(now - timestampMs) > BLACKLIST_API_TIMESTAMP_SKEW_MS) return { ok: false, status: 401, error: 'timestamp blacklist expire' };
    const nonce = headerValue(input.headers, BLACKLIST_API_HEADERS.nonce);
    if (!/^[A-Za-z0-9_-]{16,96}$/.test(nonce)) return { ok: false, status: 401, error: 'nonce blacklist invalide' };
    const signature = headerValue(input.headers, BLACKLIST_API_HEADERS.signature).toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(signature)) return { ok: false, status: 401, error: 'signature blacklist invalide' };
    const expected = signBlacklistRequest({ method: input.method, path: input.path, timestamp: timestampRaw, nonce, body: input.rawBody, secret: this.hmacSecret });
    if (!sameSecret(signature, expected)) return { ok: false, status: 401, error: 'signature blacklist invalide' };
    this.pruneNonces(now);
    if (this.nonces.has(nonce)) return { ok: false, status: 409, error: 'replay detecte : nonce deja utilise' };
    while (this.nonces.size >= this.maxNonces) {
      const oldest = this.nonces.keys().next().value;
      if (oldest === undefined) break;
      this.nonces.delete(oldest);
    }
    this.nonces.set(nonce, now + BLACKLIST_API_NONCE_TTL_MS);
    return { ok: true };
  }
}

export async function readBlacklistBodyLimited(source: AsyncIterable<Buffer | string | Uint8Array>, maxBytes: number = BLACKLIST_API_MAX_BODY_BYTES): Promise<{ ok: true; raw: Buffer } | { ok: false; status: number; error: string }> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of source) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string | Uint8Array);
    total += buf.length;
    if (total > maxBytes) return { ok: false, status: 413, error: 'corps de requete trop volumineux' };
    chunks.push(buf);
  }
  return { ok: true, raw: Buffer.concat(chunks) };
}

export interface BlacklistExternalHttpResponse {
  status: number;
  body: Record<string, unknown>;
  headers?: Record<string, string>;
}

export async function handleBlacklistExternalRequest(input: {
  method: string;
  path: string;
  headers: Record<string, HeaderValue>;
  ip: string;
  readBody: () => Promise<{ ok: true; raw: Buffer } | { ok: false; status: number; error: string }>;
}, deps: { service?: BlacklistService; guard: BlacklistApiGuard }): Promise<BlacklistExternalHttpResponse> {
  if (input.method.toUpperCase() !== 'POST') return { status: 405, body: { error: 'methode non autorisee' }, headers: { Allow: 'POST' } };
  if (!deps.service) return { status: 503, body: { error: 'blacklist indisponible' } };
  const body = await input.readBody();
  if (!body.ok) return { status: body.status, body: { error: body.error } };
  const auth = deps.guard.authenticate({ headers: input.headers, method: input.method, path: input.path, rawBody: body.raw, ip: input.ip });
  if (!auth.ok) return { status: auth.status, body: { error: auth.error }, ...(auth.headers ? { headers: auth.headers } : {}) };
  let parsed: unknown;
  try { parsed = JSON.parse(body.raw.toString('utf8') || '{}') as unknown; } catch { return { status: 400, body: { error: 'JSON invalide' } }; }
  const submission = parseBlacklistReportSubmission(parsed);
  if (!submission.ok) return { status: submission.status, body: { error: submission.error, code: submission.code } };
  try {
    const report = await deps.service.submitReport(submission.input);
    return { status: 201, body: { ok: true, report } };
  } catch {
    return { status: 503, body: { error: 'blacklist indisponible' } };
  }
}

export async function setBlacklistGuildOptIn(prisma: BlacklistPrismaLike, params: { botId: unknown; guildId: unknown; enabled: unknown; dryRun?: boolean }): Promise<BlacklistResult> {
  const botId = typeof params.botId === 'string' ? params.botId.trim() : '';
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(botId)) return { ok: false, status: 400, code: 'invalid_bot', error: 'botId invalide' };
  const guild = normaliseBlacklistTarget(params.guildId);
  if (!guild.ok) return { ok: false, status: 400, code: 'invalid_guild', error: guild.error };
  if (typeof params.enabled !== 'boolean') return { ok: false, status: 400, code: 'invalid_enabled', error: 'enabled booleen requis' };
  const moduleId = botId + ':blacklist';
  if (params.dryRun === true) return { ok: true, dryRun: true, action: 'SET_GUILD_OPT_IN', botId, guildId: guild.value, moduleId, enabled: params.enabled };
  await prisma.moduleSettings.upsert({
    where: { guildId_moduleId: { guildId: guild.value, moduleId } },
    update: { enabled: params.enabled },
    create: { guildId: guild.value, moduleId, enabled: params.enabled, settings: {} },
  });
  return { ok: true, dryRun: false, action: 'GUILD_OPT_IN_SET', botId, guildId: guild.value, moduleId, enabled: params.enabled };
}

export async function loadPrismaBlacklistGuardState(prisma: BlacklistPrismaLike, botId: string, guildId: string): Promise<BlacklistGuardState> {
  const moduleId = botId + ':blacklist';
  const optIn = asRecord(await prisma.moduleSettings.findUnique({ where: { guildId_moduleId: { guildId, moduleId } } }));
  if (!optIn || optIn.enabled !== true) return { enabled: false, entries: [], whitelist: [] };
  const state = normaliseBlacklistState(await createPrismaBlacklistStore(prisma).load());
  return {
    enabled: true,
    entries: state.entries.map((item) => ({ id: item.id, targetId: item.targetId, status: item.status, expiresAt: item.expiresAt })),
    whitelist: state.whitelist.map((item) => ({ id: item.id, targetId: item.targetId, status: item.status, staffExempt: item.staffExempt, expiresAt: item.expiresAt })),
  };
}

export interface BlacklistGuardEntry {
  id: string;
  targetId: string;
  status: BlacklistEntryStatus;
  expiresAt: string | null;
}

export interface BlacklistGuardWhitelist {
  id: string;
  targetId: string;
  status: BlacklistWhitelistStatus;
  staffExempt: boolean;
  expiresAt: string | null;
}

export interface BlacklistGuardState {
  enabled: boolean;
  entries: BlacklistGuardEntry[];
  whitelist: BlacklistGuardWhitelist[];
}

export type BlacklistGuardLoader = (scope: { botId: string; guildId: string }) => Promise<BlacklistGuardState>;

export interface BlacklistBotCheck {
  blocked: boolean;
  reason: 'disabled' | 'whitelisted' | 'staff_exempt' | 'blacklisted' | 'clear' | 'unavailable';
  entryId?: string;
}

export class BlacklistBotGuard {
  private readonly cacheStore: BoundedCache<BlacklistGuardState>;
  private readonly enabledByDefault: boolean;
  private readonly now: () => number;

  constructor(private readonly loader: BlacklistGuardLoader, options: { ttlMs?: number; maxEntries?: number; now?: () => number; enabledByDefault?: boolean; register?: boolean } = {}) {
    this.enabledByDefault = options.enabledByDefault === true;
    this.now = options.now ?? (() => Date.now());
    this.cacheStore = new BoundedCache<BlacklistGuardState>({
      name: 'blacklist.guild',
      ttlMs: options.ttlMs ?? 60_000,
      maxEntries: options.maxEntries ?? 200,
      now: options.now,
      register: options.register,
    });
  }

  get cache(): BoundedCache<BlacklistGuardState> {
    return this.cacheStore;
  }

  async check(input: { botId: string; guildId: string; targetId: string; isStaff?: boolean; now?: number }): Promise<BlacklistBotCheck> {
    const now = input.now ?? this.now();
    try {
      const key = input.botId + '|' + input.guildId;
      let state = this.cacheStore.get(key, now);
      if (!state) {
        const loaded = await this.loader({ botId: input.botId, guildId: input.guildId });
        state = { ...loaded, enabled: this.enabledByDefault ? loaded.enabled !== false : loaded.enabled === true };
        this.cacheStore.set(key, state, now);
      }
      if (!state.enabled) return { blocked: false, reason: 'disabled' };
      for (const item of state.whitelist) {
        if (item.targetId !== input.targetId || item.status !== 'ACTIVE') continue;
        if (item.expiresAt && (!Number.isFinite(Date.parse(item.expiresAt)) || Date.parse(item.expiresAt) <= now)) continue;
        if (item.staffExempt) {
          if (input.isStaff === true) return { blocked: false, reason: 'staff_exempt' };
          continue;
        }
        return { blocked: false, reason: 'whitelisted' };
      }
      const entry = state.entries.find((item) => item.targetId === input.targetId && item.status === 'ACTIVE' && (!item.expiresAt || Date.parse(item.expiresAt) > now));
      if (entry) return { blocked: true, reason: 'blacklisted', entryId: entry.id };
      return { blocked: false, reason: 'clear' };
    } catch {
      return { blocked: false, reason: 'unavailable' };
    }
  }
}

export async function handleBlacklistAdminRequest(ctx: {
  method: string;
  path: string;
  readBody: () => Promise<Record<string, unknown>>;
  service?: BlacklistService;
  prisma: BlacklistPrismaLike;
  actor?: string;
}): Promise<{ status: number; body: Record<string, unknown> } | null> {
  if (!ctx.path.startsWith('/api/blacklist/')) return null;
  if (!ctx.service) return { status: 503, body: { error: 'blacklist indisponible' } };
  const method = ctx.method.toUpperCase();
  const actor = ctx.actor ?? 'panel-admin';
  const asHttp = (result: BlacklistResult): { status: number; body: Record<string, unknown> } => result.ok
    ? { status: result.dryRun === true ? 200 : 200, body: result }
    : { status: result.status, body: { ok: false, error: result.error, code: result.code } };
  try {
    if (ctx.path === '/api/blacklist/state' && method === 'GET') return { status: 200, body: await ctx.service.adminSnapshot() };
    if (method !== 'POST') return { status: 405, body: { error: 'methode non autorisee' } };
    const body = await ctx.readBody().catch(() => ({} as Record<string, unknown>));
    let match = ctx.path.match(/^\/api\/blacklist\/reports\/([A-Za-z0-9_-]{4,120})\/decision$/);
    if (match) return asHttp(await ctx.service.decideReport({ reportId: match[1]!, decision: body.decision, ttlDays: body.ttlDays, reason: body.reason, dryRun: body.dryRun === true, actor }));
    if (ctx.path === '/api/blacklist/entries') return asHttp(await ctx.service.addEntry({ targetId: body.targetId, reason: body.reason, ttlDays: body.ttlDays, dryRun: body.dryRun === true, actor }));
    match = ctx.path.match(/^\/api\/blacklist\/entries\/([A-Za-z0-9_-]{4,120})\/revoke$/);
    if (match) return asHttp(await ctx.service.revokeEntry({ entryId: match[1]!, reason: body.reason, dryRun: body.dryRun === true, actor }));
    if (ctx.path === '/api/blacklist/whitelist') return asHttp(await ctx.service.addWhitelist({ targetId: body.targetId, reason: body.reason, staffExempt: body.staffExempt, ttlDays: body.ttlDays, dryRun: body.dryRun === true, actor }));
    match = ctx.path.match(/^\/api\/blacklist\/whitelist\/([A-Za-z0-9_-]{4,120})\/revoke$/);
    if (match) return asHttp(await ctx.service.revokeWhitelist({ whitelistId: match[1]!, dryRun: body.dryRun === true, actor }));
    if (ctx.path === '/api/blacklist/opt-in') return asHttp(await setBlacklistGuildOptIn(ctx.prisma, { botId: body.botId, guildId: body.guildId, enabled: body.enabled, dryRun: body.dryRun === true }));
    return { status: 404, body: { error: 'route blacklist inconnue' } };
  } catch {
    return { status: 503, body: { error: 'blacklist indisponible' } };
  }
}
