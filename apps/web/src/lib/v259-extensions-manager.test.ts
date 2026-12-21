import { describe, expect, it } from 'vitest';
import { buildManagerExtensionsView } from './manager-extensions';
import { MANAGER_ACTION_SCOPES, createManagerAdminStore, addManagerAccessKey, performManagerAdminAction, type ManagerAction } from './manager-admin';

const basePayload = { ok: true, state: { plan: 'free', quota: { premium: false, limit: 1, used: 0, remaining: 1, enforced: true }, extensions: [
  { id: 'partenariats', name: 'Partenariats', status: 'installed_default', installed: true, active: true, trial: { used: false, active: false, expiresAt: null }, health: { status: 'healthy', label: 'Saine', active: true, isolated: false, failures: 0, totalCalls: 1, totalFailures: 0 } },
  { id: 'veille-statuts', name: 'Veille', status: 'available', installed: false, active: false, trial: { used: false, active: false, expiresAt: null }, health: { status: 'unavailable', label: 'Disponible', active: false, isolated: true, failures: 0, totalCalls: 0, totalFailures: 0 } },
  { id: 'faq-auto', name: 'FAQ', status: 'available', installed: false, declared: true, authorized: false, active: false, trial: { used: false, active: false, expiresAt: null }, health: { status: 'disabled', label: 'À autoriser', active: false, isolated: true, failures: 0, totalCalls: 0, totalFailures: 0 } },
  { id: 'annonces-planifiees', name: 'Annonces', status: 'available', installed: true, authorized: true, active: true, trial: { used: false, active: false, expiresAt: null }, health: { status: 'healthy', label: 'Saine', active: true, isolated: false, failures: 0, totalCalls: 1, totalFailures: 0 } },
] } };

describe('V2-59 — panneau manager extensions', () => {
  it('expose déclarer, ajouter, autoriser, retirer et protège installed_default', () => {
    const view = buildManagerExtensionsView(basePayload)!;
    const def = view.extensions.find((e) => e.id === 'partenariats')!;
    expect(def).toMatchObject({ installedDefault: true, canDeclare: false, canInstall: false, canAuthorize: false, canUninstall: false });
    const avail = view.extensions.find((e) => e.id === 'veille-statuts')!;
    expect(avail).toMatchObject({ canDeclare: true, canInstall: true, canAuthorize: false, canUninstall: false });
    const declared = view.extensions.find((e) => e.id === 'faq-auto')!;
    expect(declared).toMatchObject({ declared: true, authorized: false, statusLabel: 'À autoriser', canAuthorize: true, canToggle: false, canUninstall: false });
    const added = view.extensions.find((e) => e.id === 'annonces-planifiees')!;
    expect(added).toMatchObject({ canUninstall: true, canToggle: true, canIsolate: true });
  });

  it('audite chaque action d’extension avec le scope extensions.manage', () => {
    for (const action of ['extension.declare', 'extension.validate', 'extension.install', 'extension.uninstall'] as ManagerAction[]) {
      expect(MANAGER_ACTION_SCOPES[action]).toBe('extensions.manage');
    }
    const store = createManagerAdminStore();
    addManagerAccessKey(store, { id: 'k1', rawKey: 'vhp_test_secret', scopes: ['extensions.manage'] });
    for (const action of ['extension.declare', 'extension.validate', 'extension.install', 'extension.uninstall'] as ManagerAction[]) {
      const res = performManagerAdminAction(store, { rawKey: 'vhp_test_secret', action, target: 'veille-statuts', guildId: 'g1', now: 1000 });
      expect(res.ok).toBe(true);
      if (res.ok) { expect(res.result).toMatchObject({ extensionId: 'veille-statuts' }); expect(res.line).toContain(action); }
    }
    expect(store.audit).toHaveLength(4);
    expect(JSON.stringify(store.audit)).not.toContain('vhp_test_secret');
  });
});
