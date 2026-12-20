import { MAX_LEDGER_AMOUNT } from './ledger';
import type { EconomyWalletStore } from './wallet';

export interface ShopItemRecord {
  id: string;
  botId: string;
  guildId: string;
  sku: string;
  name: string;
  description: string | null;
  price: number;
  stock: number | null;
  active: boolean;
}

export interface ShopItemInput {
  botId: string;
  guildId: string;
  sku: string;
  name: string;
  description?: string | null;
  price: number;
  stock: number | null;
  active?: boolean;
}

export interface InventoryEntry {
  sku: string;
  quantity: number;
}

export interface ShopPurchaseInput {
  botId: string;
  guildId: string;
  userId: string;
  sku: string;
  quantity: number;
  idempotencyKey: string;
}

export type ShopPurchasePlan = ShopPurchaseInput;

export type ShopPurchaseResult =
  | { status: 'purchased'; transactionId: string; sku: string; quantity: number; total: number; balance: number; inventoryQuantity: number; stockRemaining: number | null }
  | { status: 'duplicate'; transactionId: string | null }
  | { status: 'rejected'; reason: 'validation' | 'unavailable' | 'out_of_stock' | 'insufficient_funds'; errors: string[] };

export interface EconomyShopStore extends EconomyWalletStore {
  createShopItem(input: ShopItemInput): Promise<ShopItemRecord>;
  getShopItem(botId: string, guildId: string, sku: string): Promise<ShopItemRecord | null>;
  setShopItemActive(botId: string, guildId: string, sku: string, active: boolean): Promise<boolean>;
  setShopItemStock(botId: string, guildId: string, sku: string, stock: number | null): Promise<boolean>;
  getInventoryQuantity(botId: string, guildId: string, userId: string, sku: string): Promise<number>;
  listInventory(botId: string, guildId: string, userId: string): Promise<InventoryEntry[]>;
  commitShopPurchase(input: ShopPurchasePlan): Promise<ShopPurchaseResult>;
}

export function shopItemKey(botId: string, guildId: string, sku: string): string {
  return botId + ':' + guildId + ':' + sku;
}

export function inventoryKey(botId: string, guildId: string, userId: string, sku: string): string {
  return botId + ':' + guildId + ':' + userId + ':' + sku;
}

function validateItemInput(input: ShopItemInput): string[] {
  const errors: string[] = [];
  if (!String(input.botId ?? '').trim() || !String(input.guildId ?? '').trim()) errors.push('serveur ou bot manquant');
  if (!/^[a-z0-9][a-z0-9_-]{1,39}$/i.test(String(input.sku ?? '').trim())) errors.push('sku invalide (2 à 40 caractères alphanumériques, _ ou -)');
  const name = String(input.name ?? '').trim();
  if (name.length < 2 || name.length > 80) errors.push('nom invalide (2 à 80 caractères)');
  if ((input.description ?? '').length > 300) errors.push('description trop longue (300 caractères maximum)');
  if (!Number.isSafeInteger(input.price) || input.price <= 0 || input.price > MAX_LEDGER_AMOUNT) errors.push('prix invalide');
  if (input.stock !== null && (!Number.isSafeInteger(input.stock) || input.stock < 0 || input.stock > 1000000000)) errors.push('stock invalide');
  return errors;
}

function validateStock(stock: number | null): string[] {
  if (stock !== null && (!Number.isSafeInteger(stock) || stock < 0 || stock > 1000000000)) return ['stock invalide'];
  return [];
}

export async function createShopItem(store: EconomyShopStore, input: ShopItemInput): Promise<ShopItemRecord> {
  const errors = validateItemInput(input);
  if (errors.length > 0) throw new Error(errors.join(' ; '));
  return store.createShopItem({
    ...input,
    sku: input.sku.trim(),
    name: input.name.trim(),
    description: input.description?.trim() || null,
    active: input.active !== false,
  });
}

export async function setShopItemAvailability(store: EconomyShopStore, input: { botId: string; guildId: string; sku: string; active: boolean }): Promise<boolean> {
  return store.setShopItemActive(input.botId, input.guildId, input.sku, input.active);
}

export async function setShopItemStock(store: EconomyShopStore, input: { botId: string; guildId: string; sku: string; stock: number | null }): Promise<boolean> {
  const errors = validateStock(input.stock);
  if (errors.length > 0) throw new Error(errors.join(' ; '));
  return store.setShopItemStock(input.botId, input.guildId, input.sku, input.stock);
}

export async function getInventoryQuantity(store: EconomyShopStore, botId: string, guildId: string, userId: string, sku: string): Promise<number> {
  return store.getInventoryQuantity(botId, guildId, userId, sku);
}

export async function purchaseShopItem(store: EconomyShopStore, input: ShopPurchaseInput): Promise<ShopPurchaseResult> {
  const errors: string[] = [];
  if (!String(input.botId ?? '').trim() || !String(input.guildId ?? '').trim() || !String(input.userId ?? '').trim()) errors.push('acheteur ou serveur manquant');
  if (!String(input.sku ?? '').trim()) errors.push('sku obligatoire');
  if (!String(input.idempotencyKey ?? '').trim() || String(input.idempotencyKey).length > 120) errors.push('clé d’idempotence invalide');
  if (!Number.isSafeInteger(input.quantity) || input.quantity < 1 || input.quantity > 100) errors.push('quantité invalide (1 à 100)');
  if (errors.length > 0) return { status: 'rejected', reason: 'validation', errors };
  return store.commitShopPurchase({
    botId: input.botId.trim(),
    guildId: input.guildId.trim(),
    userId: input.userId.trim(),
    sku: input.sku.trim(),
    quantity: input.quantity,
    idempotencyKey: input.idempotencyKey.trim(),
  });
}
