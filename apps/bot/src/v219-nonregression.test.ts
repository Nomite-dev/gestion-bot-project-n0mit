import { describe, expect, it } from 'vitest';
import { EXTENSION_API_VERSION, SDK_CONTRACT_VERSION } from '../../../packages/sdk/src/contracts';
import { ExtensionLifecycleManager } from '../../../packages/sdk/src/extension-lifecycle';
import { EXPERIENCE_FOOTER, experienceColor } from '../../../packages/experience/src/index';
import {
  FREE_RP_EXTENSION_LIMIT,
  canActivateRpExtension,
  computePlanUpdate,
  isRpExtension,
  maskLicenceKey,
  rpQuota,
} from './licence-admin';
import { buildOwnerReminder } from './owner-reminder';
import { buildServerHealthSummary, formatServerHealthForPanel, healthSummaryFields } from './server-summary';
import { draftFromAlerts, draftFromOwnerReminder } from '../../../modules/embed-studio/src/key-returns';

describe('V2-19 — non-régression school-rp, licences, /health et embed-studio', () => {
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

  it('conserve le quota RP et le masquage des licences', () => {
    expect(FREE_RP_EXTENSION_LIMIT).toBe(1);
    expect(isRpExtension('school-rp')).toBe(true);
    expect(isRpExtension('embed-studio')).toBe(false);
    expect(rpQuota('free', ['school-rp'])).toEqual({ premium: false, limit: 1, used: 1, remaining: 0, enforced: true });
    expect(canActivateRpExtension('free', ['school-rp'], 'school-rp-2')).toBe(false);
    expect(canActivateRpExtension('free', ['school-rp'], 'embed-studio')).toBe(true);
    const masked = maskLicenceKey('NT-1234-5678-9ABC-DEF0');
    expect(masked).toBe('NT-••••-••••-••••-DEF0');
    expect(masked).not.toContain('1234');
    expect(maskLicenceKey(null)).toBe('non liee');
    const now = new Date('2026-12-20T00:00:00.000Z');
    const monthly = computePlanUpdate({ plan: 'monthly', durationDays: 30, now });
    expect(monthly).toMatchObject({ plan: 'monthly', premium: true, licenceStatus: 'ACTIVE' });
    expect(monthly?.licenceValidUntil?.toISOString()).toBe('2027-01-19T00:00:00.000Z');
  });

  it('branche le rappel propriétaire réel sur embed-studio sans fuite de licence', () => {
    const reminder = buildOwnerReminder({
      botName: 'n0mit GestionBot', guildName: 'RP Scolaire', prefix: '!', onboarded: true,
      welcomeChannelId: 'c-welcome', logChannelId: 'c-logs',
      licenceMasked: maskLicenceKey('NT-1234-5678-9ABC-DEF0'), plan: 'monthly',
      licenceState: { state: 'active' }, dashboardUrl: 'https://nomite.example/bot/b1',
    });
    expect(reminder.ready).toBe(true);
    expect(reminder.title).toContain('Tout est pret');
    const embedded = draftFromOwnerReminder(reminder);
    expect(embedded.source).toBe('owner-reminder');
    expect(embedded.draft.title).toContain('RP Scolaire');
    expect(embedded.draft.footer).toBe(EXPERIENCE_FOOTER);
    expect(embedded.draft.color).toBe(experienceColor('success'));
    const values = embedded.draft.fields.map((field) => field.value).join(' | ');
    expect(values).toContain('NT-••••-••••-••••-DEF0');
    expect(values).not.toContain('1234');
    expect(embedded.truncated).toBe(false);
  });

  it('préserve le résumé /health, ses alertes, son digest et leur mise en embed', () => {
    const summary = buildServerHealthSummary({
      ok: false, status: 'degraded', guilds: 0, pingMs: 42, uptimeSec: 90,
      modules: [
        { id: 'school-rp', version: '2.0.0', cut: false },
        { id: 'embed-studio', version: '1.0.0', cut: false },
        { id: 'logs', version: '1.2.0', cut: true },
      ],
      automations: { enabled: true, automationsLoaded: 1, status: { failed: 1, lastError: 'token=secret123' } },
    });
    expect(summary.status).toBe('degraded');
    expect(summary.modulesTotal).toBe(3);
    expect(summary.modulesActive).toBe(2);
    expect(summary.modulesCut).toEqual(['logs']);
    expect(summary.alerts).toEqual(expect.arrayContaining([
      'service degrade',
      'module(s) coupe(s) : logs',
      '1 echec(s) automatisation',
      'derniere erreur automatisation presente',
    ]));
    expect(summary.alerts).toHaveLength(4);
    expect(summary.lastError).not.toContain('secret123');
    expect(summary.digest).toContain('Digest serveur');
    expect(summary.digest).toContain('Degrade');
    const fields = healthSummaryFields(summary);
    expect(fields.find((field) => field.name === 'Alertes')?.value).toContain('service degrade');
    expect(fields.find((field) => field.name === 'Digest')?.value).toContain('Digest serveur');
    const panel = formatServerHealthForPanel(summary);
    expect(panel.alerts).toEqual(summary.alerts);
    expect(panel.digest).toBe(summary.digest);

    const embedded = draftFromAlerts(summary);
    expect(embedded.source).toBe('alert');
    expect(embedded.draft.title).toBe('Alertes du service');
    expect(embedded.draft.color).toBe(experienceColor('warn'));
    expect(embedded.draft.fields).toHaveLength(summary.alerts.length);
    expect(embedded.draft.fields.map((field) => field.value)).toContain('service degrade');
    expect(embedded.draft.fields.map((field) => field.value).join(' | ')).not.toContain('secret123');
  });
});
