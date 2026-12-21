import { prisma } from '@nomite/database';
import { z } from 'zod';

/** Cycle de vie d'une sanction du casier de modération. */
export const SANCTION_STATUSES = ['PENDING', 'APPLIED', 'FAILED', 'UNKNOWN', 'REVOKED', 'EXPIRED'] as const;
export const sanctionStatusSchema = z.enum(SANCTION_STATUSES);
export type SanctionStatus = z.infer<typeof sanctionStatusSchema>;

export const sanctionDtoSchema = z.object({
  id: z.string().min(1),
  botId: z.string().min(1),
  guildId: z.string().min(1),
  userId: z.string().min(1),
  moderatorId: z.string().min(1),
  type: z.string().min(1),
  reason: z.string(),
  status: sanctionStatusSchema,
  idempotencyKey: z.string().nullable().optional(),
  appliedAt: z.coerce.date().nullable().optional(),
  expiresAt: z.coerce.date().nullable().optional(),
  revokedAt: z.coerce.date().nullable().optional(),
  lastError: z.string().nullable().optional(),
  caseNumber: z.number().int().positive().nullable().optional(),
  createdAt: z.coerce.date(),
});
export type SanctionDto = z.infer<typeof sanctionDtoSchema>;

/** Référence lisible et stable d'un dossier de modération. */
export function formatCaseNumber(caseNumber: number | null | undefined): string {
  return typeof caseNumber === 'number' && caseNumber > 0 ? '#' + caseNumber : '#?';
}

export const sanctionNoteSchema = z.object({
  id: z.string().min(1),
  sanctionId: z.string().min(1),
  authorId: z.string().min(1),
  content: z.string().trim().min(1).max(2000),
  createdAt: z.coerce.date(),
});
export type SanctionNoteDto = z.infer<typeof sanctionNoteSchema>;

const TRANSITIONS: Record<SanctionStatus, readonly SanctionStatus[]> = {
  PENDING: ['APPLIED', 'FAILED', 'UNKNOWN', 'REVOKED', 'EXPIRED'],
  APPLIED: ['REVOKED', 'EXPIRED'],
  FAILED: ['PENDING', 'APPLIED', 'REVOKED', 'EXPIRED'],
  UNKNOWN: ['APPLIED', 'FAILED', 'REVOKED', 'EXPIRED'],
  REVOKED: [],
  EXPIRED: [],
};

export function canTransitionSanction(from: SanctionStatus, to: SanctionStatus): boolean {
  return TRANSITIONS[from].includes(to);
}
export function isTerminalSanctionStatus(status: SanctionStatus): boolean {
  return status === 'REVOKED' || status === 'EXPIRED';
}
/** Une sanction encore appliquée dont la date de fin est dépassée devient EXPIRED. */
export function effectiveSanctionStatus(status: SanctionStatus, expiresAt: Date | string | null | undefined, now: number = Date.now()): SanctionStatus {
  if (status === 'APPLIED' && expiresAt) {
    const end = expiresAt instanceof Date ? expiresAt.getTime() : Date.parse(expiresAt);
    if (Number.isFinite(end) && now > end) return 'EXPIRED';
  }
  return status;
}
export function sanctionFailureStatus(error: unknown): 'UNKNOWN' | 'FAILED' {
  const e = error as { name?: string; code?: string; message?: string } | null;
  const text = String(e?.message ?? error ?? '').toLowerCase();
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError' || e?.code === 'ETIMEDOUT' || /timeout|timed out|aborted|délai dépassé/.test(text)) return 'UNKNOWN';
  return 'FAILED';
}
/** Clé idempotente d'une sanction automatique issue d'un avertissement source. */
export function escalationIdempotencyKey(sourceWarnId: string, action: string, warns: number): string {
  return ['auto', sourceWarnId, action, String(warns)].join(':');
}

export interface BeginSanctionInput {
  botId: string;
  guildId: string;
  userId: string;
  moderatorId: string;
  type: string;
  reason: string;
  idempotencyKey?: string | null;
  expiresAt?: Date | null;
}
export interface BeginSanctionResult {
  id: string | null;
  skip: boolean;
  duplicate: boolean;
  status: string | null;
}

