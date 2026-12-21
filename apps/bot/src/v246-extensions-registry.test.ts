import { afterEach, describe, expect, it, vi } from 'vitest';
import { PermissionFlagsBits } from 'discord.js';
import { EXTENSION_RUNTIME } from './commands';
import { loadExtensions, type ExtensionLoadResult } from './extensions';
import {
  ExtensionRegistry,
  ExtensionRuntime,
  canInstallExtension,
  createExtensionRuntime,
  describeExtensionStatus,
  extensionQuota,
  extensionStatusLabel,
  type ExtensionRegistryEntry,
} from './extension-registry';
import {
  EXTENSIONS_REFRESH_ID,
  buildExtensionsPanel,
  canManageExtensions,
  extensionToggleId,
  parseExtensionToggleId,
  toggleButtonLabel,
} from './extensions-panel';
import { buildHelp, searchHelp, type HelpContext } from './help';

const ctx: HelpContext = {
  prefix: '?',
  plan: 'free',
  licence: 'NT-••••',
  member: null,
  enabledCategories: new Set(['Outils', 'Jeux', 'Moderation', 'Tickets', 'Administration', 'Activite', 'Automod', 'Tirages', 'Membres', 'Serveur', 'Accueil', 'Owner']),
};

function loadedFixture(): ExtensionLoadResult {
  return {
    dir: 'fixture',
    extensions: [
      { id: 'reglement', manifest: { name: 'Messages types', version: '1.2.0', description: 'Modèles de messages.' }, commands: 2, commandNames: ['reglement', 'partenariat'] },
      { id: 'casse', manifest: { name: 'Casse' }, commands: 0, commandNames: [], error: 'manifest invalide : fuite vhp_secret123' },
    ],
    commands: [],
  };
}

function labelsOf(payload: { components: Array<{ toJSON: () => any }> }): string[] {
  const labels: string[] = [];
  for (const row of payload.components) {
    for (const component of row.toJSON().components ?? []) {
      if (typeof component.label === 'string') labels.push(component.label);
      if (typeof component.placeholder === 'string') labels.push(component.placeholder);
      for (const option of component.options ?? []) if (typeof option.label === 'string') labels.push(option.label);
    }
  }
  return labels;
}

function panelText(payload: { embeds: Array<{ toJSON: () => any }> }): string {
  const embed = payload.embeds[0]!.toJSON();
  return [embed.title, embed.description, ...(embed.fields ?? []).map((field: { name: string; value: string }) => field.name + ' : ' + field.value), embed.footer?.text].join('\n');
}

afterEach(() => {
  EXTENSION_RUNTIME.setEnabled('partenariats', true);
  EXTENSION_RUNTIME.setEnabled('reglement', true);
  EXTENSION_RUNTIME.setEnabled('faq-auto', true);
  vi.restoreAllMocks();
});

