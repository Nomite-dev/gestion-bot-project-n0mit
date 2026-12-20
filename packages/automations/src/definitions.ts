import { prisma as databasePrisma } from '@nomite/database';
import type {
  AutomationAction,
  AutomationCondition,
  AutomationConditionOperator,
  AutomationDefinition,
  AutomationTrigger,
  AutomationTriggerType,
} from './engine';

const TRIGGER_TYPES: readonly AutomationTriggerType[] = ['message_create', 'member_join', 'role_add', 'ticket_open', 'custom'];
const CONDITION_OPERATORS: readonly AutomationConditionOperator[] = ['equals', 'not_equals', 'contains', 'starts_with', 'ends_with', 'exists', 'in', 'gt', 'lt'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isTriggerType(value: unknown): value is AutomationTriggerType {
  return typeof value === 'string' && (TRIGGER_TYPES as readonly string[]).includes(value);
}

function isConditionOperator(value: unknown): value is AutomationConditionOperator {
  return typeof value === 'string' && (CONDITION_OPERATORS as readonly string[]).includes(value);
}

function parseTrigger(raw: unknown): AutomationTrigger | null {
  if (!isRecord(raw) || !isTriggerType(raw.type)) return null;
  const trigger: AutomationTrigger = { type: raw.type };
  for (const key of ['guildId', 'channelId', 'contains', 'userId'] as const) {
    const value = raw[key];
    if (value === undefined) continue;
    if (typeof value !== 'string') return null;
    trigger[key] = value;
  }
  return trigger;
}

function parseConditions(raw: unknown): AutomationCondition[] | null {
  if (!Array.isArray(raw)) return null;
  const conditions: AutomationCondition[] = [];
  for (const item of raw) {
    if (!isRecord(item) || !isNonEmptyString(item.field) || !isConditionOperator(item.operator)) return null;
    const condition: AutomationCondition = { field: item.field, operator: item.operator };
    if ('value' in item) condition.value = item.value;
    conditions.push(condition);
  }
  return conditions;
}

function parseActions(raw: unknown): AutomationAction[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const actions: AutomationAction[] = [];
  for (const item of raw) {
    if (!isRecord(item) || !isNonEmptyString(item.id) || !isNonEmptyString(item.type)) return null;
    const config = item.config === undefined ? {} : item.config;
    if (!isRecord(config)) return null;
    actions.push({ id: item.id, type: item.type, config: { ...config } });
  }
  return actions;
}

function positiveIntegerOrUndefined(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return undefined;
  return Math.floor(value);
}

function parseAutomationDefinitionRow(row: unknown): AutomationDefinition | null {
  if (!isRecord(row)) return null;
  if (row.enabled === false) return null;
  if (!isNonEmptyString(row.id) || !isNonEmptyString(row.botId) || !isNonEmptyString(row.guildId) || !isNonEmptyString(row.name)) return null;
  const trigger = parseTrigger(row.trigger);
  const conditions = parseConditions(row.conditions);
  const actions = parseActions(row.actions);
  if (!trigger || !conditions || !actions) return null;
  const definition: AutomationDefinition = {
    id: row.id,
    botId: row.botId,
    guildId: row.guildId,
    name: row.name,
    enabled: true,
    trigger,
    conditions,
    actions,
  };
  const cooldownMs = positiveIntegerOrUndefined(row.cooldownMs);
  const maxRunsPerWindow = positiveIntegerOrUndefined(row.maxRunsPerWindow);
  const windowMs = positiveIntegerOrUndefined(row.windowMs);
  if (cooldownMs !== undefined) definition.cooldownMs = cooldownMs;
  if (maxRunsPerWindow !== undefined) definition.maxRunsPerWindow = maxRunsPerWindow;
  if (windowMs !== undefined) definition.windowMs = windowMs;
  return definition;
}

export interface AutomationDefinitionPrismaLike {
  automationDefinitionRecord: {
    findMany(args: Record<string, unknown>): Promise<unknown[]>;
  };
}

export interface LoadActiveAutomationDefinitionsQuery {
  botId: string;
  guildId?: string;
  limit?: number;
}

/**
 * Charge les définitions actives d'automatisations depuis la table automation_definitions.
 * Les lignes invalides sont ignorées sans faire échouer le runtime.
 */
export async function loadActiveAutomationDefinitions(db: AutomationDefinitionPrismaLike, query: LoadActiveAutomationDefinitionsQuery): Promise<AutomationDefinition[]>;
export async function loadActiveAutomationDefinitions(query: LoadActiveAutomationDefinitionsQuery): Promise<AutomationDefinition[]>;
export async function loadActiveAutomationDefinitions(
  first: AutomationDefinitionPrismaLike | LoadActiveAutomationDefinitionsQuery,
  second?: LoadActiveAutomationDefinitionsQuery,
): Promise<AutomationDefinition[]> {
  const db = (second ? first : databasePrisma) as unknown as AutomationDefinitionPrismaLike;
  const query = (second ?? first) as LoadActiveAutomationDefinitionsQuery;
  if (!query || typeof query.botId !== 'string' || !query.botId.trim()) return [];
  const limit = typeof query.limit === 'number' && Number.isFinite(query.limit)
    ? Math.max(1, Math.min(500, Math.floor(query.limit)))
    : 100;
  const where: Record<string, unknown> = { botId: query.botId.trim(), enabled: true };
  if (typeof query.guildId === 'string' && query.guildId.trim()) where.guildId = { in: [query.guildId.trim(), '*'] };
  const rows = await db.automationDefinitionRecord.findMany({ where, orderBy: { id: 'asc' }, take: limit });
  const definitions: AutomationDefinition[] = [];
  for (const row of rows) {
    const definition = parseAutomationDefinitionRow(row);
    if (definition) definitions.push(definition);
  }
  return definitions;
}
