import { describe, expect, it } from 'vitest';
import { postLedgerTransaction } from './ledger';
import { InMemoryEconomyStore } from './memory-store';
import { getServerWalletBalance, getWalletHistory, postAdminAdjustment, postServerTransfer } from './wallet';

const botId = 'bot-1';
const guildId = 'guild-1';

describe('V2-02 — portefeuille, historique et ajustements admin', () => {
  it('isole les soldes par serveur et par utilisateur', async () => {
    const store = new InMemoryEconomyStore();
    const a = await postAdminAdjustment(store, { botId, guildId, userId: 'u1', delta: 120, actorId: 'admin-1', reason: 'Solde initial', idempotencyKey: 'adj-g1' });
    const b = await postAdminAdjustment(store, { botId, guildId: 'guild-2', userId: 'u1', delta: 45, actorId: 'admin-1', reason: 'Solde initial', idempotencyKey: 'adj-g2' });
    expect(a.status).toBe('posted');
    expect(b.status).toBe('posted');
    expect(await getServerWalletBalance(store, botId, guildId, 'u1')).toBe(120);
    expect(await getServerWalletBalance(store, botId, 'guild-2', 'u1')).toBe(45);
    expect(await getServerWalletBalance(store, botId, guildId, 'u2')).toBe(0);
  });

  it('retourne un historique immuable et ordonné du plus récent au plus ancien', async () => {
    const store = new InMemoryEconomyStore();
    await postAdminAdjustment(store, { botId, guildId, userId: 'u1', delta: 200, actorId: 'admin-1', reason: 'Dotation', idempotencyKey: 'adj-1' });
    await postServerTransfer(store, { botId, guildId, fromUserId: 'u1', toUserId: 'u2', amount: 75, idempotencyKey: 'tr-1', actorId: 'u1', reason: 'Cadeau' });
    const history = await getWalletHistory(store, botId, guildId, 'u1', 10);
    expect(history.length).toBe(2);
    expect(history[0]?.delta).toBe(-75);
    expect(history[0]?.type).toBe('transfer');
    expect(history[1]?.delta).toBe(200);
    const first = history[0];
    if (first) first.delta = 9999;
    const fresh = await getWalletHistory(store, botId, guildId, 'u1', 10);
    expect(fresh[0]?.delta).toBe(-75);
  });

  it('audite chaque ajustement admin et refuse les ajustements non motivés', async () => {
    const store = new InMemoryEconomyStore();
    const invalid = await postAdminAdjustment(store, { botId, guildId, userId: 'u1', delta: 50, actorId: '', reason: 'x', idempotencyKey: 'adj-bad' });
    expect(invalid.status).toBe('rejected');
    const posted = await postAdminAdjustment(store, { botId, guildId, userId: 'u1', delta: 50, actorId: 'admin-1', reason: 'Correction inventaire', idempotencyKey: 'adj-ok' });
    expect(posted.status).toBe('posted');
    if (posted.status === 'posted') expect(posted.auditRecorded).toBe(true);
    const audits = store.listAudits();
    expect(audits.length).toBe(1);
    expect(audits[0]?.action).toBe('economy.admin_adjustment');
    expect(audits[0]?.actorId).toBe('admin-1');
    expect(audits[0]?.target).toBe('wallet:guild-1:u1');
    expect(audits[0]?.metadata.reason).toBe('Correction inventaire');
    const duplicate = await postAdminAdjustment(store, { botId, guildId, userId: 'u1', delta: 50, actorId: 'admin-1', reason: 'Correction inventaire', idempotencyKey: 'adj-ok' });
    expect(duplicate.status).toBe('duplicate');
    expect(await getServerWalletBalance(store, botId, guildId, 'u1')).toBe(50);
    expect(store.listAudits().length).toBe(1);
  });

  it('refuse un ajustement négatif qui mettrait le portefeuille en négatif', async () => {
    const store = new InMemoryEconomyStore();
    await postAdminAdjustment(store, { botId, guildId, userId: 'u1', delta: 30, actorId: 'admin-1', reason: 'Dotation', idempotencyKey: 'adj-1' });
    const negative = await postAdminAdjustment(store, { botId, guildId, userId: 'u1', delta: -80, actorId: 'admin-1', reason: 'Retrait', idempotencyKey: 'adj-2' });
    expect(negative.status).toBe('rejected');
    if (negative.status === 'rejected') expect(negative.reason).toBe('insufficient_funds');
    expect(await getServerWalletBalance(store, botId, guildId, 'u1')).toBe(30);
  });

  it('refuse les transferts invalides ou vers soi-même', async () => {
    const store = new InMemoryEconomyStore();
    await postAdminAdjustment(store, { botId, guildId, userId: 'u1', delta: 100, actorId: 'admin-1', reason: 'Dotation', idempotencyKey: 'adj-1' });
    const self = await postServerTransfer(store, { botId, guildId, fromUserId: 'u1', toUserId: 'u1', amount: 10, idempotencyKey: 'self' });
    expect(self.status).toBe('rejected');
    const zero = await postServerTransfer(store, { botId, guildId, fromUserId: 'u1', toUserId: 'u2', amount: 0, idempotencyKey: 'zero' });
    expect(zero.status).toBe('rejected');
    const crossGuildStore = new InMemoryEconomyStore();
    const cross = await postLedgerTransaction(crossGuildStore, {
      botId,
      guildId,
      type: 'transfer',
      idempotencyKey: 'cross',
      lines: [
        { account: { botId, guildId, kind: 'wallet', ownerId: 'u1' }, delta: -10 },
        { account: { botId, guildId: 'guild-2', kind: 'wallet', ownerId: 'u2' }, delta: 10 },
      ],
    });
    expect(cross.status).toBe('rejected');
  });
});
