import { prisma } from '@nomite/database';
import { z } from 'zod';

/** Ledger des tickets : clés d'unicité, formulaires validés et journal d'événements. */
export const TICKET_STATUSES = ['open', 'closed'] as const;
export const ticketStatusSchema = z.enum(TICKET_STATUSES);
export type TicketStatus = z.infer<typeof ticketStatusSchema>;

export const TICKET_EVENT_TYPES = [
  'created',
  'closed',
  'form_submitted',
  'reconciled_channel_missing',
  'reconciled_active_key',
  'claimed',
  'released',
  'transcript_created',
] as const;
export const ticketEventTypeSchema = z.enum(TICKET_EVENT_TYPES);
export type TicketEventType = z.infer<typeof ticketEventTypeSchema>;

export const ticketFormFieldSchema = z.object({
  id: z.string().trim().min(1).max(40).regex(/^[a-z0-9_-]+$/),
  label: z.string().trim().min(1).max(120),
  placeholder: z.string().trim().max(200).optional(),
  required: z.boolean().default(false),
  maxLength: z.number().int().min(1).max(1000).default(400),
  style: z.enum(['short', 'paragraph']).default('short'),
});
export type TicketFormField = z.infer<typeof ticketFormFieldSchema>;

export const ticketFormInputSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().max(500).default(''),
    fields: z.array(ticketFormFieldSchema).min(1).max(10),
    enabled: z.boolean().default(true),
  })
  .superRefine((value, ctx) => {
    const seen = new Set<string>();
    value.fields.forEach((field, index) => {
      if (seen.has(field.id)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['fields', index, 'id'], message: 'identifiant de champ en double' });
      }
      seen.add(field.id);
    });
  });
export type TicketFormInput = z.infer<typeof ticketFormInputSchema>;

