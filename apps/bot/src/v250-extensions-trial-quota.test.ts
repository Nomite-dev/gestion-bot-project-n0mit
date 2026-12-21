import { describe, expect, it, vi } from 'vitest';
import { ExtensionRegistry, ExtensionRuntime, type ExtensionRegistryEntry, type ExtensionRegistryLike } from './extension-registry';
import { MemoryExtensionStateStore } from './extension-state-store';
import { VEILLE_STATUTS_EXTENSION_ID } from './veille-statuts';
import { ModuleManager } from './manager';
import { REGISTRY } from './commands';

function makeRuntime(store: MemoryExtensionStateStore, now: () => number) {
  return new ExtensionRuntime({ registry: new ExtensionRegistry(), stateStore: store, now });
}

function extraRegistry(): ExtensionRegistryLike {
  const base = new ExtensionRegistry().list();
  const extra: ExtensionRegistryEntry = {
    id: 'extra-test', name: 'Extra test', version: '1.0.0', description: 'Extension de test quota', status: 'available', source: 'catalog',
    installed: false, installable: true, hasRealHandler: true, free: true, quotaExempt: false, commands: [],
  };
  const all = () => [...base.map((entry) => ({ ...entry })), { ...extra }];
  return {
    list: all,
    get: (id) => all().find((entry) => entry.id === id),
    ownerOfCommand: () => undefined,
    statusCounts: () => ({ installed_default: 2, available: 2, coming_soon: 3, invalid: 0 }),
  };
}

describe('V2-50 — essais temporaires, quotas Free/Premium et doublon ping', () => {
  it('démarre un essai unique de 7 jours, le persiste et l’expire proprement', async () => {
    const store = new MemoryExtensionStateStore();
    let clock = Date.parse('2026-12-21T12:00:00Z');
    const now = () => clock;
    const scope = { botId: 'bot-a', guildId: 'guild-1' };
    const runtime = makeRuntime(store, now);
    await runtime.loadGuild('bot-a', 'guild-1', true);
    const trial = runtime.startTrial('free', VEILLE_STATUTS_EXTENSION_ID, scope);
    expect(trial).toMatchObject({ ok: true, expiresAt: '2026-12-28T12:00:00.000Z' });
    await runtime.flush();
    expect(store.rows.get('bot-a:guild-1:' + VEILLE_STATUTS_EXTENSION_ID)).toMatchObject({
      installed: true, enabled: true, trialUsed: true, trialExpiresAt: '2026-12-28T12:00:00.000Z',
    });
    expect(runtime.isInstalled(VEILLE_STATUTS_EXTENSION_ID, scope)).toBe(true);
    expect(runtime.trialInfo(VEILLE_STATUTS_EXTENSION_ID, scope)).toMatchObject({ used: true, active: true });

    const beforeEnd = makeRuntime(store, () => Date.parse('2026-12-27T12:00:00Z'));
    await beforeEnd.loadGuild('bot-a', 'guild-1', true);
    expect(beforeEnd.isInstalled(VEILLE_STATUTS_EXTENSION_ID, scope)).toBe(true);

    const afterEnd = makeRuntime(store, () => Date.parse('2026-12-29T12:00:00Z'));
    await afterEnd.loadGuild('bot-a', 'guild-1', true);
    expect(afterEnd.isInstalled(VEILLE_STATUTS_EXTENSION_ID, scope)).toBe(false);
    expect(afterEnd.quota('free', scope)).toMatchObject({ used: 0, remaining: 1 });
    expect(afterEnd.startTrial('free', VEILLE_STATUTS_EXTENSION_ID, scope)).toMatchObject({ ok: false, code: 'already_tried' });
    const normal = afterEnd.install('free', VEILLE_STATUTS_EXTENSION_ID, scope);
    expect(normal.ok).toBe(true);
    await afterEnd.flush();
    expect(afterEnd.isInstalled(VEILLE_STATUTS_EXTENSION_ID, scope)).toBe(true);
  });

  it('applique strictement le quota Free et lève la limite en Premium', async () => {
    const store = new MemoryExtensionStateStore();
    const scope = { botId: 'bot-a', guildId: 'guild-1' };
    const runtime = new ExtensionRuntime({ registry: extraRegistry(), stateStore: store });
    await runtime.loadGuild('bot-a', 'guild-1', true);
    expect(runtime.install('free', VEILLE_STATUTS_EXTENSION_ID, scope).ok).toBe(true);
    expect(runtime.quota('free', scope)).toMatchObject({ used: 1, limit: 1, remaining: 0 });
    expect(runtime.install('free', 'extra-test', scope)).toMatchObject({ ok: false, code: 'quota' });
    expect(runtime.startTrial('free', 'extra-test', scope)).toMatchObject({ ok: false, code: 'quota' });
    expect(runtime.quota('premium', scope)).toMatchObject({ premium: true, limit: null, remaining: null, enforced: false });
    expect(runtime.install('premium', 'extra-test', scope).ok).toBe(true);
    expect(runtime.quota('premium', scope)).toMatchObject({ used: 2 });
  });

  it('isole l’essai entre deux serveurs du même bot', async () => {
    const store = new MemoryExtensionStateStore();
    const g1 = { botId: 'bot-a', guildId: 'guild-1' };
    const g2 = { botId: 'bot-a', guildId: 'guild-2' };
    const runtime = makeRuntime(store, () => Date.parse('2026-12-21T12:00:00Z'));
    await runtime.loadGuild('bot-a', 'guild-1', true);
    await runtime.loadGuild('bot-a', 'guild-2', true);
    expect(runtime.startTrial('free', VEILLE_STATUTS_EXTENSION_ID, g1).ok).toBe(true);
    await runtime.flush();
    expect(runtime.trialInfo(VEILLE_STATUTS_EXTENSION_ID, g1)).toMatchObject({ used: true, active: true });
    expect(runtime.trialInfo(VEILLE_STATUTS_EXTENSION_ID, g2)).toMatchObject({ used: false, active: false });
    expect(runtime.isInstalled(VEILLE_STATUTS_EXTENSION_ID, g2)).toBe(false);
    expect(runtime.startTrial('free', VEILLE_STATUTS_EXTENSION_ID, g2).ok).toBe(true);
    expect(runtime.startTrial('free', VEILLE_STATUTS_EXTENSION_ID, g2)).toMatchObject({ ok: false, code: 'already_tried' });
  });

  it('ignore proprement le doublon ping au démarrage sans casser l’alias latence', () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
    const manager = new ModuleManager({} as any, {} as any, logger as any, undefined, {
      reserved: (name) => name === 'ping' || name === 'latence',
    });
    manager.register([{
      id: 'ping', name: 'Ping', version: '1.0.0', defaultEnabled: true, premium: false, events: [], dependsOn: [],
      commands: [{ data: { name: 'ping', toJSON: () => ({ name: 'ping', description: 'x' }) }, execute: async () => {} }],
    } as any]);
    expect(logger.warn).not.toHaveBeenCalled();
    expect(manager.commandsJson()).toEqual([]);
    expect(REGISTRY.get('ping')?.name).toBe('ping');
    expect(REGISTRY.get('latence')?.name).toBe('ping');
  });
});
