import { prisma as databasePrisma } from '@nomite/database';
import { levelFromXp } from './level';
import type { LevelLedgerStore } from './ledger';

type PrismaLike = typeof databasePrisma;

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2002';
}

export function createPrismaLevelLedgerStore(db: PrismaLike = databasePrisma): LevelLedgerStore {
  return {
    async hasXpGrant(idempotencyKey) {
      const row = await db.xpGrant.findUnique({ where: { idempotencyKey }, select: { id: true } });
      return Boolean(row);
    },
    async lastXpGrantAt(botId, guildId, userId) {
      const row = await db.xpGrant.findFirst({
        where: { botId, guildId, userId },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      });
      return row?.createdAt ?? null;
    },
    async dailyXp(botId, guildId, userId, dayKey) {
      const agg = await db.xpGrant.aggregate({
        where: { botId, guildId, userId, dayKey },
        _sum: { amount: true },
      });
      return agg._sum.amount ?? 0;
    },
    async commitXpGrant(record) {
      try {
        return await db.$transaction(async (tx) => {
          await tx.xpGrant.create({
            data: {
              botId: record.botId,
              guildId: record.guildId,
              userId: record.userId,
              messageId: record.messageId,
              amount: record.amount,
              dayKey: record.dayKey,
              idempotencyKey: record.idempotencyKey,
              createdAt: record.createdAt,
            },
          });
          const level = await tx.level.upsert({
            where: { botId_guildId_userId: { botId: record.botId, guildId: record.guildId, userId: record.userId } },
            update: { xp: { increment: record.amount }, messages: { increment: 1 } },
            create: { botId: record.botId, guildId: record.guildId, userId: record.userId, xp: record.amount, messages: 1 },
          });
          return { xp: level.xp, level: levelFromXp(level.xp) };
        });
      } catch (err) {
        if (isUniqueViolation(err)) return null;
        throw err;
      }
    },
    async getXp(botId, guildId, userId) {
      const row = await db.level.findUnique({
        where: { botId_guildId_userId: { botId, guildId, userId } },
        select: { xp: true },
      });
      return row?.xp ?? 0;
    },
    async hasRewardGrant(idempotencyKey) {
      const row = await db.levelReward.findUnique({ where: { idempotencyKey }, select: { id: true } });
      return Boolean(row);
    },
    async commitRewardGrant(record) {
      try {
        await db.levelReward.create({
          data: {
            botId: record.botId,
            guildId: record.guildId,
            userId: record.userId,
            roleId: record.roleId,
            level: record.level,
            idempotencyKey: record.idempotencyKey,
            grantedAt: record.grantedAt,
          },
        });
        return true;
      } catch (err) {
        if (isUniqueViolation(err)) return false;
        throw err;
      }
    },
  };
}
