import { describe, expect, it } from 'vitest';
import { EXTENSION_API_VERSION } from './contracts';
import { ExtensionLifecycleManager } from './extension-lifecycle';

const contract = (version = '2.0.0', over: Record<string, unknown> = {}) => ({ id: 'school-rp', name: 'School RP', version, sdkVersion: '2.0.0', apiVersion: EXTENSION_API_VERSION, capabilities: ['commands'], webhookEvents: ['ticket.created'], permissions: ['school-rp.view'], ...over });

describe('V2-10 — cycle de vie des extensions', () => {
  it('installe une extension strictement valide puis l’active explicitement', () => {
    const lc = new ExtensionLifecycleManager({ clock: () => new Date('2026-12-20T12:00:00Z') });
    const installed = lc.install(contract());
    expect(installed.ok).toBe(true);
    if (installed.ok) { expect(installed.value.state).toBe('installed'); expect(installed.value.version).toBe('2.0.0'); }
    expect(lc.canLoad('school-rp')).toBe(false);
    const active = lc.activate('school-rp');
    expect(active.ok).toBe(true);
    expect(lc.canLoad('school-rp')).toBe(true);
  });

  it('refuse installation invalide et doublon', () => {
    const lc = new ExtensionLifecycleManager();
    expect(lc.install(contract('2.0.0', { permissions: ['invalide'] })).ok).toBe(false);
    expect(lc.install(contract('2.0.0', { extra: 1 })).ok).toBe(false);
    expect(lc.install(contract()).ok).toBe(true);
    expect(lc.install(contract()).ok).toBe(false);
  });

  it('contrôle les mises à jour : monotone, même majeure, identifiant figé', () => {
    const lc = new ExtensionLifecycleManager();
    lc.install(contract('2.0.0'));
    lc.activate('school-rp');
    expect(lc.update('school-rp', contract('2.0.0')).ok).toBe(false);
    expect(lc.update('school-rp', contract('1.9.0')).ok).toBe(false);
    expect(lc.update('school-rp', contract('3.0.0')).ok).toBe(false);
    expect(lc.update('school-rp', contract('2.1.0', { id: 'autre' })).ok).toBe(false);
    const updated = lc.update('school-rp', contract('2.1.0'));
    expect(updated.ok).toBe(true);
    if (updated.ok) { expect(updated.value.version).toBe('2.1.0'); expect(updated.value.previousVersion).toBe('2.0.0'); expect(updated.value.state).toBe('active'); }
  });

  it('désactive sans supprimer, réactive et bloque une extension en échec', () => {
    const lc = new ExtensionLifecycleManager();
    lc.install(contract());
    lc.activate('school-rp');
    const off = lc.deactivate('school-rp', 'maintenance');
    expect(off.ok).toBe(true);
    if (off.ok) expect(off.value.state).toBe('disabled');
    expect(lc.canLoad('school-rp')).toBe(false);
    expect(lc.status('school-rp')?.reason).toBe('maintenance');
    expect(lc.update('school-rp', contract('2.0.1')).ok).toBe(true);
    expect(lc.status('school-rp')?.state).toBe('disabled');
    expect(lc.activate('school-rp').ok).toBe(true);
    lc.markFailed('school-rp', 'contrat cassé');
    expect(lc.activate('school-rp').ok).toBe(false);
    expect(lc.list().length).toBe(1);
  });
});
