import {
  accountAllowsOverdraft,
  economyAccountId,
  MAX_LEDGER_AMOUNT,
  type EconomyAccountRef,
  type LedgerCommitResult,
  type LedgerTransactionRecord,
  type PostLedgerTransactionInput,
} from './ledger';
import type { EconomyAuditEvent, EconomyWalletStore, WalletHistoryEntry } from './wallet';
import {
  inventoryKey,
  shopItemKey,
  type EconomyShopStore,
  type InventoryEntry,
  type ShopItemInput,
  type ShopItemRecord,
  type ShopPurchasePlan,
  type ShopPurchaseResult,
} from './shop';

interface StoredEntry {
  accountId: string;
  entry: WalletHistoryEntry;
}

export class InMemoryEconomyStore implements EconomyShopStore {
  private readonly transactions = new Map<string, LedgerTransactionRecord>();
  private readonly entries: StoredEntry[] = [];
  private readonly audits: EconomyAuditEvent[] = [];
  private readonly shopItems = new Map<string, ShopItemRecord>();
  private readonly inventory = new Map<string, number>();
  private balances = new Map<string, number>();
  private sequence = 0;
  private shopSequence = 0;

  async findTransactionByIdempotencyKey(idempotencyKey: string): Promise<LedgerTransactionRecord | null> {
    const record = this.transactions.get(idempotencyKey);
    if (!record) return null;
    return {
      ...record,
      lines: record.lines.map((line) => ({ account: { ...line.account }, delta: line.delta })),
    };
  }

  async commitTransaction(input: PostLedgerTransactionInput): Promise<LedgerCommitResult> {
    const existing = this.transactions.get(input.idempotencyKey);
    if (existing) return { ok: false, reason: 'duplicate', transactionId: existing.id };
    const nextBalances = new Map(this.balances);
    for (let i = 0; i < input.lines.length; i += 1) {
      const line = input.lines[i];
      if (!line) continue;
      const id = economyAccountId(line.account);
      const current = nextBalances.get(id) ?? 0;
      const next = current + line.delta;
      if (next < 0 && !accountAllowsOverdraft(line.account.kind)) return { ok: false, reason: 'insufficient_funds' };
      nextBalances.set(id, next);
    }
    this.balances = nextBalances;
    this.sequence += 1;
    const id = 'tx_' + this.sequence;
    const createdAt = input.createdAt ?? new Date();
    const record: LedgerTransactionRecord = {
      id,
      botId: input.botId,
      guildId: input.guildId,
      type: input.type,
      idempotencyKey: input.idempotencyKey,
      actorId: input.actorId ?? null,
      reason: input.reason ?? null,
      createdAt,
      lines: input.lines.map((line) => ({ account: { ...line.account }, delta: line.delta })),
    };
    this.transactions.set(input.idempotencyKey, record);
    for (let i = 0; i < input.lines.length; i += 1) {
      const line = input.lines[i];
      if (!line) continue;
      this.entries.push({
        accountId: economyAccountId(line.account),
        entry: {
          id: 'le_' + this.sequence + '_' + (i + 1),
          transactionId: id,
          type: input.type,
          delta: line.delta,
          createdAt: new Date(createdAt.getTime()),
          actorId: record.actorId,
          reason: record.reason,
        },
      });
    }
    return { ok: true, transactionId: id };
  }

  async getBalance(account: EconomyAccountRef): Promise<number> {
    return this.balances.get(economyAccountId(account)) ?? 0;
  }

  async listAccountEntries(accountId: string, limit: number): Promise<WalletHistoryEntry[]> {
    const capped = Number.isFinite(limit) ? Math.max(1, Math.min(200, Math.floor(limit))) : 50;
    return this.entries
      .filter((item) => item.accountId === accountId)
      .slice(-capped)
      .reverse()
      .map((item) => ({ ...item.entry, createdAt: new Date(item.entry.createdAt.getTime()) }));
  }

  async recordAudit(entry: EconomyAuditEvent): Promise<void> {
    this.audits.push({ ...entry, metadata: { ...entry.metadata } });
  }

  listAudits(): EconomyAuditEvent[] {
    return this.audits.map((entry) => ({ ...entry, metadata: { ...entry.metadata } }));
  }

  async createShopItem(input: ShopItemInput): Promise<ShopItemRecord> {
    const key = shopItemKey(input.botId, input.guildId, input.sku);
    const existing = this.shopItems.get(key);
    this.shopSequence += 1;
    const record: ShopItemRecord = {
      id: existing?.id ?? 'item_' + this.shopSequence,
      botId: input.botId,
      guildId: input.guildId,
      sku: input.sku,
      name: input.name,
      description: input.description ?? null,
      price: input.price,
      stock: input.stock,
      active: input.active !== false,
    };
    this.shopItems.set(key, record);
    return { ...record };
  }

