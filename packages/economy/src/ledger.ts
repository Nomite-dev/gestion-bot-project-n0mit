export type EconomyAccountKind = 'wallet' | 'treasury' | 'mint' | 'escrow';
export const ECONOMY_ACCOUNT_KINDS: readonly EconomyAccountKind[] = ['wallet', 'treasury', 'mint', 'escrow'];
export const MAX_LEDGER_AMOUNT = 1_000_000_000;

export interface EconomyAccountRef {
  botId: string;
  guildId: string;
  kind: EconomyAccountKind;
  ownerId: string;
}

export interface LedgerLine {
  account: EconomyAccountRef;
  delta: number;
}

export interface PostLedgerTransactionInput {
  botId: string;
  guildId: string;
  type: string;
  idempotencyKey: string;
  actorId?: string | null;
  reason?: string | null;
  lines: LedgerLine[];
  createdAt?: Date;
}

export interface LedgerTransactionRecord {
  id: string;
  botId: string;
  guildId: string;
  type: string;
  idempotencyKey: string;
  actorId: string | null;
  reason: string | null;
  createdAt: Date;
  lines: LedgerLine[];
}

export type LedgerCommitResult =
  | { ok: true; transactionId: string }
  | { ok: false; reason: 'duplicate' | 'insufficient_funds'; transactionId?: string };

export interface EconomyLedgerStore {
  findTransactionByIdempotencyKey(idempotencyKey: string): Promise<LedgerTransactionRecord | null>;
  commitTransaction(input: PostLedgerTransactionInput): Promise<LedgerCommitResult>;
  getBalance(account: EconomyAccountRef): Promise<number>;
}

export type PostLedgerResult =
  | { status: 'posted'; transactionId: string }
  | { status: 'duplicate'; transactionId: string | null }
  | { status: 'rejected'; reason: 'validation' | 'insufficient_funds'; errors: string[] };

export function isEconomyAccountKind(value: string): value is EconomyAccountKind {
  return (ECONOMY_ACCOUNT_KINDS as readonly string[]).includes(value);
}

export function accountAllowsOverdraft(kind: EconomyAccountKind): boolean {
  return kind === 'mint' || kind === 'treasury';
}

export function economyAccountId(account: EconomyAccountRef): string {
  return account.botId + ':' + account.guildId + ':' + account.kind + ':' + account.ownerId;
}

export function validateLedgerTransaction(input: PostLedgerTransactionInput): { ok: true; value: PostLedgerTransactionInput } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const botId = String(input.botId ?? '').trim();
  const guildId = String(input.guildId ?? '').trim();
  const type = String(input.type ?? '').trim();
  const idempotencyKey = String(input.idempotencyKey ?? '').trim();
  if (!botId || botId.length > 100) errors.push('botId invalide');
  if (!guildId || guildId.length > 100) errors.push('guildId invalide');
  if (!type || type.length > 64) errors.push('type de transaction invalide');
  if (!idempotencyKey || idempotencyKey.length > 200) errors.push('clé d’idempotence invalide');
  if (!Array.isArray(input.lines) || input.lines.length < 2 || input.lines.length > 100) {
    errors.push('une écriture comptable exige entre 2 et 100 lignes');
  }
  const normalizedLines: LedgerLine[] = [];
  const accountIds = new Set<string>();
  let total = 0;
  const sourceLines = Array.isArray(input.lines) ? input.lines : [];
  for (let i = 0; i < sourceLines.length; i += 1) {
    const line = sourceLines[i];
    if (!line) {
      errors.push('ligne ' + (i + 1) + ' absente');
      continue;
    }
    const account = line.account;
    if (!account) {
      errors.push('ligne ' + (i + 1) + ' : compte manquant');
      continue;
    }
    if (!isEconomyAccountKind(String(account.kind))) errors.push('ligne ' + (i + 1) + ' : type de compte invalide');
    const accountBotId = String(account.botId ?? '').trim();
    const accountGuildId = String(account.guildId ?? '').trim();
    const ownerId = String(account.ownerId ?? '').trim();
    if (!ownerId || ownerId.length > 100) errors.push('ligne ' + (i + 1) + ' : titulaire invalide');
    if (accountBotId !== botId || accountGuildId !== guildId) errors.push('ligne ' + (i + 1) + ' : compte hors du serveur ou du bot');
    if (!Number.isSafeInteger(line.delta) || line.delta === 0 || Math.abs(line.delta) > MAX_LEDGER_AMOUNT) {
      errors.push('ligne ' + (i + 1) + ' : montant invalide');
    } else {
      total += line.delta;
    }
    const normalizedAccount: EconomyAccountRef = { botId: accountBotId, guildId: accountGuildId, kind: account.kind, ownerId };
    accountIds.add(economyAccountId(normalizedAccount));
    normalizedLines.push({ account: normalizedAccount, delta: line.delta });
  }
  if (sourceLines.length >= 2 && total !== 0) errors.push('écriture comptable non équilibrée');
  if (accountIds.size < 2) errors.push('une écriture comptable exige au moins deux comptes distincts');
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      ...input,
      botId,
      guildId,
      type,
      idempotencyKey,
      lines: normalizedLines,
    },
  };
}

export async function postLedgerTransaction(store: EconomyLedgerStore, input: PostLedgerTransactionInput): Promise<PostLedgerResult> {
  const validated = validateLedgerTransaction(input);
  if (!validated.ok) return { status: 'rejected', reason: 'validation', errors: validated.errors };
  const transaction = validated.value;
  const existing = await store.findTransactionByIdempotencyKey(transaction.idempotencyKey);
  if (existing) return { status: 'duplicate', transactionId: existing.id };
  const committed = await store.commitTransaction(transaction);
  if (committed.ok) return { status: 'posted', transactionId: committed.transactionId };
  if (committed.reason === 'duplicate') return { status: 'duplicate', transactionId: committed.transactionId ?? null };
  return { status: 'rejected', reason: 'insufficient_funds', errors: ['solde insuffisant'] };
}

export async function getWalletBalance(store: EconomyLedgerStore, account: EconomyAccountRef): Promise<number> {
  return store.getBalance(account);
}
