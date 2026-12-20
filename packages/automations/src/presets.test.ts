import { describe, expect, it } from 'vitest';
import {
  AUTOMATION_PRESETS,
  STARTUP_PRESETS,
  automationPresetRecordId,
  presetToRecord,
  seedAutomationPresets,
  type AutomationPresetRecordData,
  type AutomationPresetStore,
} from './presets';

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

describe('V2-17 — presets d automatisations prêts à l emploi', () => {
  it('expose un catalogue stable, valide et sans collision', () => {
    expect(AUTOMATION_PRESETS.length).toBeGreaterThanOrEqual(4);
    const ids = AUTOMATION_PRESETS.map((preset) => preset.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const preset of AUTOMATION_PRESETS) {
      expect(preset.name.length).toBeGreaterThan(3);
      expect(preset.actions.length).toBeGreaterThan(0);
      expect(preset.maxRunsPerWindow).toBeGreaterThan(0);
      expect(preset.windowMs).toBeGreaterThan(0);
      expect(['log', 'audit_log', 'alert_channel', 'alert_dm', 'assign_role']).toContain(preset.actions[0]?.type);
    }
    for (const pack of STARTUP_PRESETS) {
      expect(pack.automationPresetIds.length).toBeGreaterThan(0);
      expect(pack.automationPresetIds.every((id) => ids.includes(id))).toBe(true);
    }
  });

  it('seed une base vide puis reste strictement idempotent au second passage', async () => {
    const { store, rows, creates } = createFakeStore();
    const first = await seedAutomationPresets(store, { botId: 'discord' });
    expect(first).toMatchObject({
      botId: 'discord', guildId: '*', packId: null, requested: AUTOMATION_PRESETS.length,
      created: AUTOMATION_PRESETS.length, existing: 0, failed: 0, unavailable: false,
    });
    expect(rows.size).toBe(AUTOMATION_PRESETS.length);
    expect(creates).toHaveLength(AUTOMATION_PRESETS.length);

    const second = await seedAutomationPresets(store, { botId: 'discord' });
    expect(second).toMatchObject({
      requested: AUTOMATION_PRESETS.length, created: 0, existing: AUTOMATION_PRESETS.length, failed: 0, unavailable: false,
    });
    expect(second.createdIds).toEqual([]);
    expect(rows.size).toBe(AUTOMATION_PRESETS.length);
    expect(creates).toHaveLength(AUTOMATION_PRESETS.length);
  });

  it('ne réécrit jamais une définition existante, même personnalisée', async () => {
    const preset = AUTOMATION_PRESETS[0]!;
    const custom = { ...presetToRecord(preset, 'discord', '*'), name: 'Nom personnalise par le serveur' };
    const { store, rows, creates } = createFakeStore([custom]);
    const result = await seedAutomationPresets(store, { botId: 'discord' });
    expect(result.created).toBe(AUTOMATION_PRESETS.length - 1);
    expect(result.existing).toBe(1);
    expect(result.existingIds).toContain(custom.id);
    expect(creates).not.toContain(custom.id);
    expect(rows.get(custom.id)?.name).toBe('Nom personnalise par le serveur');
  });

  it('produit des clés stables par pack de démarrage et par serveur', async () => {
    const { store, rows } = createFakeStore();
    const first = await seedAutomationPresets(store, { botId: 'discord', guildId: 'g1', packId: 'support' });
    expect(first.createdIds).toEqual([
      automationPresetRecordId('discord', 'g1', 'starter-ticket-ouvert'),
      automationPresetRecordId('discord', 'g1', 'starter-aide-message'),
    ]);
    expect(first.created).toBe(2);
    const replay = await seedAutomationPresets(store, { botId: 'discord', guildId: 'g1', packId: 'support' });
    expect(replay).toMatchObject({ created: 0, existing: 2, failed: 0 });
    expect(rows.size).toBe(2);
    const otherGuild = await seedAutomationPresets(store, { botId: 'discord', guildId: 'g2', packId: 'support' });
    expect(otherGuild.created).toBe(2);
    expect(rows.size).toBe(4);
  });

  it('ignore les presets ou packs inconnus sans lever', async () => {
    const { store, rows } = createFakeStore();
    const unknownPack = await seedAutomationPresets(store, { botId: 'discord', packId: 'inexistant' });
    expect(unknownPack).toMatchObject({ requested: 0, created: 0, unavailable: false });
    expect(unknownPack.skippedUnknown).toEqual(['pack:inexistant']);
    const partial = await seedAutomationPresets(store, { botId: 'discord', presetIds: ['starter-accueil-membre', 'inconnu'] });
    expect(partial.created).toBe(1);
    expect(partial.skippedUnknown).toEqual(['inconnu']);
    expect(rows.size).toBe(1);
  });

  it('ne casse pas le démarrage si la table automation_definitions est indisponible', async () => {
    const broken: AutomationPresetStore = {
      automationDefinitionRecord: {
        async findMany() { throw Object.assign(new Error('table absente'), { code: 'P2021' }); },
        async create() { throw new Error('ne doit pas etre appele'); },
      },
    };
    const result = await seedAutomationPresets(broken, { botId: 'discord' });
    expect(result).toMatchObject({ requested: AUTOMATION_PRESETS.length, created: 0, existing: 0, failed: AUTOMATION_PRESETS.length, unavailable: true });
    expect(result.createdIds).toEqual([]);
  });
});
