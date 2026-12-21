import type { Logger } from '@nomite/core';

export interface ExpirySanctionRow {
  id: string;
  botId: string;
  guildId: string;
  userId: string;
  type: string;
  status: string;
  expiresAt?: Date | string | null;
}

export interface ExpiryPrismaLike {
  sanction: {
    findMany(args: unknown): Promise<ExpirySanctionRow[]>;
    updateMany(args: unknown): Promise<{ count: number }>;
  };
}

export interface ExpiryGuildLike {
  bans: {
    fetch(userId: string): Promise<unknown | null>;
    remove(userId: string, reason?: string): Promise<unknown>;
  };
}

export interface ExpiryClientLike {
  guilds: { cache: { get(guildId: string): ExpiryGuildLike | undefined } };
}

export interface ReconcileExpiryResult {
  expired: number;
  unbanned: number;
  deferred: number;
  failed: number;
}

/**
 * Rattrapage idempotent des expirations : lève d'abord les bannissements temporaires
 * échus sur Discord, puis marque les autres sanctions expirées. Si le serveur n'est
 * pas encore en cache au démarrage, la sanction reste APPLIED et sera retentée.
 */
export async function reconcileExpiredSanctions(deps: {
  prisma: ExpiryPrismaLike;
  client: ExpiryClientLike;
  botId?: string;
  now?: number;
  logger?: Pick<Logger, 'warn'>;
}): Promise<ReconcileExpiryResult> {
  const now = deps.now ?? Date.now();
  const result: ReconcileExpiryResult = { expired: 0, unbanned: 0, deferred: 0, failed: 0 };
  let dueBans: ExpirySanctionRow[] = [];
  try {
    dueBans = await deps.prisma.sanction.findMany({
      where: {
        ...(deps.botId ? { botId: deps.botId } : {}),
        type: 'ban',
        status: { in: ['PENDING', 'APPLIED', 'UNKNOWN'] },
        expiresAt: { lt: new Date(now) },
      },
      orderBy: { expiresAt: 'asc' },
      take: 500,
    });
  } catch (err) {
    deps.logger?.warn('Expirations : lecture des bannissements impossible', { error: String(err) });
    return result;
  }

  for (const row of dueBans) {
    const guild = deps.client.guilds.cache.get(row.guildId);
    if (!guild) {
      result.deferred += 1;
      continue;
    }
    try {
      const currentBan = await guild.bans.fetch(row.userId).catch(() => null);
      if (currentBan) {
        await guild.bans.remove(row.userId, 'Bannissement temporaire expiré');
        result.unbanned += 1;
      }
      const updated = await deps.prisma.sanction.updateMany({
        where: { id: row.id, status: { in: ['PENDING', 'APPLIED', 'UNKNOWN'] } },
        data: { status: 'EXPIRED' },
      });
      result.expired += updated.count;
    } catch (err) {
      result.failed += 1;
      deps.logger?.warn('Expiration de bannissement non appliquée, nouvelle tentative prévue', {
        guildId: row.guildId, userId: row.userId, sanctionId: row.id, error: String(err),
      });
    }
  }

  try {
    const where: Record<string, unknown> = {
      status: { in: ['PENDING', 'APPLIED', 'UNKNOWN'] },
      expiresAt: { lt: new Date(now) },
      type: { not: 'ban' },
    };
    if (deps.botId) where.botId = deps.botId;
    const rest = await deps.prisma.sanction.updateMany({ where, data: { status: 'EXPIRED' } });
    result.expired += rest.count;
  } catch (err) {
    deps.logger?.warn('Expirations : mise à jour des autres sanctions impossible', { error: String(err) });
  }
  return result;
}
