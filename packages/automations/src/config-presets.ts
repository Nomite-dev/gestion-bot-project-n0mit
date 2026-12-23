/**
 * Presets de configuration prets a l'emploi, en dry-run (0.6.0-B).
 * Aucune ecriture : le plan decrit ce qui serait fait, sans jamais l'appliquer.
 */

export type ConfigPresetAudience = 'communaute' | 'staff' | 'asso';

export interface ConfigPresetProfile {
  id: string;
  name: string;
  description: string;
  audience: ConfigPresetAudience;
  modules: readonly string[];
  automations: readonly string[];
  channels: readonly { name: string; purpose: string }[];
  guardrails: readonly string[];
}

export interface DryRunChange {
  kind: 'module' | 'automation' | 'salon';
  id: string;
  action: 'activer' | 'creer';
  note: string;
}

export interface DryRunOptions {
  activeModules?: readonly string[];
  activeAutomations?: readonly string[];
  existingChannels?: readonly string[];
}

export interface DryRunPlan {
  presetId: string;
  name: string;
  changes: DryRunChange[];
  warnings: string[];
  blocked: boolean;
  dryRun: true;
  summary: string;
}

/** Trois profils disjoints, sans identifiant Discord obligatoire. */
export const CONFIG_PRESETS: readonly ConfigPresetProfile[] = [
  {
    id: 'communaute-vivante',
    name: 'Communaute vivante',
    description: 'Accueil, animation et moderation legere pour un serveur public.',
    audience: 'communaute',
    modules: ['moderation', 'welcome', 'logs', 'automod', 'giveaways', 'suggestions'],
    automations: ['starter-accueil-membre', 'starter-role-attribue'],
    channels: [
      { name: 'bienvenue', purpose: 'accueil des nouveaux membres' },
      { name: 'annonces', purpose: 'annonces de la communaute' },
    ],
    guardrails: ['Aucune sanction automatique', 'Journalisation locale seulement'],
  },
  {
    id: 'staff-support',
    name: 'Staff et support',
    description: 'File de tickets, triage et tracabilite pour une equipe de support.',
    audience: 'staff',
    modules: ['tickets', 'moderation', 'logs', 'automod', 'antiraid'],
    automations: ['starter-ticket-ouvert', 'starter-aide-message'],
    channels: [
      { name: 'tickets', purpose: 'ouverture des demandes' },
      { name: 'staff', purpose: 'coordination interne' },
    ],
    guardrails: ['Pas de suppression de salon', 'Tickets bornes a 4000 caracteres'],
  },
  {
    id: 'asso-academique',
    name: 'Association et academique',
    description: 'Rentree, roles d annee et entraide pour une association ou une ecole.',
    audience: 'asso',
    modules: ['welcome', 'roles', 'logs', 'suggestions', 'polls'],
    automations: ['starter-accueil-membre', 'starter-aide-message'],
    channels: [
      { name: 'annonces', purpose: 'informations de l annee' },
      { name: 'entraide', purpose: 'questions et revisions' },
    ],
    guardrails: ['Aucun role supplementaire sans validation', 'Donnees personnelles hors journaux'],
  },
];

export function findConfigPreset(presetId: string): ConfigPresetProfile | null {
  return CONFIG_PRESETS.find((preset) => preset.id === presetId) ?? null;
}

/**
 * Calcule le plan d'application d'un preset sans rien ecrire.
 * Les elements deja actifs sont signales, jamais dupliques.
 */
