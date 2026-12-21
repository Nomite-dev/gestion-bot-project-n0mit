import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EXTENSION_ISOLATION_CONTRACT,
  ExtensionProviderGuard,
  maskProviderSecrets,
  type ExtensionProviderResult,
} from './extension-provider';

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('V2-46 — contrat d’isolation des fournisseurs d’extensions', () => {
  it('masque les secrets reconnaissables dans les erreurs fournisseur', () => {
    const raw = 'échec vhp_secret123 / NT-ABCD-1234-EFGH-5678 / Authorization: Bearer abc.def.ghi / api_key: sk_live_123456789 / token=xyz123';
    const masked = maskProviderSecrets(raw);
    expect(masked).toContain('vhp_••••••••');
    expect(masked).toContain('NT-••••-••••-••••-••••');
    expect(masked).toContain('Bearer [masqué]');
    expect(masked).not.toContain('secret123');
    expect(masked).not.toContain('abc.def.ghi');
    expect(masked).not.toContain('sk_live_123456789');
    expect(masked).not.toContain('xyz123');
    expect(maskProviderSecrets(new Error('boom avec secret=topsecret'))).not.toContain('topsecret');
  });

  it('exécute un fournisseur sain et expose les valeurs par défaut du contrat', async () => {
    expect(DEFAULT_EXTENSION_ISOLATION_CONTRACT).toMatchObject({ timeoutMs: 5000, failureThreshold: 3, cooldownMs: 30000, maxConcurrent: 2 });
    const guard = new ExtensionProviderGuard();
    const result = await guard.invoke('partenariats', async (signal) => {
      expect(signal.aborted).toBe(false);
      return 42;
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toBe(42);
    expect(guard.health('partenariats')).toMatchObject({ status: 'ready', failures: 0, totalCalls: 1, totalFailures: 0, lastStatus: 'ok' });
  });

  it('renvoie provider_error assaini puis ouvre le circuit après le seuil', async () => {
    let now = 1_000;
    const guard = new ExtensionProviderGuard({ failureThreshold: 2, cooldownMs: 5_000, timeoutMs: 100 }, () => now);
    const first = await guard.invoke('reglement', () => { throw new Error('panne fournisseur vhp_secret123'); });
    expect(first.ok).toBe(false);
    if (!first.ok) {
      expect(first.status).toBe('provider_error');
      expect(first.error).toContain('vhp_••••••••');
      expect(first.error).not.toContain('secret123');
    }
    now += 10;
    const second = await guard.invoke('reglement', () => { throw new Error('panne encore'); });
    expect(second.ok).toBe(false);
    if (!second.ok) {
      expect(second.status).toBe('provider_error');
      expect(second.retryAfterMs).toBeGreaterThan(0);
    }
    const open = await guard.invoke('reglement', () => 'jamais exécuté');
    expect(open.ok).toBe(false);
    if (!open.ok) {
      expect(open.status).toBe('circuit_open');
      expect(open.error).toMatch(/disjoncteur/i);
    }
    expect(guard.health('reglement').status).toBe('cooldown');
    // Une autre extension reste totalement disponible pendant l'ouverture du circuit.
    expect((await guard.invoke('partenariats', () => 'ok')).ok).toBe(true);
    now += 6_000;
    const recovered = await guard.invoke('reglement', () => 'retour');
    expect(recovered.ok).toBe(true);
    expect(guard.health('reglement').status).toBe('ready');
  });

  it('borne une exécution trop longue par un timeout et isole sans propager', async () => {
    const guard = new ExtensionProviderGuard({ timeoutMs: 10, failureThreshold: 1 });
    const result: ExtensionProviderResult<string> = await guard.invoke('lent', async () => { await delay(50); return 'trop tard'; });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe('timeout');
      expect(result.error).toMatch(/timeout/i);
      expect(result.retryAfterMs).toBeGreaterThan(0);
    }
    expect(guard.health('lent').status).toBe('cooldown');
  });

  it('désactive, réactive et remet le disjoncteur à zéro sans toucher aux autres extensions', async () => {
    const guard = new ExtensionProviderGuard();
    const off = guard.disable('casse', 'urgence admin token=secret123');
    expect(off.status).toBe('disabled');
    expect(off.disabledReason).not.toContain('secret123');
    const refused = await guard.invoke('casse', () => 'jamais');
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.status).toBe('disabled');
    expect((await guard.invoke('autre', () => 'vivante')).ok).toBe(true);
    guard.enable('casse');
    expect(guard.health('casse').status).toBe('ready');
    expect((await guard.invoke('casse', () => 'retour')).ok).toBe(true);
  });

  it('refuse au-delà de la concurrence maximale avec un statut provider_error', async () => {
    const guard = new ExtensionProviderGuard({ maxConcurrent: 1, timeoutMs: 200, failureThreshold: 5 });
    const first = guard.invoke('lent', async () => { await delay(25); return 1; });
    const second = await guard.invoke('lent', () => 2);
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.status).toBe('provider_error');
    expect((await first).ok).toBe(true);
    expect(guard.health('lent').totalFailures).toBe(1);
  });
});
