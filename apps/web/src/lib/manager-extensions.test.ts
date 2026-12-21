import { describe, expect, it } from 'vitest';
import { buildManagerExtensionsView } from './manager-extensions';

describe('V2-52 — vue extensions du panel manager', () => {
  it('expose statuts, quota, essai et isolation provider_error sans modifier la réponse source', () => {
    const payload = {
      ok: true,
      state: {
        plan: 'free',
        quota: { premium: false, limit: 1, used: 1, remaining: 0, enforced: true },
        extensions: [
          { id: 'partenariats', name: 'Partenariats', status: 'installed_default', installed: true, active: true, free: true, quotaExempt: true, trial: { used: false, active: false, expiresAt: null }, health: { status: 'healthy', label: 'Saine', active: true, isolated: false, failures: 0, totalCalls: 4, totalFailures: 0 } },
          { id: 'veille-statuts', name: 'Veille des statuts', description: 'Surveillance', status: 'available', installed: false, active: false, free: false, quotaExempt: false, trial: { used: false, active: false, expiresAt: null }, health: { status: 'unavailable', label: 'Disponible', active: false, isolated: true, failures: 0, totalCalls: 0, totalFailures: 0 } },
          { id: 'connecteur-vps', name: 'Connecteur VPS', status: 'installed_default', installed: true, active: false, trial: { used: false, active: false, expiresAt: null }, health: { status: 'provider_error', label: 'Erreur fournisseur · isolée', active: false, isolated: true, failures: 3, totalCalls: 7, totalFailures: 3, lastError: 'timeout du fournisseur', circuitOpenUntil: 1799999999999 } },
        ],
      },
    };
    const view = buildManagerExtensionsView(payload);
    expect(view).not.toBeNull();
    expect(view?.plan).toBe('free');
    expect(view?.quota).toEqual({ premium: false, limit: 1, used: 1, remaining: 0, enforced: true });
    expect(view?.totals).toMatchObject({ total: 3, installed: 2, active: 1, providerErrors: 1 });
    const trial = view?.extensions.find((entry) => entry.id === 'veille-statuts');
    expect(trial).toMatchObject({ statusLabel: 'Disponible', trialBlockedByQuota: true, canTrial: false, tone: 'warn' });
    const broken = view?.extensions.find((entry) => entry.id === 'connecteur-vps');
    expect(broken).toMatchObject({ providerError: true, tone: 'err', canToggle: true, canIsolate: false });
    expect(broken?.health).toMatchObject({ status: 'provider_error', isolated: true, failures: 3, lastError: 'timeout du fournisseur' });
    expect(payload.state.extensions[2]?.health.status).toBe('provider_error');
  });

  it('autorise l’essai quand le quota Premium est illimité et signale les statuts invalides', () => {
    const view = buildManagerExtensionsView({ state: {
      plan: 'premium',
      quota: { premium: true, limit: null, used: 2, enforced: false },
      extensions: [
        { id: 'nouvelle-ext', name: 'Nouvelle', status: 'available', installed: false, trial: { used: false, active: false, expiresAt: null }, health: { status: 'unavailable', label: 'Disponible' } },
        { id: 'casse', name: 'Cassée', status: 'invalid', installed: false, trial: { used: false, active: false, expiresAt: null }, health: { status: 'invalid', label: 'Invalide' } },
      ],
    } });
    expect(view?.quota).toEqual({ premium: true, limit: null, used: 2, remaining: null, enforced: false });
    expect(view?.extensions[0]).toMatchObject({ canTrial: true, trialBlockedByQuota: false });
    expect(view?.extensions[1]).toMatchObject({ tone: 'err', canToggle: false, canIsolate: false, canTrial: false });
  });

  it('retourne null pour une réponse absente ou mal formée', () => {
    expect(buildManagerExtensionsView(null)).toBeNull();
    expect(buildManagerExtensionsView({ ok: true })).toBeNull();
    expect(buildManagerExtensionsView({ state: 'oups' })).toBeNull();
  });
});
