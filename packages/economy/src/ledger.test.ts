import { describe, expect, it } from 'vitest';
import {
  postLedgerTransaction,
  validateLedgerTransaction,
  type EconomyAccountRef,
  type PostLedgerTransactionInput,
} from './ledger';
import { InMemoryEconomyStore } from './memory-store';

const botId = 'bot-1';
const guildId = 'guild-1';
const wallet = (ownerId: string): EconomyAccountRef => ({ botId, guildId, kind: 'wallet', ownerId });
const mint: EconomyAccountRef = { botId, guildId, kind: 'mint', ownerId: 'mint' };
const base: PostLedgerTransactionInput = {
  botId,
  guildId,
  type: 'grant',
  idempotencyKey: 'grant-1',
  lines: [
    { account: wallet('u1'), delta: 250 },
    { account: mint, delta: -250 },
  ],
};

describe('V2-01 — économie et écritures comptables', () => {
  it('refuse une écriture déséquilibrée sans modifier les soldes', async () => {
    const store = new InMemoryEconomyStore();
    const result = await postLedgerTransaction(store, { ...base, lines: [{ account: wallet('u1'), delta: 100 }, { account: mint, delta: -90 }] });
    expect(result.status).toBe('rejected');
    if (result.status === 'rejected') expect(result.errors.some((e) => e.includes('équilibrée'))).toBe(true);
    expect(await store.getBalance(wallet('u1'))).toBe(0);
  });

  it('refuse les lignes invalides et les comptes hors périmètre', () => {
    const unbalanced = validateLedgerTransaction({ ...base, lines: [{ account: wallet('u1'), delta: 0 }, { account: mint, delta: 0 }] });
    expect(unbalanced.ok).toBe(false);
    const wrongGuild = validateLedgerTransaction({ ...base, lines: [{ account: wallet('u1'), delta: 10 }, { account: { ...mint, guildId: 'other' }, delta: -10 }] });
    expect(wrongGuild.ok).toBe(false);
    const sameAccount = validateLedgerTransaction({ ...base, lines: [{ account: wallet('u1'), delta: 10 }, { account: wallet('u1'), delta: -10 }] });
    expect(sameAccount.ok).toBe(false);
  });

  it('écrit une transaction équilibrée et met à jour les soldes', async () => {
    const store = new InMemoryEconomyStore();
    const result = await postLedgerTransaction(store, base);
    expect(result.status).toBe('posted');
    expect(await store.getBalance(wallet('u1'))).toBe(250);
    expect(await store.getBalance(mint)).toBe(-250);
    const saved = await store.findTransactionByIdempotencyKey('grant-1');
    expect(saved?.lines.reduce((sum, line) => sum + line.delta, 0)).toBe(0);
  });

  it('empêche toute double distribution avec la même clé d’idempotence', async () => {
    const store = new InMemoryEconomyStore();
    const first = await postLedgerTransaction(store, base);
    const second = await postLedgerTransaction(store, base);
    expect(first.status).toBe('posted');
    expect(second.status).toBe('duplicate');
    expect(await store.getBalance(wallet('u1'))).toBe(250);
    const concurrent = await Promise.all([
      postLedgerTransaction(store, { ...base, idempotencyKey: 'grant-race' }),
      postLedgerTransaction(store, { ...base, idempotencyKey: 'grant-race' }),
    ]);
    expect(concurrent.map((r) => r.status).sort()).toEqual(['duplicate', 'posted']);
    expect(await store.getBalance(wallet('u1'))).toBe(500);
  });

  it('interdit un découvert du portefeuille mais l’autorise pour le compte d’émission', async () => {
    const store = new InMemoryEconomyStore();
    await postLedgerTransaction(store, base);
    const overdraft = await postLedgerTransaction(store, {
      botId,
      guildId,
      type: 'transfer',
      idempotencyKey: 'spend-1',
      lines: [{ account: wallet('u1'), delta: -300 }, { account: wallet('u2'), delta: 300 }],
    });
    expect(overdraft.status).toBe('rejected');
    if (overdraft.status === 'rejected') expect(overdraft.reason).toBe('insufficient_funds');
    expect(await store.getBalance(wallet('u1'))).toBe(250);
    const ok = await postLedgerTransaction(store, {
      botId,
      guildId,
      type: 'transfer',
      idempotencyKey: 'spend-2',
      lines: [{ account: wallet('u1'), delta: -200 }, { account: wallet('u2'), delta: 200 }],
    });
    expect(ok.status).toBe('posted');
    expect(await store.getBalance(wallet('u1'))).toBe(50);
    expect(await store.getBalance(wallet('u2'))).toBe(200);
  });
});
