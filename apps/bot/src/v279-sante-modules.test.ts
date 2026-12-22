import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHANGELOG, VERSION } from './changelog';
import { ModuleHealthMonitor, mergeModuleHealthReports } from './module-health';
import { ModuleManager } from './manager';
import { REGISTRY, SLASH_JSON } from './commands';
import { planSlashSync } from './slash-sync';

const ROOT = process.cwd();
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');
const rappelPayload = {
  name: 'rappel',
  description: 'Creer, lister ou annuler un rappel personnel borne.',
  options: [
    { type: 3, name: 'action', description: 'Action', required: true, choices: [{ name: 'Creer', value: 'creer' }] },
    { type: 3, name: 'duree', description: 'Duree' },
    { type: 3, name: 'texte', description: 'Texte' },
    { type: 3, name: 'identifiant', description: 'Identifiant' },
  ],
};
const autresModules = Array.from({ length: 19 }, (_, i) => ({ name: 'module-neutre-' + String(i + 1).padStart(2, '0'), description: 'Commande de module existante' }));
const plan = planSlashSync({ moduleCommands: [rappelPayload, ...autresModules], botCommands: SLASH_JSON });

function manifest(id: string, commandName: string, execute: (interaction: unknown, ctx: unknown) => Promise<void>) {
  return {
    id,
    name: id,
    version: '1.0.0',
    defaultEnabled: true,
    premium: false,
    events: [],
    dependsOn: [],
    commands: [{ data: { name: commandName, toJSON: () => ({ name: commandName, description: 'test' }) }, execute }],
  } as never;
}

function interactionFor(name: string) {
  const reply = vi.fn(async () => {});
  const followUp = vi.fn(async () => {});
  const interaction = {
    isChatInputCommand: () => true,
    commandName: name,
    guildId: 'g1',
    options: { getSubcommand: () => null },
    reply,
    followUp,
    deferred: false,
    replied: false,
  } as never;
  return { interaction, reply, followUp };
}

