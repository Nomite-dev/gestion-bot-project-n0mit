import {
  accountAllowsOverdraft,
  economyAccountId,
  type EconomyAccountRef,
  type LedgerCommitResult,
  type LedgerTransactionRecord,
  type PostLedgerTransactionInput,
} from './ledger';
import type { EconomyAuditEvent, EconomyWalletStore, WalletHistoryEntry } from './wallet';

interface StoredEntry {
  accountId: string;
  entry: WalletHistoryEntry;
}

export class InMemoryEconomyStore implements EconomyWalletStore {
  private readonly transactions = new Map<string, LedgerTransactionRecord>();
  private readonly entries: StoredEntry[] = [];
  private readonly audits: EconomyAuditEvent[] = [];
  private balances = new Map<string, number>();
  private sequence = 0;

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
}
