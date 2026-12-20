import { prisma as databasePrisma } from '@nomite/database';
import type { AutomationAction, AutomationCondition, AutomationDefinition, AutomationTrigger } from './engine';

/** Catalogue de presets d'automatisations prêtes à l'emploi, sans identifiants Discord obligatoires. */
export interface AutomationPresetDefinition {
  id: string;
  name: string;
  description: string;
  category: 'accueil' | 'support' | 'suivi';
  trigger: AutomationTrigger;
  conditions: readonly AutomationCondition[];
  actions: readonly AutomationAction[];
  cooldownMs: number;
  maxRunsPerWindow: number;
  windowMs: number;
}

/** Pack de démarrage : sélection cohérente de presets et modules conseillés (sans activation forcée). */
export interface StartupPresetPack {
  id: string;
  name: string;
  description: string;
  automationPresetIds: readonly string[];
  recommendedModules: readonly string[];
}

export const AUTOMATION_PRESETS: readonly AutomationPresetDefinition[] = [
  {
    id: 'starter-accueil-membre',
    name: 'Accueil des nouveaux membres',
    description: 'Trace les arrivées et produit une entrée audit exploitable par le panel.',
    category: 'accueil',
    trigger: { type: 'member_join' },
    conditions: [],
    actions: [
      { id: 'log-arrivee', type: 'log', config: { level: 'info', message: 'Nouveau membre {{actor.id}}' } },
      { id: 'audit-arrivee', type: 'audit_log', config: { action: 'automation.preset.member_join', note: 'Nouveau membre {{actor.id}} sur {{guild.id}}' } },
    ],
    cooldownMs: 0,
    maxRunsPerWindow: 120,
    windowMs: 60000,
  },
  {
    id: 'starter-role-attribue',
    name: 'Suivi des rôles attribués',
    description: 'Journalise les ajouts de rôle pour repérer les changements anormaux.',
    category: 'suivi',
    trigger: { type: 'role_add' },
    conditions: [],
    actions: [
      { id: 'log-role', type: 'log', config: { level: 'info', message: 'Role {{payload.roleId}} attribue a {{actor.id}}' } },
      { id: 'audit-role', type: 'audit_log', config: { action: 'automation.preset.role_add', note: 'Role {{payload.roleId}} attribue a {{actor.id}}' } },
    ],
    cooldownMs: 0,
    maxRunsPerWindow: 120,
    windowMs: 60000,
  },
  {
    id: 'starter-ticket-ouvert',
    name: 'Suivi des tickets ouverts',
    description: 'Garde une trace des ouvertures de tickets et des demandes en attente.',
    category: 'support',
    trigger: { type: 'ticket_open' },
    conditions: [],
    actions: [
      { id: 'log-ticket', type: 'log', config: { level: 'info', message: 'Ticket {{payload.ticketId}} ouvert par {{actor.id}}' } },
      { id: 'audit-ticket', type: 'audit_log', config: { action: 'automation.preset.ticket_open', note: 'Ticket {{payload.ticketId}} dans {{channel.id}}' } },
    ],
    cooldownMs: 0,
    maxRunsPerWindow: 120,
    windowMs: 60000,
  },
  {
    id: 'starter-aide-message',
    name: 'Demandes d aide enregistrées',
    description: 'Repère les messages commençant par !aide et les inscrit dans l audit.',
    category: 'support',
    trigger: { type: 'message_create', contains: '!aide' },
    conditions: [{ field: 'content', operator: 'starts_with', value: '!aide' }],
    actions: [
      { id: 'log-aide', type: 'log', config: { level: 'info', message: 'Demande d aide de {{actor.id}}' } },
      { id: 'audit-aide', type: 'audit_log', config: { action: 'automation.preset.help_request', note: 'Demande d aide de {{actor.id}} : {{payload.content}}' } },
    ],
    cooldownMs: 1000,
    maxRunsPerWindow: 30,
    windowMs: 60000,
  },
];