describe('V2-46 — registre typé d’extensions, quota et aide filtrée', () => {
  it('déclare Partenariats installée par défaut, gratuite et hors quota Free', () => {
    const registry = new ExtensionRegistry();
    const partner = registry.get('partenariats');
    expect(partner).toMatchObject({
      status: 'installed_default',
      installed: true,
      hasRealHandler: true,
      free: true,
      quotaExempt: true,
    });
    expect(partner?.commands).toEqual(['partenariat']);
    expect(describeExtensionStatus(partner!)).toBe('Gratuite · hors quota Free');
    const entries = registry.list();
    const quota = extensionQuota('free', entries);
    expect(quota).toEqual({ premium: false, limit: 1, used: 0, remaining: 1, enforced: true });
    expect(extensionQuota('monthly', entries)).toMatchObject({ premium: true, limit: null, used: 0, remaining: null, enforced: false });
  });

  it('marque les extensions futures coming_soon et refuse toute installation sans handler réel', () => {
    const entries = new ExtensionRegistry().list();
    const coming = entries.filter((entry) => entry.status === 'coming_soon');
    expect(coming.length).toBeGreaterThan(0);
    for (const entry of coming) {
      expect(entry.installed).toBe(false);
      expect(entry.hasRealHandler).toBe(false);
      expect(entry.installable).toBe(false);
      expect(extensionStatusLabel(entry.status)).toBe('Bientôt disponible');
      const decision = canInstallExtension('lifetime', entries, entry.id);
      expect(decision.allowed).toBe(false);
      expect(decision.code).toBe('coming_soon');
      expect(decision.reason).toMatch(/handler réel/i);
    }
    const noHandler: ExtensionRegistryEntry = {
      id: 'sans-handler', name: 'Sans handler', description: '', status: 'available', source: 'catalog', installed: false,
      installable: false, hasRealHandler: false, free: true, quotaExempt: false, commands: [],
    };
    expect(canInstallExtension('free', [...entries, noHandler], 'sans-handler')).toMatchObject({ allowed: false, code: 'no_handler' });
  });

  it('applique le quota Free aux extensions installées non exemptées', () => {
    const base = new ExtensionRegistry().list();
    const extra: ExtensionRegistryEntry = {
      id: 'extra', name: 'Extra', description: '', status: 'available', source: 'catalog', installed: false,
      installable: true, hasRealHandler: true, free: true, quotaExempt: false, commands: [],
    };
    const alreadyInstalled: ExtensionRegistryEntry = { ...extra, id: 'deja', installed: true, status: 'installed_default' };
    const entries = [...base, alreadyInstalled, extra];
    expect(extensionQuota('free', entries)).toMatchObject({ used: 1, limit: 1, remaining: 0, enforced: true });
    const blocked = canInstallExtension('free', entries, 'extra');
    expect(blocked).toMatchObject({ allowed: false, code: 'quota' });
    expect(blocked.reason).toContain('quota');
    expect(canInstallExtension('monthly', entries, 'extra').allowed).toBe(true);
  });

  it('fusionne le manifeste réel : reglement installée, partenariat rattaché à Partenariats', () => {
    const runtime = createExtensionRuntime(loadExtensions({ warn: vi.fn() }));
    expect(runtime.ownerOf('partenariat')).toBe('partenariats');
    expect(runtime.ownerOf('reglement')).toBe('reglement');
    expect(runtime.ownerOf('aide')).toBeUndefined();
    const reglement = runtime.snapshot().find((entry) => entry.id === 'reglement');
    expect(reglement).toMatchObject({ status: 'installed_default', installed: true, active: true });
    expect(reglement?.commands).toEqual(['reglement']);
  });

  it('isole une extension invalide et masque les secrets dans l’erreur', () => {
    const registry = new ExtensionRegistry(loadedFixture());
    const invalid = registry.get('casse');
    expect(invalid).toMatchObject({ status: 'invalid', installed: false, installable: false, hasRealHandler: false });
    expect(invalid?.error).toContain('vhp_••••••••');
    expect(invalid?.error).not.toContain('secret123');
    expect(registry.statusCounts()).toMatchObject({ installed_default: 3, coming_soon: 3, invalid: 1 });
    expect(canInstallExtension('free', registry.list(), 'casse')).toMatchObject({ allowed: false, code: 'invalid' });
  });

  it('affiche l’onglet discret Extensions avec badges Bientôt disponible et Invalide, libellés courts', () => {
    const home = buildHelp(ctx);
    const menu = home.components[0]!.toJSON() as { components: Array<{ options?: Array<{ value: string; label: string }> }> };
    const option = menu.components[0]?.options?.find((item) => item.value === 'extensions');
    expect(option?.label).toMatch(/^Extensions · \d+$/);
    const view = buildHelp(ctx, 'extensions');
    const text = panelText(view);
    expect(text).toContain('Extensions');
    expect(text).toContain('Bientôt disponible');
    expect(text).toContain('Invalide');
    expect(text).toContain('Partenariats');
    for (const label of labelsOf(view)) {
      expect(label.length, label).toBeLessThanOrEqual(22);
      expect(label, label).not.toMatch(/…|\.\.\./);
    }
  });

  it('?aide masque les commandes d’une extension désactivée et les réaffiche une fois activée', () => {
    const before = String(searchHelp(ctx, 'reglement').embeds[0]!.toJSON().description);
    expect(before).toContain('?reglement');
    const off = EXTENSION_RUNTIME.setEnabled('reglement', false);
    expect(off.ok).toBe(true);
    const hidden = String(searchHelp(ctx, 'reglement').embeds[0]!.toJSON().description);
    expect(hidden).not.toContain('?reglement');
    const extensionsView = panelText(buildHelp(ctx, 'extensions'));
    expect(extensionsView).toContain('Messages types');
    expect(extensionsView).toContain('Désactivée');
    expect(EXTENSION_RUNTIME.isCommandActive('reglement')).toBe(false);
    expect(EXTENSION_RUNTIME.isCommandActive('partenariat')).toBe(true);
    const back = EXTENSION_RUNTIME.setEnabled('reglement', true);
    expect(back.ok).toBe(true);
    expect(String(searchHelp(ctx, 'reglement').embeds[0]!.toJSON().description)).toContain('?reglement');
  });
});

