import {
  accountAllowsOverdraft,
  economyAccountId,
  type EconomyAccountRef,
  type EconomyLedgerStore,
  type LedgerCommitResult,
  type LedgerTransactionRecord,
  type PostLedgerTransactionInput,
} from './ledger';

export class InMemoryEconomyStore implements EconomyLedgerStore {
  private readonly transactions = new Map<string, LedgerTransactionRecord>();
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
    const record: LedgerTransactionRecord = {
      id,
      botId: input.botId,
      guildId: input.guildId,
      type: input.type,
      idempotencyKey: input.idempotencyKey,
      actorId: input.actorId ?? null,
      reason: input.reason ?? null,
      createdAt: input.createdAt ?? new Date(),
      lines: input.lines.map((line) => ({ account: { ...line.account }, delta: line.delta })),
    };
    this.transactions.set(input.idempotencyKey, record);
    return { ok: true, transactionId: id };
  }

  async getBalance(account: EconomyAccountRef): Promise<number> {
    return this.balances.get(economyAccountId(account)) ?? 0;
  }
}