/**
 * Ouvre une sanction PENDING. Avec idempotencyKey, une sanction APPLIED/UNKNOWN/
 * REVOKED/EXPIRED existante est signalée skip=true et ne sera jamais rejouée.
 */
export async function beginSanction(input: BeginSanctionInput): Promise<BeginSanctionResult> {
  const key = input.idempotencyKey ?? null;
  try {
    if (key) {
      const existing = await prisma.sanction.findUnique({ where: { idempotencyKey: key } });
      if (existing) {
        if (['APPLIED', 'UNKNOWN', 'REVOKED', 'EXPIRED'].includes(existing.status)) {
          return { id: existing.id, skip: true, duplicate: true, status: existing.status };
        }
        await prisma.sanction.update({ where: { id: existing.id }, data: { status: 'PENDING', lastError: null, appliedAt: null } }).catch(() => {});
        return { id: existing.id, skip: false, duplicate: true, status: 'PENDING' };
      }
    }
    const row = await prisma.sanction.create({
      data: {
        botId: input.botId, guildId: input.guildId, userId: input.userId, moderatorId: input.moderatorId,
        type: input.type, reason: input.reason, status: 'PENDING', idempotencyKey: key, expiresAt: input.expiresAt ?? null,
      },
      select: { id: true },
    });
    return { id: row.id, skip: false, duplicate: false, status: 'PENDING' };
  } catch (err) {
    if (key) {
      const existing = await prisma.sanction.findUnique({ where: { idempotencyKey: key } }).catch(() => null);
      if (existing) return { id: existing.id, skip: ['APPLIED', 'UNKNOWN', 'REVOKED', 'EXPIRED'].includes(existing.status), duplicate: true, status: existing.status };
    }
    return { id: null, skip: false, duplicate: false, status: null };
  }
}

export async function completeSanction(id: string): Promise<boolean> {
  try {
    const r = await prisma.sanction.updateMany({ where: { id, status: { in: ['PENDING', 'UNKNOWN', 'FAILED'] } }, data: { status: 'APPLIED', appliedAt: new Date(), lastError: null } });
    return r.count > 0;
  } catch { return false; }
}

export async function failSanction(id: string, error: unknown): Promise<'UNKNOWN' | 'FAILED'> {
  const status = sanctionFailureStatus(error);
  await prisma.sanction.updateMany({ where: { id, status: { in: ['PENDING', 'UNKNOWN'] } }, data: { status, lastError: String(error).slice(0, 500) } }).catch(() => {});
  return status;
}

export async function revokeSanction(id: string): Promise<boolean> {
  try {
    const r = await prisma.sanction.updateMany({ where: { id, status: { not: 'REVOKED' } }, data: { status: 'REVOKED', revokedAt: new Date() } });
    return r.count > 0;
  } catch { return false; }
}

export async function expireDueSanctions(botId?: string, now: number = Date.now()): Promise<number> {
  try {
    // Les bannissements temporaires sont levés Discord avant d'être marqués EXPIRED.
    const where: Record<string, unknown> = { status: { in: ['PENDING', 'APPLIED', 'UNKNOWN'] }, expiresAt: { lt: new Date(now) }, type: { not: 'ban' } };
    if (botId) where.botId = botId;
    const r = await prisma.sanction.updateMany({ where: where as never, data: { status: 'EXPIRED' } });
    return r.count;
  } catch { return 0; }
}

export async function addSanctionNote(input: { sanctionId: string; authorId: string; content: string }): Promise<SanctionNoteDto | null> {
  const content = input.content.trim();
  if (!content) return null;
  try {
    const row = await prisma.sanctionNote.create({ data: { sanctionId: input.sanctionId, authorId: input.authorId, content: content.slice(0, 2000) } });
    return sanctionNoteSchema.parse(row);
  } catch { return null; }
}
export async function listSanctionNotes(sanctionId: string): Promise<SanctionNoteDto[]> {
  try {
    const rows = await prisma.sanctionNote.findMany({ where: { sanctionId }, orderBy: { createdAt: 'asc' } });
    return rows.map((r) => sanctionNoteSchema.parse(r));
  } catch { return []; }
}