export function planConfigPresetDryRun(presetId: string, options: DryRunOptions = {}): DryRunPlan {
  const preset = findConfigPreset(presetId);
  if (!preset) {
    return {
      presetId,
      name: 'inconnu',
      changes: [],
      warnings: ['preset_inconnu'],
      blocked: true,
      dryRun: true,
      summary: 'Preset inconnu : rien a previsualiser.',
    };
  }
  const activeModules = new Set(options.activeModules ?? []);
  const activeAutomations = new Set(options.activeAutomations ?? []);
  const existingChannels = new Set(options.existingChannels ?? []);
  const changes: DryRunChange[] = [];
  const warnings: string[] = [];

  for (const moduleId of preset.modules) {
    if (activeModules.has(moduleId)) {
      warnings.push('deja_actif:module:' + moduleId);
      continue;
    }
    changes.push({ kind: 'module', id: moduleId, action: 'activer', note: 'Module active par le preset' });
  }
  for (const automationId of preset.automations) {
    if (activeAutomations.has(automationId)) {
      warnings.push('deja_actif:automation:' + automationId);
      continue;
    }
    changes.push({ kind: 'automation', id: automationId, action: 'activer', note: 'Automatisation activee par le preset' });
  }
  for (const channel of preset.channels) {
    if (existingChannels.has(channel.name)) {
      warnings.push('deja_present:salon:' + channel.name);
      continue;
    }
    changes.push({ kind: 'salon', id: channel.name, action: 'creer', note: channel.purpose });
  }

  const modules = changes.filter((change) => change.kind === 'module').length;
  const automations = changes.filter((change) => change.kind === 'automation').length;
  const salons = changes.filter((change) => change.kind === 'salon').length;

  return {
    presetId: preset.id,
    name: preset.name,
    changes,
    warnings,
    blocked: false,
    dryRun: true,
    summary:
      changes.length === 0
        ? 'Rien a appliquer : le profil est deja en place.'
        : String(modules) + ' module(s), ' + String(automations) + ' automatisation(s), ' + String(salons) + ' salon(s) a creer.',
  };
}

export const CONFIG_PRESET_PREVIEW_MAX = 4000;

/** Tronque un texte de previsualisation a la limite Discord des messages V2. */
export function truncateConfigPresetPreview(text: string, max = CONFIG_PRESET_PREVIEW_MAX): string {
  if (text.length <= max) return text;
  return text.slice(0, Math.max(0, max - 1)) + '\u2026';
}

export interface ConfigPresetPreviewSpec {
  title: string;
  domain: string;
  description: string;
  fields: { name: string; value: string }[];
  footer: string;
  v2Text: string;
}

/** Construit la previsualisation affichable : embed de repli et texte Components V2. */
export function buildConfigPresetPreview(presetId: string, options: DryRunOptions = {}): ConfigPresetPreviewSpec | null {
  const preset = findConfigPreset(presetId);
  if (!preset) return null;
  const plan = planConfigPresetDryRun(presetId, options);
  const modules = preset.modules.join(', ');
  const automations = preset.automations.join(', ');
  const channels = preset.channels.map((channel) => '#' + channel.name + ' (' + channel.purpose + ')').join(', ');
  const guardrails = preset.guardrails.join(' ; ');
  const changes = plan.changes.map((change) => change.kind + ' ' + change.id + ' -> ' + change.action).join('\n');

  const v2Text = truncateConfigPresetPreview(
    '**' + preset.name + '**\n' +
      preset.description + '\n\n' +
      '**Modules** : ' + modules + '\n' +
      '**Automatisations** : ' + automations + '\n' +
      '**Salons suggeres** : ' + channels + '\n' +
      '**Garde-fous** : ' + guardrails + '\n\n' +
      '**Dry-run** : ' + plan.summary + (changes ? '\n' + changes : ''),
  );

  return {
    title: 'Preset ' + preset.name + ' (dry-run)',
    domain: 'configuration',
    description: preset.description,
    fields: [
      { name: 'Modules', value: modules },
      { name: 'Automatisations', value: automations },
      { name: 'Salons suggeres', value: channels },
      { name: 'Garde-fous', value: guardrails },
      { name: 'Dry-run', value: plan.summary },
    ],
    footer: 'Aucune ecriture : previsualisation seule',
    v2Text,
  };
}