describe('V2-79 - sante bornee des modules', () => {
  it('publie 0.3.15, documente le rapport et garde les compteurs slash inchanges', () => {
    expect(VERSION).toBe(CHANGELOG[0]?.version);
    expect(CHANGELOG.some((entry) => entry.version === '0.3.15')).toBe(true);
    expect(read('apps/bot/src/changelog.ts')).toContain("version: '0.3.15'");
    const note = read('docs/v2-79-sante-modules.md');
    expect(note).toContain('V2-79');
    expect(note).toContain('435 / 223 / 23');
    expect(note).toContain('25 migrations');
    expect(note).toContain('moduleHealth');
    expect(REGISTRY.all()).toHaveLength(415);
    expect(SLASH_JSON).toHaveLength(415);
    expect(plan.counts.available).toBe(435);
    expect(plan.counts.unique).toBe(223);
    expect(plan.counts.skipped).toBe(23);
  });

  it('borne les compteurs de latence et signale les executions lentes et les coupures', () => {
    const monitor = new ModuleHealthMonitor({ windowMs: 1000, maxFaultSamples: 3, slowMs: 100, maxLatencyMs: 1000, maxCount: 5, maxModules: 4 });
    expect(monitor.track('alpha')).toBe(true);
    expect(monitor.track('beta')).toBe(true);
    expect(monitor.recordExecution('alpha', 25, 1000)).toBe(true);
    expect(monitor.recordExecution('alpha', 250, 2000)).toBe(true);
    expect(monitor.recordExecution('alpha', 5000, 3000)).toBe(true);
    const report = monitor.snapshot(3000, ['alpha']);
    expect(report.ok).toBe(false);
    expect(report.status).toBe('degraded');
    expect(report.alerts.some((alert) => alert.includes('coupe'))).toBe(true);
    const alpha = report.modules.find((m) => m.id === 'alpha');
    expect(alpha).toMatchObject({ executions: 3, slow: 2, totalMs: 1275, avgMs: 425, maxMs: 1000, lastMs: 1000, cut: true, status: 'cut' });
    const beta = report.modules.find((m) => m.id === 'beta');
    expect(beta).toMatchObject({ executions: 0, faultsRecent: 0, cut: false, status: 'ok' });
  });

  it('borne les echantillons d erreurs, les compteurs et la fenetre glissante', () => {
    const monitor = new ModuleHealthMonitor({ windowMs: 1000, maxFaultSamples: 3, maxCount: 5 });
    for (let i = 0; i < 10; i += 1) monitor.recordFault('alpha', i * 10);
    const recent = monitor.snapshot(1000, []);
    const alpha = recent.modules.find((m) => m.id === 'alpha');
    expect(alpha).toMatchObject({ faults: 5, faultsRecent: 3, status: 'degraded' });
    expect(recent.ok).toBe(false);
    expect(alpha?.lastFaultAgeSec).toBeGreaterThanOrEqual(0);
    const old = monitor.snapshot(2000, []);
    const alphaOld = old.modules.find((m) => m.id === 'alpha');
    expect(alphaOld).toMatchObject({ faults: 5, faultsRecent: 0, status: 'ok' });
    expect(old.ok).toBe(true);
  });

  it('plafonne le nombre de modules suivis sans boucle ni fuite', () => {
    const monitor = new ModuleHealthMonitor({ maxModules: 2, maxCount: 10 });
    expect(monitor.track('a')).toBe(true);
    expect(monitor.track('b')).toBe(true);
    expect(monitor.track('c')).toBe(false);
    expect(monitor.recordExecution('c', 10, 0)).toBe(false);
    const report = monitor.snapshot(0, []);
    expect(report.modules.map((m) => m.id)).toEqual(['a', 'b']);
    expect(report.totals.droppedModules).toBe(2);
    expect(report.ok).toBe(false);
    expect(report.alerts.some((alert) => alert.includes('plafond'))).toBe(true);
  });

  it('normalise les identifiants et ne recopie jamais de secret dans le rapport', () => {
    const monitor = new ModuleHealthMonitor({ maxModules: 4 });
    expect(monitor.track(' vhp_secret_test ')).toBe(true);
    expect(monitor.track('Accueil:Test ')).toBe(true);
    monitor.recordFault('vhp_secret_test', 1000);
    const report = monitor.snapshot(1000, []);
    const raw = JSON.stringify(report);
    expect(raw).not.toContain('vhp_secret_test');
    expect(report.modules.some((m) => m.id === 'module-masque')).toBe(true);
    expect(report.modules.some((m) => m.id === 'accueil:test')).toBe(true);
  });

  it('fusionne plusieurs rapports de bots en un seul rapport borne', () => {
    const m1 = new ModuleHealthMonitor({ maxModules: 3 });
    const m2 = new ModuleHealthMonitor({ maxModules: 3 });
    m1.recordExecution('alpha', 40, 1000);
    m1.recordFault('alpha', 1000);
    m2.recordExecution('alpha', 100, 2000);
    m2.recordFault('alpha', 2000);
    const merged = mergeModuleHealthReports([m1.snapshot(2000), m2.snapshot(2000)]);
    expect(merged.totals.modules).toBe(1);
    expect(merged.modules[0]).toMatchObject({ id: 'alpha', executions: 2, faults: 2, faultsRecent: 2, cut: false, status: 'degraded' });
    expect(merged.ok).toBe(false);
    expect(JSON.stringify(merged)).not.toContain('vhp_');
  });

  it('branche ModuleManager sur les executions, les erreurs et la coupure apres repetitions', async () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), child: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }) };
    const store = { isEnabled: async () => true, getSettings: async () => ({}), setSettings: async () => {} };
    const manager = new ModuleManager({} as never, store as never, logger as never);
    const ok = vi.fn(async () => {});
    const boom = vi.fn(async () => { throw new Error('secret vhp_test_ne_pas_exposer'); });
    manager.register([
      manifest('alpha', 'alpha', ok),
      manifest('beta', 'beta', boom),
    ]);
    const good = interactionFor('alpha');
    const bad = interactionFor('beta');
    await manager.handleInteraction(good.interaction);
    for (let i = 0; i < 5; i += 1) await manager.handleInteraction(bad.interaction);
    const report = manager.healthReport();
    const alpha = report.modules.find((m) => m.id === 'alpha');
    const beta = report.modules.find((m) => m.id === 'beta');
    expect(alpha).toMatchObject({ executions: 1, faults: 0, faultsRecent: 0, status: 'ok' });
    expect(beta).toMatchObject({ executions: 5, faults: 5, faultsRecent: 5, cut: true, status: 'cut' });
    expect(report.ok).toBe(false);
    expect(report.totals.cut).toBe(1);
    expect(JSON.stringify(report)).not.toContain('vhp_test_ne_pas_exposer');
    expect(ok).toHaveBeenCalledTimes(1);
    expect(boom).toHaveBeenCalledTimes(5);
    expect(bad.reply).toHaveBeenCalledTimes(5);
  });
});