describe('V2-46 — panneau manager et isolement sans crash', () => {
  it('réserve le panneau au propriétaire ou manager (Gérer le serveur)', () => {
    const manager = { has: (permission: bigint) => permission === PermissionFlagsBits.ManageGuild };
    const member = { has: () => false };
    expect(canManageExtensions(manager, 'u1', 'owner-guild', null)).toBe(true);
    expect(canManageExtensions(member, 'u1', 'owner-guild', null)).toBe(false);
    expect(canManageExtensions(member, 'owner-guild', 'owner-guild', null)).toBe(true);
    expect(canManageExtensions(member, 'owner-bot', 'owner-guild', 'owner-bot')).toBe(true);
    expect(parseExtensionToggleId('ext:toggle:reglement')).toBe('reglement');
    expect(parseExtensionToggleId('ext:refresh')).toBeNull();
    expect(extensionToggleId('partenariats')).toBe('ext:toggle:partenariats');
    expect(EXTENSIONS_REFRESH_ID).toBe('ext:refresh');
  });

  it('construit un panneau de santé lisible avec badges et boutons courts', () => {
    const runtime = new ExtensionRuntime({ registry: new ExtensionRegistry(loadedFixture()) });
    const payload = buildExtensionsPanel(runtime, { plan: 'free', prefix: '?' });
    const text = panelText(payload);
    expect(text).toContain('Partenariats');
    expect(text).toContain('Gratuite · hors quota Free');
    expect(text).toContain('Bientôt disponible');
    expect(text).toContain('Invalide');
    expect(text).toContain('vhp_••••••••');
    expect(text).not.toContain('secret123');
    expect(text).toContain('Partenariats gratuite et hors quota Free');
    const labels = labelsOf(payload);
    expect(labels).toContain('Couper Partenariats');
    expect(labels).toContain('Couper reglement');
    expect(labels).toContain('Couper FAQ');
    expect(labels).toContain('Actualiser');
    for (const label of labels) {
      expect(label.length, label).toBeLessThanOrEqual(22);
      expect(label, label).not.toMatch(/…|\.\.\./);
    }
    expect(toggleButtonLabel({ id: 'partenariats', name: 'Partenariats', active: false })).toBe('Activer Partenariats');
    expect(toggleButtonLabel({ id: 'reglement', name: 'Messages types', active: true })).toBe('Couper reglement');
  });

  it('active, désactive, isole et rétablit une extension sans affecter les autres', () => {
    const runtime = new ExtensionRuntime({ registry: new ExtensionRegistry(loadedFixture()) });
    expect(runtime.isCommandActive('reglement')).toBe(true);
    const off = runtime.setEnabled('reglement', false);
    expect(off.ok).toBe(true);
    expect(off.entry?.active).toBe(false);
    expect(runtime.health('reglement')).toMatchObject({ status: 'disabled', label: 'Désactivée', active: false, isolated: true });
    expect(runtime.isCommandActive('reglement')).toBe(false);
    expect(runtime.isCommandActive('partenariat')).toBe(true);
    expect(runtime.setEnabled('reglement', true).ok).toBe(true);
    expect(runtime.health('reglement')).toMatchObject({ status: 'healthy', active: true });
    const isolated = runtime.isolate('reglement', 'incident de test');
    expect(isolated.ok).toBe(true);
    expect(runtime.isActive('reglement')).toBe(false);
    expect(runtime.setEnabled('reglement', true).ok).toBe(true);
    expect(runtime.isActive('reglement')).toBe(true);
    expect(runtime.setEnabled('annonces-planifiees', true)).toMatchObject({ ok: false });
    expect(runtime.setEnabled('annonces-planifiees', true).message).toMatch(/Bientôt disponible/);
    expect(runtime.setEnabled('casse', true)).toMatchObject({ ok: false });
  });

  it('isole une extension en erreur après le seuil de disjonction, sans crasher le bot', async () => {
    const runtime = new ExtensionRuntime({ registry: new ExtensionRegistry(loadedFixture()) });
    let calls = 0;
    const broken = () => {
      calls += 1;
      throw new Error('panne fournisseur vhp_secret123');
    };
    for (let i = 0; i < 3; i += 1) {
      const result = await runtime.runCommand('reglement', broken);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.status).toBe('provider_error');
        expect(result.error).toContain('vhp_••••••••');
        expect(result.error).not.toContain('secret123');
      }
    }
    expect(calls).toBe(3);
    const health = runtime.health('reglement');
    expect(health).toMatchObject({ status: 'provider_error', isolated: true, active: false });
    expect(runtime.isCommandActive('reglement')).toBe(false);
    const blocked = await runtime.runCommand('reglement', () => { calls += 1; return 'jamais'; });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.status).toBe('circuit_open');
    expect(calls).toBe(3);
    // Le reste du bot continue : Partenariats répond normalement pendant l'incident.
    const partner = await runtime.runCommand('partenariat', () => 'panneau partenariats');
    expect(partner.ok).toBe(true);
    if (partner.ok) expect(partner.value).toBe('panneau partenariats');
    // Réactivation contrôlée depuis le panneau : le disjoncteur repart à zéro.
    expect(runtime.setEnabled('reglement', true).ok).toBe(true);
    const recovered = await runtime.runCommand('reglement', () => 'retour');
    expect(recovered.ok).toBe(true);
    if (recovered.ok) expect(recovered.value).toBe('retour');
    expect(runtime.health('reglement')).toMatchObject({ status: 'healthy', active: true });
  });

  it('refuse proprement une commande d’extension désactivée', async () => {
    const runtime = new ExtensionRuntime({ registry: new ExtensionRegistry(loadedFixture()) });
    runtime.setEnabled('reglement', false);
    let called = false;
    const out = await runtime.runCommand('reglement', () => { called = true; return 'jamais'; });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.status).toBe('disabled');
    expect(called).toBe(false);
  });
});
