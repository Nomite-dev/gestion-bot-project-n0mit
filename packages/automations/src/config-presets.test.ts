import { describe, expect, it } from 'vitest';
import {
  CONFIG_PRESETS,
  CONFIG_PRESET_PREVIEW_MAX,
  buildConfigPresetPreview,
  findConfigPreset,
  planConfigPresetDryRun,
  truncateConfigPresetPreview,
} from './config-presets';

describe('presets de configuration en dry-run', () => {
  it('expose trois profils distincts', () => {
    expect(CONFIG_PRESETS).toHaveLength(3);
    const ids = CONFIG_PRESETS.map((preset) => preset.id);
    expect(new Set(ids).size).toBe(3);
    expect(ids).toEqual(['communaute-vivante', 'staff-support', 'asso-academique']);
  });

  it('ne modifie jamais les entrees du plan', () => {
    const activeModules = ['moderation'];
    const activeAutomations = ['starter-accueil-membre'];
    const existingChannels = ['bienvenue'];
    const before = JSON.stringify({ activeModules, activeAutomations, existingChannels });
    planConfigPresetDryRun('communaute-vivante', { activeModules, activeAutomations, existingChannels });
    expect(JSON.stringify({ activeModules, activeAutomations, existingChannels })).toBe(before);
  });

  it('saute ce qui est deja actif et le signale', () => {
    const plan = planConfigPresetDryRun('communaute-vivante', {
      activeModules: ['moderation', 'welcome'],
      activeAutomations: ['starter-accueil-membre'],
      existingChannels: ['bienvenue'],
    });
    expect(plan.dryRun).toBe(true);
    expect(plan.blocked).toBe(false);
    expect(plan.changes.some((change) => change.id === 'moderation')).toBe(false);
    expect(plan.changes.some((change) => change.id === 'welcome')).toBe(false);
    expect(plan.changes.some((change) => change.id === 'bienvenue')).toBe(false);
    expect(plan.warnings).toContain('deja_actif:module:moderation');
    expect(plan.warnings).toContain('deja_present:salon:bienvenue');
  });

  it('rend un plan complet quand rien n est installe', () => {
    const plan = planConfigPresetDryRun('staff-support');
    expect(plan.changes.filter((change) => change.kind === 'module')).toHaveLength(5);
    expect(plan.changes.filter((change) => change.kind === 'automation')).toHaveLength(2);
    expect(plan.changes.filter((change) => change.kind === 'salon')).toHaveLength(2);
    expect(plan.summary).toContain('5 module(s)');
  });

  it('refuse un preset inconnu sans casser', () => {
    expect(findConfigPreset('absent')).toBeNull();
    const plan = planConfigPresetDryRun('absent');
    expect(plan.blocked).toBe(true);
    expect(plan.changes).toHaveLength(0);
    expect(plan.warnings).toContain('preset_inconnu');
    expect(buildConfigPresetPreview('absent')).toBeNull();
  });

  it('produit une previsualisation bornee et lisible', () => {
    const preview = buildConfigPresetPreview('asso-academique');
    expect(preview).not.toBeNull();
    expect(preview?.title).toContain('dry-run');
    expect(preview?.v2Text).toContain('Association et academique');
    expect(preview?.v2Text).toContain('Dry-run');
    expect(preview?.v2Text.length).toBeLessThanOrEqual(CONFIG_PRESET_PREVIEW_MAX);
    expect(preview?.footer).toContain('Aucune ecriture');
    expect(preview?.fields.length).toBeGreaterThanOrEqual(4);
  });

  it('tronque proprement au-dela de la limite', () => {
    const long = 'a'.repeat(CONFIG_PRESET_PREVIEW_MAX + 50);
    const out = truncateConfigPresetPreview(long);
    expect(out.length).toBe(CONFIG_PRESET_PREVIEW_MAX);
    expect(out.endsWith('\u2026')).toBe(true);
    expect(truncateConfigPresetPreview('court')).toBe('court');
  });
});