export const STARTUP_PRESETS: readonly StartupPresetPack[] = [
  {
    id: 'communaute',
    name: 'Communaute',
    description: 'Un socle léger pour accueillir et suivre les rôles.',
    automationPresetIds: ['starter-accueil-membre', 'starter-role-attribue'],
    recommendedModules: ['accueil', 'journal'],
  },
  {
    id: 'support',
    name: 'Support',
    description: 'Un socle pour les tickets et les demandes d aide.',
    automationPresetIds: ['starter-ticket-ouvert', 'starter-aide-message'],
    recommendedModules: ['tickets', 'journal'],
  },
  {
    id: 'rp-scolaire',
    name: 'RP scolaire',
    description: 'Un socle d automatisations compatible avec school-rp, sans modifier les quotas ni les licences.',
    automationPresetIds: ['starter-accueil-membre', 'starter-role-attribue', 'starter-ticket-ouvert'],
    recommendedModules: ['accueil', 'journal', 'tickets', 'niveau'],
  },
];

export function getAutomationPreset(id: string): AutomationPresetDefinition | undefined {
  return AUTOMATION_PRESETS.find((preset) => preset.id === id);
}

export function getStartupPresetPack(id: string): StartupPresetPack | undefined {
  return STARTUP_PRESETS.find((pack) => pack.id === id);
}

/** Identifiant stable et lisible : un seed répété retombe toujours sur la même ligne. */
export function automationPresetRecordId(botId: string, guildId: string, presetId: string): string {
  return botId.trim() + ':' + (guildId.trim() || '*') + ':preset:' + presetId;
}

function cloneCondition(condition: AutomationCondition): AutomationCondition {
  const copy: AutomationCondition = { field: condition.field, operator: condition.operator };
  if ('value' in condition) copy.value = condition.value;
  return copy;
}

function cloneAction(action: AutomationAction): AutomationAction {
  return { id: action.id, type: action.type, config: { ...action.config } };
}

export function presetToAutomationDefinition(
  preset: AutomationPresetDefinition,
  botId: string,
  guildId: string = '*',
): AutomationDefinition {
  const cleanBotId = botId.trim();
  const cleanGuildId = guildId.trim() || '*';
  return {
    id: automationPresetRecordId(cleanBotId, cleanGuildId, preset.id),
    botId: cleanBotId,
    guildId: cleanGuildId,
    name: preset.name,
    enabled: true,
    trigger: { ...preset.trigger },
    conditions: preset.conditions.map(cloneCondition),
    actions: preset.actions.map(cloneAction),
    cooldownMs: preset.cooldownMs,
    maxRunsPerWindow: preset.maxRunsPerWindow,
    windowMs: preset.windowMs,
  };
}

export interface AutomationPresetRecordData {
  id: string;
  botId: string;
  guildId: string;
  name: string;
  enabled: boolean;
  trigger: AutomationTrigger;
  conditions: AutomationCondition[];
  actions: AutomationAction[];
  cooldownMs: number;
  maxRunsPerWindow: number;
  windowMs: number;
  createdBy: string;
}

export function presetToRecord(preset: AutomationPresetDefinition, botId: string, guildId: string = '*'): AutomationPresetRecordData {
  const definition = presetToAutomationDefinition(preset, botId, guildId);
  return {
    id: definition.id,
    botId: definition.botId,
    guildId: definition.guildId,
    name: definition.name,
    enabled: true,
    trigger: { ...definition.trigger },
    conditions: [...definition.conditions],
    actions: [...definition.actions],
    cooldownMs: definition.cooldownMs ?? preset.cooldownMs,
    maxRunsPerWindow: definition.maxRunsPerWindow ?? preset.maxRunsPerWindow,
    windowMs: definition.windowMs ?? preset.windowMs,
    createdBy: 'preset:' + preset.id,
  };
}

