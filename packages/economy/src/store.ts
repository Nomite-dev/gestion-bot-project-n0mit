import { prisma as databasePrisma } from '@nomite/database';
import {
  accountAllowsOverdraft,
  economyAccountId,
  isEconomyAccountKind,
  MAX_LEDGER_AMOUNT,
  type EconomyAccountKind,
  type LedgerCommitResult,
  type LedgerTransactionRecord,
  type PostLedgerTransactionInput,
} from './ledger';
import type { Prisma } from '@prisma/client';
import type { EconomyWalletStore } from './wallet';
import type { EconomyShopStore, InventoryEntry, ShopItemInput, ShopItemRecord, ShopPurchasePlan, ShopPurchaseResult } from './shop';

type PrismaLike = typeof databasePrisma;
type ShopRejectReason = 'validation' | 'unavailable' | 'out_of_stock' | 'insufficient_funds';

class InsufficientFundsError extends Error {}
class ShopRejection extends Error {
  constructor(readonly reason: ShopRejectReason) {
    super(reason);
  }
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2002';
}

export function createPrismaEconomyStore(db: PrismaLike = databasePrisma): EconomyShopStore {
  const store: EconomyWalletStore & EconomyShopStore = {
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

    async createShopItem(input: ShopItemInput): Promise<ShopItemRecord> {
      const row = await db.economyShopItem.upsert({
        where: { botId_guildId_sku: { botId: input.botId, guildId: input.guildId, sku: input.sku } },
        update: {
          name: input.name,
          description: input.description ?? null,
          price: input.price,
          stock: input.stock,
          active: input.active !== false,
        },
        create: {
          botId: input.botId,
          guildId: input.guildId,
          sku: input.sku,
          name: input.name,
          description: input.description ?? null,
          price: input.price,
          stock: input.stock,
          active: input.active !== false,
        },
      });
      return {
        id: row.id,
        botId: row.botId,
        guildId: row.guildId,
        sku: row.sku,
        name: row.name,
        description: row.description,
        price: row.price,
        stock: row.stock,
        active: row.active,
      };
    },

    async getShopItem(botId: string, guildId: string, sku: string): Promise<ShopItemRecord | null> {
      const row = await db.economyShopItem.findUnique({ where: { botId_guildId_sku: { botId, guildId, sku } } });
      if (!row) return null;
      return {
        id: row.id,
        botId: row.botId,
        guildId: row.guildId,
        sku: row.sku,
        name: row.name,
        description: row.description,
        price: row.price,
        stock: row.stock,
        active: row.active,
      };
    },

    async setShopItemActive(botId: string, guildId: string, sku: string, active: boolean): Promise<boolean> {
      const updated = await db.economyShopItem.updateMany({ where: { botId, guildId, sku }, data: { active } });
      return updated.count === 1;
    },

    async setShopItemStock(botId: string, guildId: string, sku: string, stock: number | null): Promise<boolean> {
      const updated = await db.economyShopItem.updateMany({ where: { botId, guildId, sku }, data: { stock } });
      return updated.count === 1;
    },

    async getInventoryQuantity(botId: string, guildId: string, userId: string, sku: string): Promise<number> {
      const row = await db.economyInventoryItem.findUnique({
        where: { botId_guildId_userId_sku: { botId, guildId, userId, sku } },
        select: { quantity: true },
      });
      return row?.quantity ?? 0;
    },

    async listInventory(botId: string, guildId: string, userId: string): Promise<InventoryEntry[]> {
      const rows = await db.economyInventoryItem.findMany({
        where: { botId, guildId, userId, quantity: { gt: 0 } },
        orderBy: { sku: 'asc' },
        select: { sku: true, quantity: true },
      });
      return rows.map((row) => ({ sku: row.sku, quantity: row.quantity }));
    },

    async commitShopPurchase(input: ShopPurchasePlan): Promise<ShopPurchaseResult> {
      try {
        return await db.$transaction(async (tx): Promise<ShopPurchaseResult> => {
          const existing = await tx.economyTransaction.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } });
          if (existing) return { status: 'duplicate', transactionId: existing.id };
          const item = await tx.economyShopItem.findUnique({ where: { botId_guildId_sku: { botId: input.botId, guildId: input.guildId, sku: input.sku } } });
          if (!item || !item.active) throw new ShopRejection('unavailable');
          if (item.stock !== null && item.stock < input.quantity) throw new ShopRejection('out_of_stock');
          const total = item.price * input.quantity;
          if (!Number.isSafeInteger(total) || total <= 0 || total > MAX_LEDGER_AMOUNT) throw new ShopRejection('validation');
          let stockRemaining: number | null = item.stock;
          if (item.stock !== null) {
            const updatedStock = await tx.economyShopItem.updateMany({
              where: { id: item.id, stock: { gte: input.quantity } },
              data: { stock: { decrement: input.quantity } },
            });
            if (updatedStock.count !== 1) throw new ShopRejection('out_of_stock');
            stockRemaining = item.stock - input.quantity;
          }
          const walletId = economyAccountId({ botId: input.botId, guildId: input.guildId, kind: 'wallet', ownerId: input.userId });
          const walletAccount = await tx.economyAccount.upsert({
            where: { id: walletId },
            update: {},
            create: {
              id: walletId,
              botId: input.botId,
              guildId: input.guildId,
              kind: 'wallet',
              ownerId: input.userId,
              balance: 0,
              allowNegative: false,
            },
          });
          if (walletAccount.balance < total) throw new ShopRejection('insufficient_funds');
          const walletUpdated = await tx.economyAccount.updateMany({
            where: { id: walletId, balance: { gte: total } },
            data: { balance: { decrement: total } },
          });
          if (walletUpdated.count !== 1) throw new ShopRejection('insufficient_funds');
          const mintId = economyAccountId({ botId: input.botId, guildId: input.guildId, kind: 'mint', ownerId: 'mint' });
          await tx.economyAccount.upsert({
            where: { id: mintId },
            update: { balance: { increment: total } },
            create: {
              id: mintId,
              botId: input.botId,
              guildId: input.guildId,
              kind: 'mint',
              ownerId: 'mint',
              balance: total,
              allowNegative: true,
            },
          });
          const inventory = await tx.economyInventoryItem.upsert({
            where: { botId_guildId_userId_sku: { botId: input.botId, guildId: input.guildId, userId: input.userId, sku: input.sku } },
            update: { quantity: { increment: input.quantity } },
            create: {
              botId: input.botId,
              guildId: input.guildId,
              userId: input.userId,
              sku: input.sku,
              quantity: input.quantity,
            },
          });
          const created = await tx.economyTransaction.create({
            data: {
              botId: input.botId,
              guildId: input.guildId,
              type: 'shop_purchase',
              idempotencyKey: input.idempotencyKey,
              actorId: input.userId,
              reason: 'shop:' + input.sku,
              createdAt: new Date(),
            },
          });
          await tx.economyLedgerEntry.create({ data: { transactionId: created.id, accountId: walletId, delta: -total } });
          await tx.economyLedgerEntry.create({ data: { transactionId: created.id, accountId: mintId, delta: total } });
          return {
            status: 'purchased',
            transactionId: created.id,
            sku: input.sku,
            quantity: input.quantity,
            total,
            balance: walletAccount.balance - total,
            inventoryQuantity: inventory.quantity,
            stockRemaining,
          };
        });
      } catch (err) {
        if (err instanceof ShopRejection) {
          const messages: Record<ShopRejectReason, string[]> = {
            validation: ['montant total invalide'],
            unavailable: ['article indisponible'],
            out_of_stock: ['stock insuffisant'],
            insufficient_funds: ['solde insuffisant'],
          };
          return { status: 'rejected', reason: err.reason, errors: messages[err.reason] };
        }
        if (isUniqueViolation(err)) {
          const existing = await db.economyTransaction.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { id: true } });
          return { status: 'duplicate', transactionId: existing?.id ?? null };
        }
        throw err;
      }
    },
  };
  return store;
}
