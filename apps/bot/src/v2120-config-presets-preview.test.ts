import { describe, expect, it } from 'vitest';
import { MessageFlags } from 'discord.js';
import { CONFIG_PRESETS } from '@nomite/automations';
import { buildConfigPresetEmbedSpec, buildConfigPresetV2Payload, describeConfigPresetDryRun } from './config-presets-preview';
import { buildSpecV2Payload } from './components-v2-response';

describe('previsualisation des presets de configuration', () => {
  it('construit un embed de repli complet', () => {
    const spec = buildConfigPresetEmbedSpec('communaute-vivante');
    expect(spec).not.toBeNull();
    expect(spec?.title).toContain('dry-run');
    expect(spec?.fields?.length).toBe(5);
    expect(spec?.footer).toContain('Aucune ecriture');
    expect((spec?.v2Text ?? '').length).toBeLessThanOrEqual(4000);
  });

  it('produit un payload Components V2 strict, sans contenu ni embed', () => {
    const payload = buildConfigPresetV2Payload('staff-support');
    expect(payload).not.toBeNull();
    expect(payload?.flags).toBe(MessageFlags.IsComponentsV2);
    expect(payload?.content).toBeUndefined();
    expect(payload?.embeds).toBeUndefined();
    expect(Array.isArray(payload?.components)).toBe(true);
    expect((payload?.components ?? []).length).toBeGreaterThan(0);
  });

  it('couvre les trois profils sans erreur', () => {
    for (const preset of CONFIG_PRESETS) {
      const payload = buildConfigPresetV2Payload(preset.id);
      if (!payload) throw new Error('payload absent pour ' + preset.id);
      expect(payload).not.toBeNull();
      expect(payload?.flags).toBe(MessageFlags.IsComponentsV2);
    }
  });

  it('retombe sur l embed quand la vue n a pas de texte V2', () => {
    const spec = buildConfigPresetEmbedSpec('asso-academique');
    expect(spec).not.toBeNull();
    const sansV2 = { ...(spec as NonNullable<typeof spec>), v2Text: undefined };
    expect(buildSpecV2Payload(sansV2, 'configuration')).toBeNull();
  });

  it('ne produit rien pour un preset inconnu', () => {
    expect(buildConfigPresetEmbedSpec('inexistant')).toBeNull();
    expect(buildConfigPresetV2Payload('inexistant')).toBeNull();
    expect(describeConfigPresetDryRun('inexistant').blocked).toBe(true);
  });

  it('expose le plan de dry-run sans effet de bord', () => {
    const plan = describeConfigPresetDryRun('communaute-vivante', { activeModules: ['logs'] });
    expect(plan.dryRun).toBe(true);
    expect(plan.warnings).toContain('deja_actif:module:logs');
    expect(plan.changes.some((change) => change.id === 'logs')).toBe(false);
  });
});
