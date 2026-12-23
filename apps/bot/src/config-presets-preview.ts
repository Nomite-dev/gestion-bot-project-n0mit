import type { MessageCreateOptions } from 'discord.js';
import {
  buildConfigPresetPreview,
  planConfigPresetDryRun,
  type DryRunOptions,
  type DryRunPlan,
} from '@nomite/automations';
import type { EmbedSpec } from './commands';
import { buildSpecV2Payload } from './components-v2-response';

/** Previsualisation d'un preset de configuration : embed de repli et texte V2, sans ecriture. */
export function buildConfigPresetEmbedSpec(presetId: string, options: DryRunOptions = {}): EmbedSpec | null {
  const preview = buildConfigPresetPreview(presetId, options);
  if (!preview) return null;
  return {
    title: preview.title,
    domain: preview.domain,
    description: preview.description,
    fields: preview.fields,
    footer: preview.footer,
    v2Text: preview.v2Text,
  };
}

/** Payload Components V2 du preset ; null si le preset est inconnu ou sans texte V2. */
export function buildConfigPresetV2Payload(
  presetId: string,
  options: DryRunOptions = {},
): MessageCreateOptions | null {
  const spec = buildConfigPresetEmbedSpec(presetId, options);
  if (!spec) return null;
  return buildSpecV2Payload(spec, 'configuration');
}

/** Plan de dry-run associe, utile pour un affichage textuel sans composants. */
export function describeConfigPresetDryRun(presetId: string, options: DryRunOptions = {}): DryRunPlan {
  return planConfigPresetDryRun(presetId, options);
}
