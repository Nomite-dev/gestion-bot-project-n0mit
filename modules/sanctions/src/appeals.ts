import { prisma } from '@nomite/database';
import { z } from 'zod';

export const APPEAL_STATUSES = ['OPEN', 'ACCEPTED', 'REFUSED', 'WITHDRAWN'] as const;
export const appealStatusSchema = z.enum(APPEAL_STATUSES);
export type AppealStatus = z.infer<typeof appealStatusSchema>;

export const appealDtoSchema = z.object({
  id: z.string().min(1),
  botId: z.string().min(1),
  guildId: z.string().min(1),
  sanctionId: z.string().min(1),
  caseNumber: z.number().int().positive(),
  userId: z.string().min(1),
  reason: z.string(),
  status: appealStatusSchema,
  reviewerId: z.string().nullable().optional(),
  reviewNote: z.string().nullable().optional(),
  createdAt: z.coerce.date(),
  reviewedAt: z.coerce.date().nullable().optional(),
});
export type AppealDto = z.infer<typeof appealDtoSchema>;

const APPEAL_TRANSITIONS: Record<AppealStatus, readonly AppealStatus[]> = {
  OPEN: ['ACCEPTED', 'REFUSED', 'WITHDRAWN'],
  ACCEPTED: [],
  REFUSED: [],
  WITHDRAWN: [],
};

export function canTransitionAppeal(from: AppealStatus, to: AppealStatus): boolean {
  return APPEAL_TRANSITIONS[from].includes(to);
}

/** Accepte un numéro de cas saisi avec ou sans dièse, ou un entier positif. */
export function normalizeCaseNumber(value: string | number | null | undefined): number {
  if (typeof value === 'number') return Number.isInteger(value) && value > 0 ? value : 0;
  const digits = String(value ?? '').trim().replace(/^#/, '');
  if (!/^[0-9]+$/.test(digits)) return 0;
  const n = Number(digits);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

export interface AppealDbLike {
  sanction: {
    findFirst(args: unknown): Promise<any | null>;
    update(args: unknown): Promise<any>;
  };
  sanctionAppeal: {
    findFirst(args: unknown): Promise<any | null>;
    findMany(args: unknown): Promise<any[]>;
    create(args: unknown): Promise<any>;
    update(args: unknown): Promise<any>;
  };
}

export interface OpenAppealInput {
  botId: string;
  guildId: string;
  caseNumber: number | string;
  userId: string;
  reason: string;
}

export type OpenAppealResult =
  | { ok: true; appeal: AppealDto }
  | { ok: false; code: 'invalid_case' | 'not_found' | 'not_owner' | 'already_open' | 'storage_error' };

/** Ouvre un recours lié au numéro de cas ; un seul recours ouvert par membre et par cas. */
export async function openAppeal(input: OpenAppealInput, db: AppealDbLike = prisma as unknown as AppealDbLike): Promise<OpenAppealResult> {
  const caseNumber = normalizeCaseNumber(input.caseNumber);
  if (!caseNumber) return { ok: false, code: 'invalid_case' };
  const reason = String(input.reason ?? '').trim().slice(0, 2000);
  if (!reason) return { ok: false, code: 'invalid_case' };
  try {
    const sanction = await db.sanction.findFirst({
      where: { botId: input.botId, guildId: input.guildId, caseNumber },
      select: { id: true, userId: true, status: true, caseNumber: true },
    });
    if (!sanction) return { ok: false, code: 'not_found' };
    if (sanction.userId !== input.userId) return { ok: false, code: 'not_owner' };
    const existing = await db.sanctionAppeal.findFirst({
      where: { sanctionId: sanction.id, userId: input.userId, status: 'OPEN' },
      select: { id: true },
    });
    if (existing) return { ok: false, code: 'already_open' };
    const row = await db.sanctionAppeal.create({
      data: {
        botId: input.botId, guildId: input.guildId, sanctionId: sanction.id, caseNumber,
        userId: input.userId, reason, status: 'OPEN',
      },
    });
    return { ok: true, appeal: appealDtoSchema.parse(row) };
  } catch {
    return { ok: false, code: 'storage_error' };
  }
}

export interface ReviewAppealInput {
  botId: string;
  guildId: string;
  caseNumber: number | string;
  reviewerId: string;
  decision: 'ACCEPTED' | 'REFUSED';
  note?: string;
}

export type ReviewAppealResult =
  | { ok: true; appeal: AppealDto; sanction: { id: string; userId: string; type: string; status: string } }
  | { ok: false; code: 'invalid_case' | 'not_found' | 'invalid_transition' | 'storage_error' };

/** Traite le dernier recours ouvert d'un cas ; une acceptation révoque la sanction liée. */
export async function reviewAppeal(input: ReviewAppealInput, db: AppealDbLike = prisma as unknown as AppealDbLike): Promise<ReviewAppealResult> {
  const caseNumber = normalizeCaseNumber(input.caseNumber);
  if (!caseNumber) return { ok: false, code: 'invalid_case' };
  try {
    const appeal = await db.sanctionAppeal.findFirst({
      where: { botId: input.botId, guildId: input.guildId, caseNumber, status: 'OPEN' },
      orderBy: { createdAt: 'desc' },
    });
    if (!appeal) return { ok: false, code: 'not_found' };
    const from = appeal.status as AppealStatus;
    if (!canTransitionAppeal(from, input.decision)) return { ok: false, code: 'invalid_transition' };
    const reviewedAt = new Date();
    const updated = await db.sanctionAppeal.update({
      where: { id: appeal.id },
      data: {
        status: input.decision,
        reviewerId: input.reviewerId,
        reviewNote: String(input.note ?? '').trim().slice(0, 2000) || null,
        reviewedAt,
      },
    });
    let sanction = { id: appeal.sanctionId, userId: '', type: '', status: '' };
    const current = await db.sanction.findFirst({ where: { id: appeal.sanctionId } });
    if (current) {
      sanction = { id: current.id, userId: current.userId, type: current.type, status: current.status };
      if (input.decision === 'ACCEPTED') {
        const revoked = await db.sanction.update({ where: { id: current.id }, data: { status: 'REVOKED', revokedAt: reviewedAt } });
        sanction.status = revoked.status ?? 'REVOKED';
      }
    }
    return { ok: true, appeal: appealDtoSchema.parse(updated), sanction };
  } catch {
    return { ok: false, code: 'storage_error' };
  }
}

export async function listOpenAppeals(input: { botId: string; guildId: string; take?: number }, db: AppealDbLike = prisma as unknown as AppealDbLike): Promise<AppealDto[]> {
  try {
    const rows = await db.sanctionAppeal.findMany({
      where: { botId: input.botId, guildId: input.guildId, status: 'OPEN' },
      orderBy: { createdAt: 'asc' },
      take: input.take ?? 20,
    });
    return rows.map((row) => appealDtoSchema.parse(row));
  } catch {
    return [];
  }
}