  async getShopItem(botId: string, guildId: string, sku: string): Promise<ShopItemRecord | null> {
    const item = this.shopItems.get(shopItemKey(botId, guildId, sku));
    return item ? { ...item } : null;
  }

  async setShopItemActive(botId: string, guildId: string, sku: string, active: boolean): Promise<boolean> {
    const key = shopItemKey(botId, guildId, sku);
    const item = this.shopItems.get(key);
    if (!item) return false;
    this.shopItems.set(key, { ...item, active });
    return true;
  }

  async setShopItemStock(botId: string, guildId: string, sku: string, stock: number | null): Promise<boolean> {
    const key = shopItemKey(botId, guildId, sku);
    const item = this.shopItems.get(key);
    if (!item) return false;
    this.shopItems.set(key, { ...item, stock });
    return true;
  }

  async getInventoryQuantity(botId: string, guildId: string, userId: string, sku: string): Promise<number> {
    return this.inventory.get(inventoryKey(botId, guildId, userId, sku)) ?? 0;
  }

  async listInventory(botId: string, guildId: string, userId: string): Promise<InventoryEntry[]> {
    const prefix = botId + ':' + guildId + ':' + userId + ':';
    const result: InventoryEntry[] = [];
    for (const [key, quantity] of this.inventory.entries()) {
      if (key.startsWith(prefix) && quantity > 0) result.push({ sku: key.slice(prefix.length), quantity });
    }
    return result.sort((a, b) => a.sku.localeCompare(b.sku));
  }

  async commitShopPurchase(input: ShopPurchasePlan): Promise<ShopPurchaseResult> {
    const existing = this.transactions.get(input.idempotencyKey);
    if (existing) return { status: 'duplicate', transactionId: existing.id };
    const itemKey = shopItemKey(input.botId, input.guildId, input.sku);
    const item = this.shopItems.get(itemKey);
    if (!item || !item.active) return { status: 'rejected', reason: 'unavailable', errors: ['article indisponible'] };
    if (item.stock !== null && item.stock < input.quantity) return { status: 'rejected', reason: 'out_of_stock', errors: ['stock insuffisant'] };
    const total = item.price * input.quantity;
    if (!Number.isSafeInteger(total) || total <= 0 || total > MAX_LEDGER_AMOUNT) return { status: 'rejected', reason: 'validation', errors: ['montant total invalide'] };
    const walletId = economyAccountId({ botId: input.botId, guildId: input.guildId, kind: 'wallet', ownerId: input.userId });
    const mintId = economyAccountId({ botId: input.botId, guildId: input.guildId, kind: 'mint', ownerId: 'mint' });
    const balance = this.balances.get(walletId) ?? 0;
    if (balance < total) return { status: 'rejected', reason: 'insufficient_funds', errors: ['solde insuffisant'] };
    const nextBalances = new Map(this.balances);
    nextBalances.set(walletId, balance - total);
    nextBalances.set(mintId, (nextBalances.get(mintId) ?? 0) + total);
    const newStock = item.stock === null ? null : item.stock - input.quantity;
    const invKey = inventoryKey(input.botId, input.guildId, input.userId, input.sku);
    const inventoryQuantity = (this.inventory.get(invKey) ?? 0) + input.quantity;
    this.balances = nextBalances;
    this.shopItems.set(itemKey, { ...item, stock: newStock });
    this.inventory.set(invKey, inventoryQuantity);
    this.sequence += 1;
    const id = 'tx_' + this.sequence;
    const createdAt = new Date();
    const record: LedgerTransactionRecord = {
      id,
      botId: input.botId,
      guildId: input.guildId,
      type: 'shop_purchase',
      idempotencyKey: input.idempotencyKey,
      actorId: input.userId,
      reason: 'shop:' + input.sku,
      createdAt,
      lines: [
        { account: { botId: input.botId, guildId: input.guildId, kind: 'wallet', ownerId: input.userId }, delta: -total },
        { account: { botId: input.botId, guildId: input.guildId, kind: 'mint', ownerId: 'mint' }, delta: total },
      ],
    };
    this.transactions.set(input.idempotencyKey, record);
    this.entries.push({
      accountId: walletId,
      entry: { id: 'le_' + this.sequence + '_1', transactionId: id, type: 'shop_purchase', delta: -total, createdAt: new Date(createdAt.getTime()), actorId: input.userId, reason: record.reason },
    });
    this.entries.push({
      accountId: mintId,
      entry: { id: 'le_' + this.sequence + '_2', transactionId: id, type: 'shop_purchase', delta: total, createdAt: new Date(createdAt.getTime()), actorId: input.userId, reason: record.reason },
    });
    return { status: 'purchased', transactionId: id, sku: input.sku, quantity: input.quantity, total, balance: balance - total, inventoryQuantity, stockRemaining: newStock };
  }
}
