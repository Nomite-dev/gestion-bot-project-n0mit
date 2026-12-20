import { describe, expect, it } from 'vitest';
import { giveawayTimerDelay, recoverGiveaways } from './recovery';
import type { GiveawayRow } from './store';

const t0 = Date.parse('2026-12-20T12:00:00Z');
const row = (id: string, status: GiveawayRow['status'], endsAt: Date): GiveawayRow => ({
  id, botId: 'bot1', guildId: 'g1', channelId: 'c1', messageId: 'm1', prize: 'Lot', hostId: 'h1', winners: 1,
  status, startsAt: new Date(t0 - 120_000), endsAt, ended: false, lastError: null,
});

describe('V1.1-12 — reprise des giveaways', () => {
  it('active, clôture et conserve les tirages selon leur fenêtre', async () => {
    const rows = [row('active', 'active', new Date(t0 - 60_000)), { ...row('scheduled', 'scheduled', new Date(t0 + 300_000)), startsAt: new Date(t0 + 120_000) }, row('future', 'active', new Date(t0 + 60_000))];
    const activated: string[] = [];
    const closed: string[] = [];
    const report = await recoverGiveaways(rows, t0, {
      activate: (r) => { activated.push(r.id); },
      close: (r) => { closed.push(r.id); },
    });
    expect(report.closed).toEqual(['active']);
    expect(report.kept).toEqual(['scheduled', 'future']);
    expect(giveawayTimerDelay(rows[2]!, t0)).toBe(60_000);
    expect(giveawayTimerDelay(rows[0]!, t0)).toBeNull();
  });

  it('signale une erreur Discord de clôture sans bloquer les autres', async () => {
    const rows = [row('bad', 'active', new Date(t0 - 1)), row('ok', 'active', new Date(t0 - 1))];
    const closed: string[] = [];
    const report = await recoverGiveaways(rows, t0, {
      activate: () => {},
      close: (r) => { if (r.id === 'bad') throw new Error('Discord 403'); closed.push(r.id); },
    });
    expect(report.closed).toEqual(['ok']);
    expect(report.failed).toEqual([{ id: 'bad', phase: 'close', error: 'Discord 403' }]);
    expect(closed).toEqual(['ok']);
  });
});
