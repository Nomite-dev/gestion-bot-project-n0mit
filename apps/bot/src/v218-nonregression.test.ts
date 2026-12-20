import { describe, expect, it } from 'vitest';
import { EXTENSION_API_VERSION, SDK_CONTRACT_VERSION } from '../../../packages/sdk/src/contracts';
import { ExtensionLifecycleManager } from '../../../packages/sdk/src/extension-lifecycle';
import {
  FREE_RP_EXTENSION_LIMIT,
  canActivateRpExtension,
  computePlanUpdate,
  isRpExtension,
  maskLicenceKey,
  rpQuota,
} from './licence-admin';
import {
  AUTOMATION_PRESETS,
  STARTUP_PRESETS,
  presetToRecord,
  seedAutomationPresets,
  type AutomationPresetRecordData,
  type AutomationPresetStore,
} from '../../../packages/automations/src/presets';
import { buildServerHealthSummary } from './server-summary';
import {
  EMBED_PRESETS,
  RESPONSE_TEMPLATES,
  TICKET_TEMPLATES,
  applyEmbedPreset,
  buildServerDigest,
  experienceColor,
  renderTicketTemplate,
} from '../../../packages/experience/src/index';

function createFakeStore(initial: AutomationPresetRecordData[] = []) {
  const rows = new Map<string, AutomationPresetRecordData>(initial.map((row) => [row.id, row]));
  const creates: string[] = [];
  const store: AutomationPresetStore = {
    automationDefinitionRecord: {
      async findMany(args) {
        const ids = new Set(args.where.id.in);
        return [...rows.values()].filter((row) => ids.has(row.id)).map((row) => ({ id: row.id }));
      },
      async create(args) {
        if (rows.has(args.data.id)) {
          const error = new Error('unique violation');
          (error as { code?: string }).code = 'P2002';
          throw error;
        }
        rows.set(args.data.id, args.data);
        creates.push(args.data.id);
        return args.data;
      },
    },
  };
  return { store, rows, creates };
}

describe('V2-18 — non-régression school-rp, licences, presets et helpers', () => {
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

  it('conserve le quota RP gratuit et sa levée uniquement avec Premium', () => {
    expect(FREE_RP_EXTENSION_LIMIT).toBe(1);
    expect(isRpExtension('school-rp')).toBe(true);
    expect(isRpExtension('logs')).toBe(false);
    expect(rpQuota('free', ['school-rp'])).toEqual({ premium: false, limit: 1, used: 1, remaining: 0, enforced: true });
    expect(canActivateRpExtension('free', ['school-rp'], 'school-rp-2')).toBe(false);
    expect(canActivateRpExtension('free', ['school-rp'], 'logs')).toBe(true);
    expect(rpQuota('monthly', ['school-rp', 'school-rp-2'])).toEqual({ premium: true, limit: null, used: 2, remaining: null, enforced: false });
    expect(canActivateRpExtension('lifetime', ['school-rp'], 'school-rp-2')).toBe(true);
  });

  it('préserve le masquage des clés et les calculs de plan', () => {
    const key = 'NT-1234-5678-9ABC-DEF0';
    const masked = maskLicenceKey(key);
    expect(masked).toBe('NT-••••-••••-••••-DEF0');
    expect(masked).not.toContain('1234');
    expect(maskLicenceKey(null)).toBe('non liee');
    const now = new Date('2026-12-20T00:00:00.000Z');
    const monthly = computePlanUpdate({ plan: 'monthly', durationDays: 30, now });
    expect(monthly).toMatchObject({ plan: 'monthly', premium: true, licenceStatus: 'ACTIVE' });
    expect(monthly?.licenceValidUntil?.toISOString()).toBe('2027-01-19T00:00:00.000Z');
    expect(computePlanUpdate({ plan: 'lifetime', now })).toMatchObject({ plan: 'lifetime', premium: true, licenceValidUntil: null });
  });

  it('garde les presets V2-17 idempotents et sans effet sur school-rp', async () => {
    const { store, rows, creates } = createFakeStore();
    const first = await seedAutomationPresets(store, { botId: 'discord', guildId: 'g-v218', packId: 'support' });
    expect(first.created).toBe(2);
    const replay = await seedAutomationPresets(store, { botId: 'discord', guildId: 'g-v218', packId: 'support' });
    expect(replay).toMatchObject({ created: 0, existing: 2, failed: 0, unavailable: false });
    expect(rows.size).toBe(2);
    expect(creates).toHaveLength(2);

    const ids = AUTOMATION_PRESETS.map((preset) => preset.id);
    for (const pack of STARTUP_PRESETS) {
      expect(pack.automationPresetIds.every((id) => ids.includes(id))).toBe(true);
    }
    const rpPack = STARTUP_PRESETS.find((pack) => pack.id === 'rp-scolaire');
    expect(rpPack?.recommendedModules).not.toContain('school-rp');
    const custom = { ...presetToRecord(AUTOMATION_PRESETS[0]!, 'discord', 'g-v218'), name: 'Personnalise' };
    const { store: customStore, rows: customRows } = createFakeStore([custom]);
    const seeded = await seedAutomationPresets(customStore, { botId: 'discord', guildId: 'g-v218' });
    expect(seeded.existing).toBe(1);
    expect(customRows.get(custom.id)?.name).toBe('Personnalise');
  });

  it('expose le digest V2-18 à partir du résumé santé V2-17 sans casser les modules', () => {
    const summary = buildServerHealthSummary({
      ok: true, status: 'ok', guilds: 2, pingMs: 37, uptimeSec: 120,
      modules: [{ id: 'school-rp', version: '2.0.0', cut: false }, { id: 'logs', version: '1.2.0', cut: false }],
      automations: { enabled: true, automationsLoaded: 2, status: { failed: 0, lastError: null } },
    });
    expect(summary.modulesTotal).toBe(2);
    expect(summary.digest).toContain('Digest serveur');
    expect(summary.digest).toContain('Operationnel');
    expect(summary.digest).toContain('2 / 2 module(s) actif(s)');
    const digest = buildServerDigest({ guildName: 'RP Scolaire', memberCount: 50, health: summary });
    expect(digest.tone).toBe('success');
    expect(digest.color).toBe(experienceColor('success'));
    expect(digest.modulesLine).toContain('2 / 2');
    expect(digest.title).toContain('RP Scolaire');
  });

  it('fournit des gabarits et garde-fous d’expérience cohérents', () => {
    expect(TICKET_TEMPLATES.length).toBeGreaterThanOrEqual(4);
    expect(RESPONSE_TEMPLATES.length).toBeGreaterThanOrEqual(6);
    expect(EMBED_PRESETS.length).toBeGreaterThanOrEqual(4);
    const ticket = renderTicketTemplate('question-generale', { user: 'Alice', ticket: 'T-9' });
    expect(ticket?.title).toBe('Question enregistrée');
    expect(ticket?.description).toContain('Alice');
    const guarded = applyEmbedPreset('confirmation', { description: 'Action enregistrée' });
    expect(guarded.ok).toBe(true);
    expect(guarded.embed.color).toBe(experienceColor('success'));
    expect(guarded.embed.title).toBe('Confirmation');
  });
});
