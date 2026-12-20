import { prisma } from '@nomite/database';
import { z } from 'zod';

/** DTO Zod du registre AntiRaid : incidents et actions idempotentes. */
export const antiRaidIncidentStatusSchema = z.enum(['OPEN', 'CONTAINED', 'RESOLVED', 'UNKNOWN']);
export const antiRaidActionStatusSchema = z.enum(['PENDING', 'APPLIED', 'FAILED', 'UNKNOWN']);
export const antiRaidIncidentKindSchema = z.enum(['raid', 'nuke']);
export const antiRaidActionKindSchema = z.enum(['quarantine', 'timeout', 'kick', 'strip-roles', 'timeout-extra']);

export const antiRaidIncidentDtoSchema = z.object({
  id: z.string().min(1),
  botId: z.string().min(1),
  guildId: z.string().min(1),
  kind: antiRaidIncidentKindSchema,
  severity: z.string().nullable().optional(),
  status: antiRaidIncidentStatusSchema,
  correlationId: z.string().nullable().optional(),
  startedAt: z.coerce.date(),
  resolvedAt: z.coerce.date().nullable().optional(),
});
export type AntiRaidIncidentDto = z.infer<typeof antiRaidIncidentDtoSchema>;

export const antiRaidActionDtoSchema = z.object({
  id: z.string().min(1),
  incidentId: z.string().min(1),
  idempotencyKey: z.string().min(1),
  kind: antiRaidActionKindSchema,
  targetId: z.string().nullable().optional(),
  status: antiRaidActionStatusSchema,
  attempts: z.number().int().nonnegative(),
  lastError: z.string().nullable().optional(),
  startedAt: z.coerce.date().nullable().optional(),
  appliedAt: z.coerce.date().nullable().optional(),
});
export type AntiRaidActionDto = z.infer<typeof antiRaidActionDtoSchema>;

export function parseAntiRaidActionDto(input: unknown): AntiRaidActionDto {
  return antiRaidActionDtoSchema.parse(input);
}
export function parseAntiRaidIncidentDto(input: unknown): AntiRaidIncidentDto {
  return antiRaidIncidentDtoSchema.parse(input);
}

/** Détecte les timeouts : le résultat Discord est alors incertain, jamais FAILED. */
export function isTimeoutError(error: unknown): boolean {
  if (!error) return false;
  const e = error as { name?: string; code?: string; message?: string };
  const text = String(e.message ?? error).toLowerCase();
  return e.name === 'TimeoutError' || e.name === 'AbortError' || e.code === 'ETIMEDOUT' || e.code === 'UND_ERR_CONNECT_TIMEOUT' || /timeout|timed out|time out|aborted|délai dépassé/.test(text);
}
export function failureStatus(error: unknown): 'UNKNOWN' | 'FAILED' {
  return isTimeoutError(error) ? 'UNKNOWN' : 'FAILED';
}

/** Clé unique par incident, action et cible : un rejeu ne crée pas de doublon. */
export function actionIdempotencyKey(incidentId: string, kind: string, targetId: string | null | undefined): string {
  return [incidentId, kind, targetId ?? 'guild'].join(':');
}

export async function openAntiRaidIncident(botId: string, guildId: string, kind: 'raid' | 'nuke', severity?: string | null): Promise<{ id: string } | null> {
  try {
    const row = await prisma.antiRaidIncident.create({
      data: { botId, guildId, kind, severity: severity ?? null, status: 'OPEN', correlationId: [botId, guildId, kind, Date.now()].join(':') },
      select: { id: true },
    });
    return row;
  } catch {
    return null;
  }
}

export async function resolveAntiRaidIncident(incidentId: string | null | undefined): Promise<void> {
  if (!incidentId) return;
  await prisma.antiRaidIncident
    .updateMany({ where: { id: incidentId, status: { in: ['OPEN', 'CONTAINED', 'UNKNOWN'] } }, data: { status: 'RESOLVED', resolvedAt: new Date() } })
    .catch(() => {});
}

