import { prisma as databasePrisma } from '@nomite/database';
import {
  accountAllowsOverdraft,
  economyAccountId,
  isEconomyAccountKind,
  type EconomyAccountKind,
  type LedgerCommitResult,
  type LedgerTransactionRecord,
  type PostLedgerTransactionInput,
} from './ledger';

import type { Prisma } from '@prisma/client';
import type { EconomyWalletStore } from './wallet';

type PrismaLike = typeof databasePrisma;

class InsufficientFundsError extends Error {}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2002';
}

export function createPrismaEconomyStore(db: PrismaLike = databasePrisma): EconomyWalletStore {
  return {
    async findTransactionByIdempotencyKey(idempotencyKey: string): Promise<LedgerTransactionRecord | null> {
      const row = await db.economyTransaction.findUnique({
        where: { idempotencyKey },
        include: { entries: { include: { account: true } } },
      });
      if (!row) return null;
      return {
        id: row.id,
        botId: row.botId,
        guildId: row.guildId,
        type: row.type,
        idempotencyKey: row.idempotencyKey,
        actorId: row.actorId,
        reason: row.reason,
        createdAt: row.createdAt,
        lines: row.entries.map((entry) => ({
          account: {
            botId: entry.account.botId,
            guildId: entry.account.guildId,
            kind: (isEconomyAccountKind(entry.account.kind) ? entry.account.kind : 'wallet') as EconomyAccountKind,
            ownerId: entry.account.ownerId,
          },
          delta: entry.delta,
        })),
      };
    },

    async commitTransaction(input: PostLedgerTransactionInput): Promise<LedgerCommitResult> {
      try {
        return await db.$transaction(async (tx): Promise<LedgerCommitResult> => {
          const existing = await tx.economyTransaction.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } });
          if (existing) return { ok: false, reason: 'duplicate', transactionId: existing.id };
          const created = await tx.economyTransaction.create({
            data: {
              botId: input.botId,
              guildId: input.guildId,
              type: input.type,
              idempotencyKey: input.idempotencyKey,
              actorId: input.actorId ?? null,
              reason: input.reason ?? null,
              createdAt: input.createdAt ?? new Date(),
            },
          });
          for (let i = 0; i < input.lines.length; i += 1) {
            const line = input.lines[i];
            if (!line) continue;
            const id = economyAccountId(line.account);
            const account = await tx.economyAccount.upsert({
              where: { id },
              update: {},
              create: {
                id,
                botId: line.account.botId,
                guildId: line.account.guildId,
                kind: line.account.kind,
                ownerId: line.account.ownerId,
                balance: 0,
                allowNegative: accountAllowsOverdraft(line.account.kind),
              },
            });
            if (line.delta < 0 && !account.allowNegative) {
              const updated = await tx.economyAccount.updateMany({
                where: { id, balance: { gte: -line.delta } },
                data: { balance: { increment: line.delta } },
              });
              if (updated.count !== 1) throw new InsufficientFundsError();
            } else {
              await tx.economyAccount.update({ where: { id }, data: { balance: { increment: line.delta } } });
            }
            await tx.economyLedgerEntry.create({ data: { transactionId: created.id, accountId: id, delta: line.delta } });
          }
          return { ok: true, transactionId: created.id };
        });
      } catch (err) {
        if (err instanceof InsufficientFundsError) return { ok: false, reason: 'insufficient_funds' };
        if (isUniqueViolation(err)) {
          const existing = await db.economyTransaction.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } });
          return existing ? { ok: false, reason: 'duplicate', transactionId: existing.id } : { ok: false, reason: 'duplicate' };
        }
        throw err;
      }
    },

    async getBalance(account) {
      const row = await db.economyAccount.findUnique({ where: { id: economyAccountId(account) }, select: { balance: true } });
      return row?.balance ?? 0;
    },

    async listAccountEntries(accountId, limit) {
      const capped = Number.isFinite(limit) ? Math.max(1, Math.min(200, Math.floor(limit))) : 50;
      const rows = await db.economyLedgerEntry.findMany({
        where: { accountId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: capped,
        include: { transaction: true },
      });
      return rows.map((row) => ({
        id: row.id,
        transactionId: row.transactionId,
        type: row.transaction.type,
        delta: row.delta,
        createdAt: row.createdAt,
        actorId: row.transaction.actorId,
        reason: row.transaction.reason,
      }));
    },

    async recordAudit(entry) {
      await db.auditLog.create({
        data: {
          actorId: entry.actorId,
          action: entry.action,
          target: entry.target,
          details: entry.metadata as Prisma.InputJsonValue,
        },
      });
    },
  };
}