export interface AutomationPresetStore {
  automationDefinitionRecord: {
    findMany(args: { where: { id: { in: string[] } }; select: { id: true } }): Promise<Array<{ id?: unknown }>>;
    create(args: { data: AutomationPresetRecordData }): Promise<unknown>;
  };
}

export interface SeedAutomationPresetsOptions {
  botId: string;
  guildId?: string;
  packId?: string;
  presetIds?: readonly string[];
}

export interface SeedAutomationPresetsResult {
  botId: string;
  guildId: string;
  packId: string | null;
  requested: number;
  created: number;
  existing: number;
  failed: number;
  unavailable: boolean;
  createdIds: string[];
  existingIds: string[];
  skippedUnknown: string[];
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2002';
}

/**
 * Seed optionnel et idempotent des presets dans automation_definitions.
 * - n'écrase jamais une ligne existante (même si elle a été personnalisée) ;
 * - ne lève jamais d'exception vers le démarrage : une base vide ou indisponible retourne un rapport ;
 * - un second appel sur la même base ne crée aucune ligne supplémentaire.
 */
export async function seedAutomationPresets(options: SeedAutomationPresetsOptions): Promise<SeedAutomationPresetsResult>;
export async function seedAutomationPresets(db: AutomationPresetStore, options: SeedAutomationPresetsOptions): Promise<SeedAutomationPresetsResult>;
export async function seedAutomationPresets(
  first: AutomationPresetStore | SeedAutomationPresetsOptions,
  second?: SeedAutomationPresetsOptions,
): Promise<SeedAutomationPresetsResult> {
  const db = (second ? first : databasePrisma) as unknown as AutomationPresetStore;
  const options = (second ?? first) as SeedAutomationPresetsOptions;
  const botId = String(options.botId ?? '').trim();
  const guildId = String(options.guildId ?? '*').trim() || '*';
  const packId = options.packId ? String(options.packId).trim() : null;
  const skippedUnknown: string[] = [];

  let candidateIds: readonly string[] = AUTOMATION_PRESETS.map((preset) => preset.id);
  if (packId) {
    const pack = getStartupPresetPack(packId);
    if (!pack) {
      return { botId, guildId, packId, requested: 0, created: 0, existing: 0, failed: 0, unavailable: false, createdIds: [], existingIds: [], skippedUnknown: ['pack:' + packId] };
    }
    candidateIds = pack.automationPresetIds;
  }
  if (options.presetIds) candidateIds = options.presetIds;

  const selected: AutomationPresetDefinition[] = [];
  const seen = new Set<string>();
  for (const rawId of candidateIds) {
    const id = String(rawId ?? '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const preset = getAutomationPreset(id);
    if (preset) selected.push(preset);
    else skippedUnknown.push(id);
  }

  const baseResult: SeedAutomationPresetsResult = {
    botId, guildId, packId, requested: selected.length, created: 0, existing: 0, failed: 0,
    unavailable: false, createdIds: [], existingIds: [], skippedUnknown,
  };
  if (!botId || selected.length === 0) return baseResult;

  const records = selected.map((preset) => presetToRecord(preset, botId, guildId));
  try {
    const existingRows = await db.automationDefinitionRecord.findMany({
      where: { id: { in: records.map((record) => record.id) } },
      select: { id: true },
    });
    const existingSet = new Set(existingRows.map((row) => (typeof row?.id === 'string' ? row.id : '')).filter(Boolean));
    for (const record of records) {
      if (existingSet.has(record.id)) {
        baseResult.existing += 1;
        baseResult.existingIds.push(record.id);
        continue;
      }
      try {
        await db.automationDefinitionRecord.create({ data: record });
        baseResult.created += 1;
        baseResult.createdIds.push(record.id);
      } catch (err) {
        if (isUniqueViolation(err)) {
          baseResult.existing += 1;
          baseResult.existingIds.push(record.id);
        } else {
          baseResult.failed += 1;
        }
      }
    }
    return baseResult;
  } catch {
    return { ...baseResult, failed: selected.length, unavailable: true };
  }
}
