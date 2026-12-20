import { describe, expect, it } from 'vitest';
import { EXTENSION_API_VERSION, SDK_CONTRACT_VERSION } from '../../../packages/sdk/src/contracts';
import { ExtensionLifecycleManager } from '../../../packages/sdk/src/extension-lifecycle';
import {
  FREE_RP_EXTENSION_LIMIT,
  canActivateRpExtension,
  computePlanUpdate,
  isPremiumPlan,
  isRpExtension,
  maskLicenceKey,
  normaliseLicenceKey,
  rpQuota,
} from './licence-admin';
import { getStartupPresetPack } from '../../../packages/automations/src/presets';

describe('V2-17 — non-régression school-rp et licences', () => {
  it('charge et active toujours le contrat SDK school-rp 2.0.0', () => {
    const manager = new ExtensionLifecycleManager();
    const installed = manager.install({
      id: 'school-rp', name: 'School RP', version: '2.0.0', sdkVersion: SDK_CONTRACT_VERSION,
      apiVersion: EXTENSION_API_VERSION, capabilities: ['commands'], webhookEvents: ['ticket.created'],
      permissions: ['school-rp.config', 'school-rp.view'],
    });
    expect(installed.ok).toBe(true);
    if (!installed.ok) throw new Error('installation school-rp refusee');
    expect(installed.value.id).toBe('school-rp');
    expect(manager.activate('school-rp').ok).toBe(true);
    expect(manager.canLoad('school-rp')).toBe(true);
    expect(manager.status('school-rp')?.version).toBe('2.0.0');
  });

  it('conserve le quota gratuit : une seule extension RP active sans Premium', () => {
    expect(FREE_RP_EXTENSION_LIMIT).toBe(1);
    expect(isRpExtension('school-rp')).toBe(true);
    expect(isRpExtension('school-rp-2')).toBe(true);
    expect(isRpExtension('rp-staff')).toBe(true);
    expect(isRpExtension('logs')).toBe(false);
    expect(rpQuota('free', ['school-rp'])).toEqual({ premium: false, limit: 1, used: 1, remaining: 0, enforced: true });
    expect(rpQuota('free', ['school-rp', 'school-rp', 'logs'])).toEqual({ premium: false, limit: 1, used: 1, remaining: 0, enforced: true });
    expect(canActivateRpExtension('free', [], 'school-rp')).toBe(true);
    expect(canActivateRpExtension('free', ['school-rp'], 'school-rp')).toBe(true);
    expect(canActivateRpExtension('free', ['school-rp'], 'school-rp-2')).toBe(false);
    expect(canActivateRpExtension('free', ['school-rp'], 'logs')).toBe(true);
    expect(canActivateRpExtension('free', ['rp-staff'], 'school-rp')).toBe(false);
  });

  it('lève le quota RP uniquement avec un plan Premium', () => {
    expect(isPremiumPlan('free')).toBe(false);
    expect(isPremiumPlan('monthly')).toBe(true);
    expect(isPremiumPlan('lifetime')).toBe(true);
    expect(rpQuota('monthly', ['school-rp', 'school-rp-2'])).toEqual({ premium: true, limit: null, used: 2, remaining: null, enforced: false });
    expect(rpQuota('lifetime', ['school-rp', 'school-rp-2', 'school-rp-3'])).toEqual({ premium: true, limit: null, used: 3, remaining: null, enforced: false });
    expect(canActivateRpExtension('monthly', ['school-rp'], 'school-rp-2')).toBe(true);
    expect(canActivateRpExtension('lifetime', ['school-rp'], 'school-rp-2')).toBe(true);
  });

  it('préserve le masquage des clés et les calculs de plan mensuel', () => {
    const key = 'NT-1234-5678-9ABC-DEF0';
    expect(normaliseLicenceKey('  nt-1234-5678-9abc-def0  ')).toBe(key);
    expect(normaliseLicenceKey('NT-1234')).toBeNull();
    const masked = maskLicenceKey(key);
    expect(masked).toBe('NT-••••-••••-••••-DEF0');
    expect(masked).not.toContain('1234');
    expect(masked).not.toContain('5678');
    expect(masked).not.toContain('9ABC');
    expect(maskLicenceKey(null)).toBe('non liee');

    const now = new Date('2026-12-20T00:00:00.000Z');
    const monthly = computePlanUpdate({ plan: 'monthly', durationDays: 30, now });
    expect(monthly).not.toBeNull();
    expect(monthly).toMatchObject({ plan: 'monthly', planLabel: 'mensuel', premium: true, licenceStatus: 'ACTIVE' });
    expect(monthly?.licenceValidUntil?.toISOString()).toBe('2027-01-19T00:00:00.000Z');
    expect(monthly?.licenceGraceUntil?.toISOString()).toBe('2027-01-26T00:00:00.000Z');
    const lifetime = computePlanUpdate({ plan: 'lifetime', now });
    expect(lifetime).toMatchObject({ plan: 'lifetime', premium: true, licenceValidUntil: null, licenceGraceUntil: null });
    const free = computePlanUpdate({ plan: 'free', now });
    expect(free).toMatchObject({ plan: 'free', premium: false, licenceValidUntil: null });
  });

  it('garde les packs de démarrage sans effet sur school-rp ni sur les licences', () => {
    const pack = getStartupPresetPack('rp-scolaire');
    expect(pack?.automationPresetIds.length).toBeGreaterThan(0);
    expect(pack?.recommendedModules).not.toContain('school-rp');
    expect(isRpExtension('school-rp')).toBe(true);
    expect(rpQuota('free', ['school-rp']).limit).toBe(1);
  });
});
