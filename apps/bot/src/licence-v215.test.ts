import { describe, expect, it } from 'vitest';
import { canActivateRpExtension, computePlanUpdate, isPremiumPlan, isRpExtension, maskLicenceKey, normaliseLicenceKey, normaliseLicencePlan, planLabel, rpQuota } from './licence-admin';
import { buildOwnerReminder } from './owner-reminder';

describe('V2-15 — licences, plans et quota RP', () => {
  it('masque strictement une cle et normalise une cle collee', () => {
    const masked = maskLicenceKey('NT-AAAA-BBBB-CCCC-DDDD');
    expect(masked).toBe('NT-••••-••••-••••-DDDD');
    expect(masked).not.toContain('AAAA');
    expect(maskLicenceKey(masked)).toBe(masked);
    expect(maskLicenceKey(null)).toBe('non liee');
    expect(normaliseLicenceKey(' nt-1111-2222-3333-4444 ')).toBe('NT-1111-2222-3333-4444');
    expect(normaliseLicenceKey('pas-une-cle')).toBeNull();
  });

  it('gere mensuel, prolongation, a vie et gratuit', () => {
    const now = new Date('2026-12-20T12:00:00.000Z');
    const monthly = computePlanUpdate({ plan: 'monthly', now });
    expect(monthly).not.toBeNull();
    expect(monthly?.plan).toBe('monthly');
    expect(monthly?.planLabel).toBe('mensuel');
    expect(monthly?.premium).toBe(true);
    expect(monthly?.licenceValidUntil?.toISOString()).toBe('2027-01-19T12:00:00.000Z');
    expect(monthly?.licenceGraceUntil?.toISOString()).toBe('2027-01-26T12:00:00.000Z');

    const renewed = computePlanUpdate({ plan: 'monthly', currentPlan: 'monthly', validUntil: '2027-01-25T12:00:00.000Z', durationDays: 10, now });
    expect(renewed?.licenceValidUntil?.toISOString()).toBe('2027-02-04T12:00:00.000Z');
    expect(renewed?.summary).toContain('prolongee');

    const lifetime = computePlanUpdate({ plan: 'lifetime', now });
    expect(lifetime?.premium).toBe(true);
    expect(lifetime?.licenceValidUntil).toBeNull();
    expect(lifetime?.licenceGraceUntil).toBeNull();
    expect(planLabel(lifetime?.plan)).toBe('a vie');

    const free = computePlanUpdate({ plan: 'free', now });
    expect(free?.premium).toBe(false);
    expect(free?.licenceValidUntil).toBeNull();
    expect(computePlanUpdate({ plan: 'inconnu', now })).toBeNull();
    expect(normaliseLicencePlan('premium')).toBe('lifetime');
    expect(isPremiumPlan('premium')).toBe(true);
  });

  it('applique le quota d extensions RP actives sans Premium', () => {
    const free = rpQuota('free', ['school-rp']);
    expect(free).toMatchObject({ premium: false, limit: 1, used: 1, remaining: 0, enforced: true });
    const lifetime = rpQuota('lifetime', ['school-rp', 'school-rp-2']);
    expect(lifetime).toMatchObject({ premium: true, limit: null, used: 2, remaining: null });
    expect(isRpExtension('school-rp')).toBe(true);
    expect(isRpExtension('school-rp-2')).toBe(true);
    expect(isRpExtension('logs')).toBe(false);
    expect(canActivateRpExtension('free', ['school-rp'], 'school-rp')).toBe(true);
    expect(canActivateRpExtension('free', ['school-rp'], 'school-rp-2')).toBe(false);
    expect(canActivateRpExtension('lifetime', ['school-rp'], 'school-rp-2')).toBe(true);
  });

  it('construit un rappel proprietaire utile selon ce qui est configure', () => {
    const incomplete = buildOwnerReminder({
      botName: 'Bot test', guildName: 'Serveur test', prefix: '!', onboarded: false,
      welcomeChannelId: null, logChannelId: '123', licenceMasked: 'NT-••••-••••-••••-DDDD', plan: 'monthly',
      licenceState: { state: 'ACTIVE' }, dashboardUrl: 'https://exemple.test/bot/1',
    });
    expect(incomplete.ready).toBe(false);
    expect(incomplete.missing).toEqual(['le prefixe', 'le salon d accueil']);
    expect(incomplete.fields.some((f) => f.name === 'Licence et plan' && f.value.includes('mensuel'))).toBe(true);
    expect(incomplete.fields.some((f) => f.name === 'Resume')).toBe(false);
    const allText = JSON.stringify(incomplete);
    expect(allText).not.toContain('AAAA');

    const ready = buildOwnerReminder({
      botName: 'Bot test', guildName: 'Serveur test', prefix: '?', onboarded: true,
      welcomeChannelId: 'w', logChannelId: 'l', licenceMasked: 'NT-••••-••••-••••-DDDD', plan: 'lifetime',
    });
    expect(ready.ready).toBe(true);
    expect(ready.missing).toEqual([]);
    expect(ready.title).toContain('Tout est pret');
    expect(ready.fields.some((f) => f.name === 'Resume')).toBe(true);
  });
});
