import { describe, expect, it } from 'vitest';
import { ExtensionRegistry, ExtensionRuntime } from './extension-registry';
import { MemoryExtensionStateStore } from './extension-state-store';
import { FAQ_AUTO_EXTENSION_ID } from './faq-auto';
import { VEILLE_STATUTS_EXTENSION_ID } from './veille-statuts';

function makeRuntime(store: MemoryExtensionStateStore) {
  return new ExtensionRuntime({ registry: new ExtensionRegistry(), stateStore: store });
}

describe('V2-49 — persistance Prisma de l’état des extensions par serveur', () => {
  it('conserve les défauts gratuits hors quota pour un serveur sans état persisté', async () => {
    const store = new MemoryExtensionStateStore();
    const runtime = makeRuntime(store);
    await runtime.loadGuild('bot-a', 'guild-1', true);
    const scope = { botId: 'bot-a', guildId: 'guild-1' };
    const entries = runtime.snapshot(scope);
    expect(entries.find((entry) => entry.id === 'partenariats')).toMatchObject({
      status: 'installed_default',
      installed: true,
      active: true,
      free: true,
      quotaExempt: true,
    });
    expect(entries.find((entry) => entry.id === FAQ_AUTO_EXTENSION_ID)).toMatchObject({
      status: 'installed_default',
      installed: true,
      active: true,
      quotaExempt: true,
    });
    expect(entries.find((entry) => entry.id === VEILLE_STATUTS_EXTENSION_ID)).toMatchObject({ status: 'available', installed: false });
    expect(runtime.quota('free', scope)).toMatchObject({ premium: false, limit: 1, used: 0, remaining: 1, enforced: true });
  });

  it('persiste l’installation d’une extension soumise au quota et survit à un redémarrage', async () => {
    const store = new MemoryExtensionStateStore();
    const scope = { botId: 'bot-a', guildId: 'guild-1' };
    const first = makeRuntime(store);
    await first.loadGuild('bot-a', 'guild-1', true);
    const installed = first.install('free', VEILLE_STATUTS_EXTENSION_ID, scope);
    expect(installed).toMatchObject({ ok: true });
    await first.flush();
    expect(store.rows.get('bot-a:guild-1:' + VEILLE_STATUTS_EXTENSION_ID)).toMatchObject({ installed: true, enabled: true });
    expect(first.quota('free', scope)).toMatchObject({ used: 1, remaining: 0 });

    // Nouveau runtime = redémarrage Render : l’état doit être rechargé depuis le magasin.
    const restarted = makeRuntime(store);
    await restarted.loadGuild('bot-a', 'guild-1', true);
    expect(restarted.isInstalled(VEILLE_STATUTS_EXTENSION_ID, scope)).toBe(true);
    expect(restarted.health(VEILLE_STATUTS_EXTENSION_ID, scope)).toMatchObject({ status: 'healthy', active: true });
    expect(restarted.quota('free', scope)).toMatchObject({ used: 1, remaining: 0 });
    const run = await restarted.runExtension(VEILLE_STATUTS_EXTENSION_ID, 'bot=ok', scope);
    expect(run.ok).toBe(true);
  });

  it('isole l’installation et l’activation entre deux serveurs du même bot', async () => {
    const store = new MemoryExtensionStateStore();
    const g1 = { botId: 'bot-a', guildId: 'guild-1' };
    const g2 = { botId: 'bot-a', guildId: 'guild-2' };
    const runtime = makeRuntime(store);
    await runtime.loadGuild('bot-a', 'guild-1', true);
    await runtime.loadGuild('bot-a', 'guild-2', true);
    expect(runtime.install('free', VEILLE_STATUTS_EXTENSION_ID, g1).ok).toBe(true);
    expect(runtime.setEnabled(VEILLE_STATUTS_EXTENSION_ID, false, g1).ok).toBe(true);
    expect(runtime.setEnabled('partenariats', false, g1).ok).toBe(true);
    await runtime.flush();

    expect(runtime.isInstalled(VEILLE_STATUTS_EXTENSION_ID, g1)).toBe(true);
    expect(runtime.isInstalled(VEILLE_STATUTS_EXTENSION_ID, g2)).toBe(false);
    expect(runtime.health('partenariats', g1)).toMatchObject({ status: 'disabled', active: false });
    expect(runtime.health('partenariats', g2)).toMatchObject({ status: 'healthy', active: true });
    expect(runtime.quota('free', g1)).toMatchObject({ used: 1 });
    expect(runtime.quota('free', g2)).toMatchObject({ used: 0, remaining: 1 });

    const restarted = makeRuntime(store);
    await restarted.loadGuild('bot-a', 'guild-1', true);
    await restarted.loadGuild('bot-a', 'guild-2', true);
    expect(restarted.health('partenariats', g1)).toMatchObject({ status: 'disabled', active: false });
    expect(restarted.health(VEILLE_STATUTS_EXTENSION_ID, g1)).toMatchObject({ status: 'disabled', active: false });
    const disabledRun = await restarted.runExtension(VEILLE_STATUTS_EXTENSION_ID, 'bot=ok', g1);
    expect(disabledRun).toMatchObject({ ok: false, status: 'disabled' });
    expect(restarted.health('partenariats', g2)).toMatchObject({ status: 'healthy', active: true });
    expect(restarted.isInstalled(VEILLE_STATUTS_EXTENSION_ID, g2)).toBe(false);
  });

  it('réactive une extension désactivée et persiste le réglage après redémarrage', async () => {
    const store = new MemoryExtensionStateStore();
    const scope = { botId: 'bot-a', guildId: 'guild-1' };
    const runtime = makeRuntime(store);
    await runtime.loadGuild('bot-a', 'guild-1', true);
    expect(runtime.setEnabled(FAQ_AUTO_EXTENSION_ID, false, scope).ok).toBe(true);
    await runtime.flush();
    const off = makeRuntime(store);
    await off.loadGuild('bot-a', 'guild-1', true);
    expect(off.isActive(FAQ_AUTO_EXTENSION_ID, scope)).toBe(false);
    expect(off.setEnabled(FAQ_AUTO_EXTENSION_ID, true, scope).ok).toBe(true);
    await off.flush();
    const on = makeRuntime(store);
    await on.loadGuild('bot-a', 'guild-1', true);
    expect(on.isActive(FAQ_AUTO_EXTENSION_ID, scope)).toBe(true);
    const result = await on.runExtension(FAQ_AUTO_EXTENSION_ID, 'comment inviter un ami ?', scope);
    expect(result.ok).toBe(true);
  });

  it('respecte le quota Free par serveur (une extension comptabilisée) et le plan Premium', async () => {
    const store = new MemoryExtensionStateStore();
    const g1 = { botId: 'bot-a', guildId: 'guild-1' };
    const g2 = { botId: 'bot-a', guildId: 'guild-2' };
    const runtime = makeRuntime(store);
    await runtime.loadGuild('bot-a', 'guild-1', true);
    await runtime.loadGuild('bot-a', 'guild-2', true);
    expect(runtime.install('free', VEILLE_STATUTS_EXTENSION_ID, g1).ok).toBe(true);
    expect(runtime.install('free', VEILLE_STATUTS_EXTENSION_ID, g1)).toMatchObject({ ok: false, code: 'already_installed' });
    await runtime.flush();
    expect(runtime.quota('free', g1)).toMatchObject({ used: 1, remaining: 0 });
    expect(runtime.install('premium', VEILLE_STATUTS_EXTENSION_ID, g2).ok).toBe(true);
    await runtime.flush();
    expect(runtime.quota('premium', g2)).toMatchObject({ premium: true, used: 1, remaining: null, enforced: false });
    expect(store.rows.size).toBe(2);
  });
});
