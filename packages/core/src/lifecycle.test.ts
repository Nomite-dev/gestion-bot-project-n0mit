import { describe, expect, it } from 'vitest';
import { effectiveLifecycleStatus, lifecycleTransition, nextLifecycleCheckDelayMs, planLifecycleRecovery, runLifecycleRecovery } from './lifecycle';

const t0 = Date.parse('2026-12-20T12:00:00Z');
const base = { id: 'a', startsAt: new Date(t0 - 60_000).toISOString(), endsAt: new Date(t0 + 60_000).toISOString() };

describe('cycle de vie scheduled / active / ended / cancelled', () => {
  it('calcule l’état effectif selon les dates et respecte annulé', () => {
    expect(effectiveLifecycleStatus({ ...base, status: 'scheduled' }, t0)).toBe('active');
    expect(effectiveLifecycleStatus({ ...base, status: 'active', startsAt: new Date(t0 + 60_000).toISOString() }, t0)).toBe('scheduled');
    expect(effectiveLifecycleStatus({ ...base, status: 'active' }, t0 + 61_000)).toBe('ended');
    expect(effectiveLifecycleStatus({ ...base, status: 'cancelled' }, t0)).toBe('cancelled');
    expect(effectiveLifecycleStatus({ ...base, status: 'ended' }, t0)).toBe('ended');
  });

  it('planifie activation et clôture au redémarrage', () => {
    const records = [
      { id: 'future', status: 'scheduled', startsAt: new Date(t0 + 120_000).toISOString(), endsAt: new Date(t0 + 240_000).toISOString() },
      { id: 'to-activate', status: 'scheduled', startsAt: new Date(t0 - 60_000).toISOString(), endsAt: new Date(t0 + 60_000).toISOString() },
      { id: 'to-close', status: 'active', startsAt: new Date(t0 - 120_000).toISOString(), endsAt: new Date(t0 - 60_000).toISOString() },
      { id: 'cancelled', status: 'cancelled', startsAt: new Date(t0 - 60_000).toISOString(), endsAt: new Date(t0 + 60_000).toISOString() },
    ];
    const plan = planLifecycleRecovery(records, t0);
    expect(plan.activate.map((r) => r.id)).toEqual(['to-activate']);
    expect(plan.close.map((r) => r.id)).toEqual(['to-close']);
    expect(plan.keep.map((r) => r.id)).toEqual(['future', 'cancelled']);
    expect(lifecycleTransition(records[2]!, t0)).toMatchObject({ from: 'active', to: 'ended', changed: true, action: 'close' });
    expect(nextLifecycleCheckDelayMs(records[0]!, t0)).toBe(120_000);
    expect(nextLifecycleCheckDelayMs(records[2]!, t0)).toBeNull();
  });

  it('poursuit la reprise et signale les erreurs Discord sans interrompre les autres', async () => {
    const records = [
      { id: 'a', status: 'active', startsAt: new Date(t0 - 120_000).toISOString(), endsAt: new Date(t0 - 60_000).toISOString() },
      { id: 'b', status: 'active', startsAt: new Date(t0 - 120_000).toISOString(), endsAt: new Date(t0 - 60_000).toISOString() },
    ];
    const closed: string[] = [];
    const errors: string[] = [];
    const report = await runLifecycleRecovery(records, t0, {
      activate: () => {},
      close: (record) => {
        if (record.id === 'a') throw new Error('Discord 403');
        closed.push(record.id);
      },
      onError: (record, phase, error) => errors.push(record.id + ':' + phase + ':' + (error as Error).message),
    });
    expect(report.closed).toEqual(['b']);
    expect(report.failed).toEqual([{ id: 'a', phase: 'close', error: 'Discord 403' }]);
    expect(closed).toEqual(['b']);
    expect(errors).toEqual(['a:close:Discord 403']);
  });
});
