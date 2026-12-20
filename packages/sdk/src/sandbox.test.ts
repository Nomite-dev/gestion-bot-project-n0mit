import { describe, expect, it } from 'vitest';
import { ExtensionSandbox } from './sandbox';

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('V2-09 — isolation d’exécution et quarantaine', () => {
  it('exécute une tâche confinée et rétablit le compteur d’échecs après succès', async () => {
    const sandbox = new ExtensionSandbox({ timeoutMs: 100, maxFailures: 2 });
    expect((await sandbox.run('school-rp', () => { throw new Error('échec isolé'); })).ok).toBe(false);
    const ok = await sandbox.run('school-rp', async (signal) => { expect(signal.aborted).toBe(false); return 42; });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.value).toBe(42);
    const status = sandbox.status('school-rp');
    expect(status.status).toBe('active');
    expect(status.failures).toBe(0);
    expect(status.totalRuns).toBe(1);
  });

  it('coupe une extension qui dépasse le timeout puis la met en quarantaine', async () => {
    const sandbox = new ExtensionSandbox({ timeoutMs: 15, maxFailures: 2 });
    const first = await sandbox.run('slow', async () => { await delay(60); return 'trop tard'; });
    expect(first.ok).toBe(false);
    if (!first.ok) { expect(first.code).toBe('timeout'); expect(first.quarantined).toBe(false); }
    const second = await sandbox.run('slow', async () => { await delay(60); return 'encore trop tard'; });
    expect(second.ok).toBe(false);
    if (!second.ok) { expect(second.code).toBe('timeout'); expect(second.quarantined).toBe(true); }
    expect(sandbox.status('slow').status).toBe('quarantined');
    let executed = false;
    const third = await sandbox.run('slow', () => { executed = true; return 1; });
    expect(third.ok).toBe(false);
    if (!third.ok) expect(third.code).toBe('quarantined');
    expect(executed).toBe(false);
  });

  it('absorbe les exceptions sans les laisser remonter et isole les extensions entre elles', async () => {
    const sandbox = new ExtensionSandbox({ maxFailures: 2 });
    const bad = await sandbox.run('casse', async () => { throw new Error('boum'); });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toContain('boum');
    const good = await sandbox.run('school-rp', () => 'ok');
    expect(good.ok).toBe(true);
    if (good.ok) expect(good.value).toBe('ok');
    expect(sandbox.status('casse').failures).toBe(1);
    expect(sandbox.status('school-rp').failures).toBe(0);
  });

  it('désactive d’urgence une extension sans arrêter le bot et permet un reset contrôlé', async () => {
    const sandbox = new ExtensionSandbox();
    const off = sandbox.disable('fautif', 'urgence admin');
    expect(off.status).toBe('disabled');
    expect(sandbox.isAvailable('fautif')).toBe(false);
    let called = 0;
    const refused = await sandbox.run('fautif', () => { called += 1; return 'jamais'; });
    expect(refused.ok).toBe(false);
    if (!refused.ok) { expect(refused.code).toBe('disabled'); expect(refused.error).toContain('urgence admin'); }
    expect(called).toBe(0);
    expect((await sandbox.run('autre', () => 'vivant')).ok).toBe(true);
    sandbox.reset('fautif');
    const back = await sandbox.run('fautif', () => 'retour');
    expect(back.ok).toBe(true);
    expect(sandbox.snapshot().map((e) => e.extensionId)).toEqual(expect.arrayContaining(['fautif', 'autre']));
  });

  it('refuse une exécution concurrente au-delà de la limite de confinement', async () => {
    const sandbox = new ExtensionSandbox({ maxConcurrentPerExtension: 1, timeoutMs: 100 });
    const first = sandbox.run('lent', async () => { await delay(25); return 1; });
    const second = await sandbox.run('lent', () => 2);
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.code).toBe('concurrency');
    expect((await first).ok).toBe(true);
  });
});
