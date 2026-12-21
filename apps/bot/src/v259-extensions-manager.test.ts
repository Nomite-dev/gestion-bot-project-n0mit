import { describe, expect, it } from 'vitest';
import { ExtensionRuntime, BUILTIN_EXTENSION_CATALOG, type ExtensionRegistryEntry, type ExtensionScope } from './extension-registry';
import { MemoryExtensionStateStore } from './extension-state-store';

const scope: ExtensionScope = { botId: 'bot1', guildId: 'guild1' };
function runtime(store?: MemoryExtensionStateStore) { return new ExtensionRuntime({ stateStore: store, now: () => 1_800_000_000_000 }); }
function current(rt: ExtensionRuntime, id: string) { return rt.snapshot(scope).find((e) => e.id === id)!; }

describe('V2-59 — gestion manager des extensions', () => {
  it('déclare sans installer ni exécuter, puis bloque activation et exécution avant autorisation', async () => {
    const rt = runtime();
    const declared = rt.declare('free', 'veille-statuts', scope);
    expect(declared.ok).toBe(true);
    const entry = current(rt, 'veille-statuts');
    expect(entry).toMatchObject({ declared: true, authorized: false, installed: false, active: false });
    expect(entry.health.label).toBe('À autoriser');
    expect(rt.isAuthorized('veille-statuts', scope)).toBe(false);
    const toggle = rt.setEnabled('veille-statuts', true, scope) as { ok: boolean; code?: string };
    expect(toggle.ok).toBe(false);
    expect(toggle.code).toBe('not_authorized');
    const run = await rt.runExtension('veille-statuts', '{}', scope);
    expect(run.ok).toBe(false);
  });

  it('autorise explicitement une extension déclarée puis l’active réellement', async () => {
    const rt = runtime();
    expect(rt.declare('free', 'veille-statuts', scope).ok).toBe(true);
    const approved = rt.authorize('free', 'veille-statuts', scope);
    expect(approved.ok).toBe(true);
    const entry = current(rt, 'veille-statuts');
    expect(entry).toMatchObject({ declared: true, authorized: true, installed: true, active: true, status: 'installed_default' });
    expect(entry.health.status).toBe('healthy');
    expect(rt.isAuthorized('veille-statuts', scope)).toBe(true);
  });

  it('refuse autoriser sans déclaration et install/déclaration sur une extension par défaut', () => {
    const rt = runtime();
    const early = rt.authorize('free', 'veille-statuts', scope) as { ok: boolean; code?: string };
    expect(early).toMatchObject({ ok: false, code: 'not_declared' });
    const already = rt.declare('free', 'partenariats', scope) as { ok: boolean; code?: string };
    expect(already).toMatchObject({ ok: false, code: 'already_installed' });
  });

  it('ajoute puis retire une extension à la demande, et protège installed_default du retrait', () => {
    const rt = runtime();
    expect(rt.install('free', 'veille-statuts', scope).ok).toBe(true);
    expect(rt.quota('free', scope).used).toBe(1);
    expect(rt.uninstall('veille-statuts', scope).ok).toBe(true);
    expect(rt.quota('free', scope).used).toBe(0);
    expect(current(rt, 'veille-statuts').status).toBe('available');
    expect(rt.registry.list().filter((e: ExtensionRegistryEntry) => e.status === 'installed_default').length).toBeGreaterThan(0);
    expect(BUILTIN_EXTENSION_CATALOG.find((e) => e.id === 'partenariats')?.status).toBe('installed_default');
    expect(rt.uninstall('partenariats', scope).ok).toBe(false);
    expect(rt.isInstalled('partenariats', scope)).toBe(true);
  });

  it('persiste l’autorisation et le retrait dans le magasin', async () => {
    const store = new MemoryExtensionStateStore();
    const rt1 = runtime(store);
    expect(rt1.declare('free', 'veille-statuts', scope).ok).toBe(true);
    expect(rt1.authorize('free', 'veille-statuts', scope).ok).toBe(true);
    await rt1.flush();
    const rt2 = runtime(store);
    await rt2.loadGuild(scope.botId, scope.guildId, true);
    expect(rt2.isAuthorized('veille-statuts', scope)).toBe(true);
    expect(rt2.isActive('veille-statuts', scope)).toBe(true);
    expect(rt2.uninstall('veille-statuts', scope).ok).toBe(true);
    await rt2.flush();
    const rt3 = runtime(store);
    await rt3.loadGuild(scope.botId, scope.guildId, true);
    expect(rt3.isInstalled('veille-statuts', scope)).toBe(false);
  });
});
