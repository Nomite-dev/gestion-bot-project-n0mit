import {
  economyAccountId,
  MAX_LEDGER_AMOUNT,
  postLedgerTransaction,
  type EconomyAccountRef,
  type EconomyLedgerStore,
  type PostLedgerResult,
} from './ledger';

export interface WalletHistoryEntry {
  id: string;
  transactionId: string;
  type: string;
  delta: number;
  createdAt: Date;
  actorId: string | null;
  reason: string | null;
}

export interface EconomyAuditEvent {
  actorId: string;
  action: string;
  target: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface EconomyWalletStore extends EconomyLedgerStore {
  listAccountEntries(accountId: string, limit: number): Promise<WalletHistoryEntry[]>;
  recordAudit?(entry: EconomyAuditEvent): Promise<void>;
}

export interface ServerTransferInput {
  botId: string;
  guildId: string;
  fromUserId: string;
  toUserId: string;
  amount: number;
  idempotencyKey: string;
  actorId?: string | null;
  reason?: string | null;
}

export interface AdminAdjustmentInput {
  botId: string;
  guildId: string;
  userId: string;
  delta: number;
  actorId: string;
  reason: string;
  idempotencyKey: string;
}

export type AdminAdjustmentResult =
  | { status: 'posted'; transactionId: string; auditRecorded: true }
  | { status: 'duplicate'; transactionId: string | null }
  | { status: 'rejected'; reason: 'validation' | 'insufficient_funds'; errors: string[] };

export function walletRef(botId: string, guildId: string, userId: string): EconomyAccountRef {
  return { botId, guildId, kind: 'wallet', ownerId: userId };
}

export function mintRef(botId: string, guildId: string): EconomyAccountRef {
  return { botId, guildId, kind: 'mint', ownerId: 'mint' };
}

export async function getServerWalletBalance(store: EconomyLedgerStore, botId: string, guildId: string, userId: string): Promise<number> {
  return store.getBalance(walletRef(botId, guildId, userId));
}

export async function getWalletHistory(store: EconomyWalletStore, botId: string, guildId: string, userId: string, limit: number = 50): Promise<WalletHistoryEntry[]> {
  const accountId = economyAccountId(walletRef(botId, guildId, userId));
  const safeLimit = Number.isFinite(limit) ? Math.max(1, Math.min(200, Math.floor(limit))) : 50;
  return store.listAccountEntries(accountId, safeLimit);
}

export async function postServerTransfer(store: EconomyLedgerStore, input: ServerTransferInput): Promise<PostLedgerResult> {
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0 || input.amount > MAX_LEDGER_AMOUNT) {
    return { status: 'rejected', reason: 'validation', errors: ['montant de transfert invalide'] };
  }
  if (String(input.fromUserId).trim() === String(input.toUserId).trim()) {
    return { status: 'rejected', reason: 'validation', errors: ['expéditeur et destinataire identiques'] };
  }
  return postLedgerTransaction(store, {
    botId: input.botId,
    guildId: input.guildId,
    type: 'transfer',
    idempotencyKey: input.idempotencyKey,
    actorId: input.actorId ?? null,
    reason: input.reason ?? null,
    lines: [
      { account: walletRef(input.botId, input.guildId, input.fromUserId), delta: -input.amount },
      { account: walletRef(input.botId, input.guildId, input.toUserId), delta: input.amount },
    ],
  });
}

export async function postAdminAdjustment(store: EconomyWalletStore, input: AdminAdjustmentInput): Promise<AdminAdjustmentResult> {
  const actorId = String(input.actorId ?? '').trim();
  const reason = String(input.reason ?? '').trim();
  const errors: string[] = [];
  if (!actorId || actorId.length > 100) errors.push('administrateur obligatoire');
  if (reason.length < 3 || reason.length > 300) errors.push('motif d’ajustement obligatoire (3 à 300 caractères)');
  if (!Number.isSafeInteger(input.delta) || input.delta === 0 || Math.abs(input.delta) > MAX_LEDGER_AMOUNT) errors.push('montant d’ajustement invalide');
  const recordAudit = store.recordAudit?.bind(store);
  if (!recordAudit) errors.push('journal d’audit indisponible');
  if (errors.length > 0) return { status: 'rejected', reason: 'validation', errors };
  const result = await postLedgerTransaction(store, {
    botId: input.botId,
    guildId: input.guildId,
    type: 'admin_adjustment',
    idempotencyKey: input.idempotencyKey,
    actorId,
    reason,
    lines: [
      { account: walletRef(input.botId, input.guildId, input.userId), delta: input.delta },
      { account: mintRef(input.botId, input.guildId), delta: -input.delta },
    ],
  });
  if (result.status === 'duplicate') return { status: 'duplicate', transactionId: result.transactionId };
  if (result.status === 'rejected') return { status: 'rejected', reason: result.reason, errors: result.errors };
  await recordAudit!({
    actorId,
    action: 'economy.admin_adjustment',
    target: 'wallet:' + input.guildId + ':' + input.userId,
    metadata: { transactionId: result.transactionId, delta: input.delta, reason },
    createdAt: new Date().toISOString(),
  });
  return { status: 'posted', transactionId: result.transactionId, auditRecorded: true };
}