export interface AntiRaidActionStart {
  key: string;
  skip: boolean;
  id?: string;
}

/** Réserve l'action ; renvoie skip=true si elle est déjà APPLIED (jamais rejouée). */
export async function beginAntiRaidAction(incidentId: string, kind: string, targetId: string | null | undefined): Promise<AntiRaidActionStart> {
  const key = actionIdempotencyKey(incidentId, kind, targetId);
  try {
    let row = await prisma.antiRaidAction.findUnique({ where: { idempotencyKey: key } });
    if (!row) {
      try {
        row = await prisma.antiRaidAction.create({
          data: { incidentId, idempotencyKey: key, kind, targetId: targetId ?? null, status: 'PENDING', attempts: 1, startedAt: new Date() },
        });
      } catch {
        row = await prisma.antiRaidAction.findUnique({ where: { idempotencyKey: key } });
      }
    }
    if (row?.status === 'APPLIED') return { key, skip: true, id: row.id };
    if (row) {
      try {
        row = await prisma.antiRaidAction.update({
          where: { id: row.id },
          data: { status: 'PENDING', attempts: { increment: 1 }, startedAt: new Date(), lastError: null },
        });
      } catch { /* poursuite sans verrou */ }
    }
    return { key, skip: false, id: row?.id };
  } catch {
    return { key, skip: false };
  }
}

export async function completeAntiRaidAction(key: string): Promise<void> {
  await prisma.antiRaidAction
    .updateMany({ where: { idempotencyKey: key, status: { in: ['PENDING', 'UNKNOWN'] } }, data: { status: 'APPLIED', appliedAt: new Date(), lastError: null } })
    .catch(() => {});
}

export async function failAntiRaidAction(key: string, error: unknown): Promise<'UNKNOWN' | 'FAILED'> {
  const status = failureStatus(error);
  await prisma.antiRaidAction
    .updateMany({ where: { idempotencyKey: key, status: { in: ['PENDING', 'UNKNOWN'] } }, data: { status, lastError: String(error).slice(0, 500) } })
    .catch(() => {});
  return status;
}

export interface ReloadedIncident {
  id: string;
  guildId: string;
  kind: string;
  status: string;
  applied: number;
  unknown: number;
  pending: number;
}

/**
 * Rechargement au démarrage : les actions PENDING interrompues deviennent UNKNOWN,
 * les actions APPLIED sont seulement comptées et ne sont jamais rejouées.
 */
export async function reloadAntiRaidLedger(botId: string): Promise<{ incidents: ReloadedIncident[]; recoveredPending: number; appliedSkipped: number }> {
  try {
    const pending = await prisma.antiRaidAction.findMany({ where: { status: 'PENDING', incident: { botId } }, select: { id: true } });
    let recoveredPending = 0;
    for (const p of pending) {
      const res = await prisma.antiRaidAction.updateMany({ where: { id: p.id, status: 'PENDING' }, data: { status: 'UNKNOWN', lastError: 'interrompu au redémarrage' } }).catch(() => ({ count: 0 }));
      recoveredPending += res.count;
    }
    const rows = await prisma.antiRaidIncident.findMany({
      where: { botId, status: { in: ['OPEN', 'CONTAINED', 'UNKNOWN'] } },
      include: { actions: { select: { status: true } } },
      orderBy: { startedAt: 'desc' },
    });
    let appliedSkipped = 0;
    const incidents = rows.map((i) => {
      const applied = i.actions.filter((a) => a.status === 'APPLIED').length;
      appliedSkipped += applied;
      return {
        id: i.id,
        guildId: i.guildId,
        kind: i.kind,
        status: i.status,
        applied,
        unknown: i.actions.filter((a) => a.status === 'UNKNOWN').length,
        pending: i.actions.filter((a) => a.status === 'PENDING').length,
      };
    });
    return { incidents, recoveredPending, appliedSkipped };
  } catch {
    return { incidents: [], recoveredPending: 0, appliedSkipped: 0 };
  }
}