export const ticketDtoSchema = z.object({
  id: z.string().min(1),
  botId: z.string().min(1),
  guildId: z.string().min(1),
  channelId: z.string().min(1),
  userId: z.string().min(1),
  subject: z.string(),
  status: ticketStatusSchema,
  activeKey: z.string().nullable().optional(),
  idempotencyKey: z.string().nullable().optional(),
  formId: z.string().nullable().optional(),
  formData: z.unknown().optional(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date().optional(),
  closedAt: z.coerce.date().nullable().optional(),
  claimedById: z.string().nullable().optional(),
  claimedAt: z.coerce.date().nullable().optional(),
});
export type TicketDto = z.infer<typeof ticketDtoSchema>;

export const ticketFormDtoSchema = z.object({
  id: z.string().min(1),
  botId: z.string().min(1),
  guildId: z.string().min(1),
  name: z.string().min(1),
  description: z.string(),
  fields: z.array(ticketFormFieldSchema),
  enabled: z.boolean(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
export type TicketFormDto = z.infer<typeof ticketFormDtoSchema>;

export const ticketEventDtoSchema = z.object({
  id: z.string().min(1),
  ticketId: z.string().min(1),
  type: ticketEventTypeSchema,
  actorId: z.string().nullable().optional(),
  payload: z.unknown().optional(),
  createdAt: z.coerce.date(),
});
export type TicketEventDto = z.infer<typeof ticketEventDtoSchema>;

export const ticketTranscriptDtoSchema = z.object({
  id: z.string().min(1),
  ticketId: z.string().min(1),
  botId: z.string().min(1),
  guildId: z.string().min(1),
  channelId: z.string().min(1),
  format: z.string().default('text'),
  content: z.string().max(20_000),
  messageCount: z.number().int().min(0),
  truncated: z.boolean(),
  createdAt: z.coerce.date(),
  expiresAt: z.coerce.date(),
});
export type TicketTranscriptDto = z.infer<typeof ticketTranscriptDtoSchema>;

/** Un seul ticket actif par membre et par serveur : clé unique en base. */
export function ticketActiveKey(botId: string, guildId: string, userId: string): string {
  return [botId, guildId, userId].join(':');
}

/** Clé d'idempotence d'une demande d'ouverture (rejeu d'interaction sans doublon). */
export function ticketIdempotencyKey(botId: string, guildId: string, userId: string, nonce: string): string {
  return ['ticket-open', botId, guildId, userId, nonce].join(':');
}

export type TicketFormAnswersResult =
  | { ok: true; data: Record<string, string> }
  | { ok: false; errors: string[] };

export function validateTicketFormAnswers(
  fields: readonly TicketFormField[],
  answers: Record<string, string | null | undefined>,
): TicketFormAnswersResult {
  const data: Record<string, string> = {};
  const errors: string[] = [];
  for (const field of fields) {
    const raw = answers[field.id];
    const value = String(raw ?? '').trim();
    if (!value) {
      if (field.required) errors.push(`Le champ « ${field.label} » est obligatoire.`);
      continue;
    }
    if (value.length > field.maxLength) {
      errors.push(`Le champ « ${field.label} » dépasse ${field.maxLength} caractères.`);
      continue;
    }
    data[field.id] = value;
  }
  return errors.length ? { ok: false, errors } : { ok: true, data };
}

export interface TicketReconcileRow {
  id: string;
  channelId: string;
  userId: string;
  status: string;
  activeKey?: string | null;
}

export interface TicketReconciliationPlan {
  orphanIds: string[];
  activeKeyBackfills: Array<{ id: string; activeKey: string }>;
}

/**
 * Planifie la réconciliation Discord/PostgreSQL : un ticket ouvert dont le salon
 * n'existe plus est clôturé, et les tickets historiques sans activeKey sont réparés
 * sans jamais créer de doublon de clé.
 */
export function planTicketReconciliation(
  rows: readonly TicketReconcileRow[],
  liveChannelIds: ReadonlySet<string>,
  botId: string,
  guildId: string,
): TicketReconciliationPlan {
  const used = new Set<string>();
  for (const row of rows) if (row.activeKey) used.add(row.activeKey);
  const orphanIds: string[] = [];
  const activeKeyBackfills: Array<{ id: string; activeKey: string }> = [];
  for (const row of rows) {
    if (row.status !== 'open') continue;
    if (!liveChannelIds.has(row.channelId)) {
      orphanIds.push(row.id);
      continue;
    }
    if (!row.activeKey) {
      const key = ticketActiveKey(botId, guildId, row.userId);
      if (used.has(key)) continue;
      used.add(key);
      activeKeyBackfills.push({ id: row.id, activeKey: key });
    }
  }
  return { orphanIds, activeKeyBackfills };
}

export async function appendTicketEvent(
  ticketId: string,
  type: TicketEventType,
  actorId?: string | null,
  payload?: Record<string, unknown> | null,
): Promise<TicketEventDto | null> {
  try {
    const parsedType = ticketEventTypeSchema.parse(type);
    const row = await prisma.ticketEvent.create({
      data: { ticketId, type: parsedType, actorId: actorId ?? null, payload: (payload ?? undefined) as never },
    });
    return ticketEventDtoSchema.parse(row);
  } catch {
    return null;
  }
}

export async function findOpenTicketForUser(botId: string, guildId: string, userId: string): Promise<TicketDto | null> {
  try {
    const row = await prisma.ticket.findFirst({
      where: { botId, guildId, userId, status: 'open' },
      orderBy: { createdAt: 'desc' },
    });
    return row ? ticketDtoSchema.parse(row) : null;
  } catch {
    return null;
  }
}

export interface OpenTicketInput {
  botId: string;
  guildId: string;
  channelId: string;
  userId: string;
  subject: string;
  idempotencyKey?: string | null;
  formId?: string | null;
  formData?: unknown;
}

export interface OpenTicketResult {
  ticket: TicketDto | null;
  duplicate: boolean;
  alreadyOpen: boolean;
}

/** Crée le ticket de façon idempotente : activeKey et idempotencyKey sont uniques. */
export async function openTicketRecord(input: OpenTicketInput): Promise<OpenTicketResult> {
  const activeKey = ticketActiveKey(input.botId, input.guildId, input.userId);
  const idempotencyKey = input.idempotencyKey?.trim() || null;
  const findExisting = async () => {
    const OR: Array<Record<string, unknown>> = [{ activeKey, status: 'open' }];
    if (idempotencyKey) OR.push({ idempotencyKey });
    return prisma.ticket.findFirst({ where: { OR } as never, orderBy: { createdAt: 'desc' } });
  };
  try {
    const existing = await findExisting();
    if (existing) {
      const ticket = ticketDtoSchema.parse(existing);
      return { ticket, duplicate: true, alreadyOpen: ticket.status === 'open' };
    }
    const row = await prisma.ticket.create({
      data: {
        botId: input.botId,
        guildId: input.guildId,
        channelId: input.channelId,
        userId: input.userId,
        subject: input.subject,
        status: 'open',
        activeKey,
        idempotencyKey,
        formId: input.formId ?? null,
        formData: (input.formData ?? undefined) as never,
      },
    });
    const ticket = ticketDtoSchema.parse(row);
    await appendTicketEvent(ticket.id, 'created', input.userId, {
      channelId: ticket.channelId,
      subject: ticket.subject,
      formId: ticket.formId ?? null,
    });
    return { ticket, duplicate: false, alreadyOpen: false };
  } catch {
    const existing = await findExisting().catch(() => null);
    if (existing) {
      const ticket = ticketDtoSchema.parse(existing);
      return { ticket, duplicate: true, alreadyOpen: ticket.status === 'open' };
    }
    return { ticket: null, duplicate: false, alreadyOpen: false };
  }
}


export interface SaveTicketTranscriptInput {
  ticketId: string;
  botId: string;
  guildId: string;
  channelId: string;
  content: string;
  messageCount: number;
  truncated: boolean;
  expiresAt: Date;
}

/** Enregistre le transcript texte borné d'un ticket, remplacé le cas échéant. */
export async function saveTicketTranscript(input: SaveTicketTranscriptInput): Promise<TicketTranscriptDto | null> {
  try {
    const content = input.content.slice(0, 20_000);
    const row = await prisma.ticketTranscript.upsert({
      where: { ticketId: input.ticketId },
      update: { format: 'text', content, messageCount: input.messageCount, truncated: input.truncated, expiresAt: input.expiresAt },
      create: {
        ticketId: input.ticketId,
        botId: input.botId,
        guildId: input.guildId,
        channelId: input.channelId,
        format: 'text',
        content,
        messageCount: input.messageCount,
        truncated: input.truncated,
        expiresAt: input.expiresAt,
      },
    });
    return ticketTranscriptDtoSchema.parse(row);
  } catch {
    return null;
  }
}

export async function purgeExpiredTicketTranscripts(now: number = Date.now()): Promise<number> {
  try {
    const result = await prisma.ticketTranscript.deleteMany({ where: { expiresAt: { lt: new Date(now) } } });
    return result.count;
  } catch {
    return 0;
  }
}

export interface ClaimTicketResult {
  ok: boolean;
  claimedById?: string | null;
  reason?: 'not_found' | 'already_claimed' | 'not_claimed' | 'not_owner';
}

/** Prend en charge un ticket ouvert ; un gestionnaire peut réattribuer un ticket déjà pris. */
export async function claimTicketRecord(input: { ticketId: string; actorId: string; reassign?: boolean }): Promise<ClaimTicketResult> {
  try {
    const ticket = await prisma.ticket.findUnique({ where: { id: input.ticketId }, select: { id: true, status: true, claimedById: true } });
    if (!ticket || ticket.status !== 'open') return { ok: false, reason: 'not_found' };
    if (ticket.claimedById && ticket.claimedById !== input.actorId && !input.reassign) {
      return { ok: false, claimedById: ticket.claimedById, reason: 'already_claimed' };
    }
    const updated = await prisma.ticket.update({
      where: { id: ticket.id },
      data: { claimedById: input.actorId, claimedAt: new Date() },
      select: { claimedById: true },
    });
    await appendTicketEvent(ticket.id, 'claimed', input.actorId, { claimedById: updated.claimedById ?? input.actorId });
    return { ok: true, claimedById: updated.claimedById ?? input.actorId };
  } catch {
    return { ok: false, reason: 'not_found' };
  }
}

export async function releaseTicketRecord(input: { ticketId: string; actorId: string; force?: boolean }): Promise<ClaimTicketResult> {
  try {
    const ticket = await prisma.ticket.findUnique({ where: { id: input.ticketId }, select: { id: true, status: true, claimedById: true } });
    if (!ticket || ticket.status !== 'open') return { ok: false, reason: 'not_found' };
    if (!ticket.claimedById) return { ok: false, reason: 'not_claimed' };
    if (ticket.claimedById !== input.actorId && !input.force) return { ok: false, claimedById: ticket.claimedById, reason: 'not_owner' };
    await prisma.ticket.update({ where: { id: ticket.id }, data: { claimedById: null, claimedAt: null } });
    await appendTicketEvent(ticket.id, 'released', input.actorId, { previousClaimedById: ticket.claimedById });
    return { ok: true, claimedById: null };
  } catch {
    return { ok: false, reason: 'not_found' };
  }
}

export interface CloseTicketInput {
  ticketId: string;
  actorId?: string | null;
  reason?: string;
  eventType?: TicketEventType;
  payload?: Record<string, unknown> | null;
}

/** Clôture un ticket ouvert, libère activeKey et inscrit l'événement au ledger. */
export async function closeTicketRecord(input: CloseTicketInput): Promise<boolean> {
  try {
    const ticket = await prisma.ticket.findUnique({
      where: { id: input.ticketId },
      select: { id: true, status: true },
    });
    if (!ticket || ticket.status !== 'open') return false;
    const updated = await prisma.ticket.updateMany({
      where: { id: ticket.id, status: 'open' },
      data: { status: 'closed', activeKey: null, closedAt: new Date() },
    });
    if (updated.count === 0) return false;
    await appendTicketEvent(
      ticket.id,
      input.eventType ?? 'closed',
      input.actorId ?? null,
      { reason: input.reason ?? null, ...(input.payload ?? {}) },
    );
    return true;
  } catch {
    return false;
  }
}

export async function closeTicketsForChannel(
  botId: string,
  guildId: string,
  channelId: string,
  reason = 'salon supprimé',
): Promise<number> {
  try {
    const rows = await prisma.ticket.findMany({
      where: { botId, guildId, channelId, status: 'open' },
      select: { id: true },
    });
    let closed = 0;
    for (const row of rows) {
      const ok = await closeTicketRecord({
        ticketId: row.id,
        actorId: null,
        reason,
        eventType: 'reconciled_channel_missing',
        payload: { channelId },
      });
      if (ok) closed += 1;
    }
    return closed;
  } catch {
    return 0;
  }
}

export async function reconcileGuildTickets(
  botId: string,
  guildId: string,
  liveChannelIds: Iterable<string>,
): Promise<{ closedOrphans: number; backfilled: number }> {
  try {
    const live = new Set<string>(liveChannelIds);
    const rows = await prisma.ticket.findMany({
      where: { botId, guildId, status: 'open' },
      select: { id: true, channelId: true, userId: true, status: true, activeKey: true },
    });
    const plan = planTicketReconciliation(rows, live, botId, guildId);
    let closedOrphans = 0;
    let backfilled = 0;
    for (const id of plan.orphanIds) {
      const row = rows.find((r) => r.id === id);
      if (!row) continue;
      const result = await prisma.ticket
        .updateMany({ where: { id, status: 'open' }, data: { status: 'closed', activeKey: null, closedAt: new Date() } })
        .catch(() => null);
      if (result && result.count > 0) {
        closedOrphans += result.count;
        await appendTicketEvent(id, 'reconciled_channel_missing', null, { channelId: row.channelId });
      }
    }
    for (const backfill of plan.activeKeyBackfills) {
      const result = await prisma.ticket
        .updateMany({ where: { id: backfill.id, status: 'open', activeKey: null }, data: { activeKey: backfill.activeKey } })
        .catch(() => null);
      if (result && result.count > 0) {
        backfilled += result.count;
        await appendTicketEvent(backfill.id, 'reconciled_active_key', null, { activeKey: backfill.activeKey });
      }
    }
    return { closedOrphans, backfilled };
  } catch {
    return { closedOrphans: 0, backfilled: 0 };
  }
}

export interface UpsertTicketFormInput {
  botId: string;
  guildId: string;
  name: string;
  description?: string;
  fields: unknown;
  enabled?: boolean;
}

export async function upsertTicketForm(input: UpsertTicketFormInput): Promise<TicketFormDto | null> {
  const parsed = ticketFormInputSchema.safeParse({
    name: input.name,
    description: input.description ?? '',
    fields: input.fields,
    enabled: input.enabled ?? true,
  });
  if (!parsed.success) return null;
  try {
    const row = await prisma.ticketForm.upsert({
      where: { botId_guildId_name: { botId: input.botId, guildId: input.guildId, name: parsed.data.name } },
      update: {
        description: parsed.data.description,
        fields: parsed.data.fields as never,
        enabled: parsed.data.enabled,
      },
      create: {
        botId: input.botId,
        guildId: input.guildId,
        name: parsed.data.name,
        description: parsed.data.description,
        fields: parsed.data.fields as never,
        enabled: parsed.data.enabled,
      },
    });
    return ticketFormDtoSchema.parse(row);
  } catch {
    return null;
  }
}

export async function listTicketForms(botId: string, guildId: string): Promise<TicketFormDto[]> {
  try {
    const rows = await prisma.ticketForm.findMany({ where: { botId, guildId }, orderBy: { name: 'asc' } });
    return rows.flatMap((row) => {
      const parsed = ticketFormDtoSchema.safeParse(row);
      return parsed.success ? [parsed.data] : [];
    });
  } catch {
    return [];
  }
}

export async function attachTicketFormAnswers(input: {
  ticketId: string;
  formId: string;
  actorId?: string | null;
  answers: Record<string, string | null | undefined>;
}): Promise<{ ok: boolean; errors: string[] }> {
  try {
    const [ticket, form] = await Promise.all([
      prisma.ticket.findUnique({ where: { id: input.ticketId } }),
      prisma.ticketForm.findUnique({ where: { id: input.formId } }),
    ]);
    if (!ticket || !form) return { ok: false, errors: ['ticket ou formulaire introuvable'] };
    const fields = z.array(ticketFormFieldSchema).safeParse(form.fields);
    if (!fields.success) return { ok: false, errors: ['formulaire invalide'] };
    const validation = validateTicketFormAnswers(fields.data, input.answers);
    if (!validation.ok) return { ok: false, errors: validation.errors };
    await prisma.ticket.update({
      where: { id: ticket.id },
      data: { formId: form.id, formData: validation.data as never },
    });
    await appendTicketEvent(ticket.id, 'form_submitted', input.actorId ?? ticket.userId, { formId: form.id });
    return { ok: true, errors: [] };
  } catch {
    return { ok: false, errors: ['enregistrement impossible'] };
  }
}
