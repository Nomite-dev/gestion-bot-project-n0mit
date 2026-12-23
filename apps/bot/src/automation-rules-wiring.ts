import type { MessageCreateOptions } from 'discord.js';
import type { AutomationDefinition } from '@nomite/automations';
import type { EmbedSpec } from './commands';
import {
  buildRuleDryRunSpec,
  planConditionalRules,
  type ConditionalRule,
  type RuleAction,
  type RuleActionKind,
  type RuleCondition,
  type RuleDryRunResult,
  type RuleFactField,
  type RuleFacts,
  type RuleOperator,
} from './automation-rules';
import { sendSpecWithV2Fallback, type ComponentsV2DispatchResult } from './components-v2-response';

/**
 * V2-130 - cablage runtime du moteur de regles conditionnelles (V2-124).
 * Traduit les definitions d'automatisation existantes en regles conditionnelles,
 * construit les faits depuis un message Discord et livre l'apercu dry-run en
 * Components V2 avec repli embed garanti. Aucune action n'est executee ici.
 */

export interface DiscordRuleMessageLike {
  content?: string | null;
  authorName?: string | null;
  isBot?: boolean | null;
  authorCreatedAt?: number | null;
  channelName?: string | null;
  hasAttachment?: boolean | null;
  memberRoles?: readonly string[] | null;
  createdAt?: number | null;
  now?: number | null;
}

export const RULE_FACT_FIELDS: readonly RuleFactField[] = [
  'content',
  'authorName',
  'channelName',
  'messageLength',
  'authorAgeDays',
  'hasAttachment',
  'isBot',
  'hour',
  'memberRoles',
];

const OPERATOR_MAP: Record<string, RuleOperator | undefined> = {
  equals: 'equals',
  not_equals: 'not_equals',
  contains: 'contains',
  starts_with: 'starts_with',
  ends_with: 'ends_with',
  exists: 'exists',
  in: 'in',
  not_in: 'not_in',
  gte: 'gte',
  lte: 'lte',
  gt: undefined,
  lt: undefined,
};

const ACTION_KIND_MAP: Record<string, RuleActionKind | undefined> = {
  reply: 'repondre',
  send_message: 'repondre',
  delete_message: 'supprimer_message',
  warn: 'avertir',
  assign_role: 'ajouter_role',
  remove_role: 'retirer_role',
  audit_log: 'journaliser',
  alert_channel: 'notifier_staff',
  alert_dm: 'notifier_staff',
  open_ticket: 'ouvrir_ticket',
};

function toRuleValue(raw: unknown): RuleCondition['value'] | undefined {
  if (raw === null || typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean') return raw;
  if (Array.isArray(raw)) return raw.filter((entry): entry is string => typeof entry === 'string');
  return undefined;
}

/** Traduit les definitions message_create de l'automatisation existante en regles conditionnelles. */
export function conditionalRulesFromDefinitions(definitions: readonly AutomationDefinition[]): ConditionalRule[] {
  const rules: ConditionalRule[] = [];
  for (const definition of definitions) {
    if (definition.enabled === false) continue;
    if (definition.trigger.type !== 'message_create') continue;
    const conditions: RuleCondition[] = [];
    let convertible = true;
    for (const condition of definition.conditions) {
      const field = condition.field as RuleFactField;
      if (!RULE_FACT_FIELDS.includes(field)) { convertible = false; break; }
      const operator = OPERATOR_MAP[condition.operator];
      if (!operator) { convertible = false; break; }
      const mapped: RuleCondition = { field, operator };
      if (condition.value !== undefined) {
        const value = toRuleValue(condition.value);
        if (value !== undefined) mapped.value = value;
      }
      conditions.push(mapped);
    }
    if (!convertible || conditions.length === 0 || definition.actions.length === 0) continue;
    const actions: RuleAction[] = definition.actions.map((action) => {
      const kind = ACTION_KIND_MAP[action.type];
      return kind ? { kind } : { kind: 'journaliser' as RuleActionKind, label: 'action ' + String(action.type).slice(0, 60) };
    });
    const rawCooldown = typeof definition.cooldownMs === 'number' && Number.isFinite(definition.cooldownMs) ? definition.cooldownMs : 0;
    rules.push({
      id: definition.id,
      name: definition.name,
      enabled: true,
      match: 'all',
      conditions,
      actions,
      cooldownSec: Math.max(0, Math.round(rawCooldown / 1000)),
    });
  }
  return rules;
}

/** Construit les faits du moteur depuis un message Discord sans jamais conserver de contenu brut au-dela du fait. */
export function ruleFactsFromMessage(message: DiscordRuleMessageLike): RuleFacts {
  const now = typeof message.now === 'number' && Number.isFinite(message.now) ? message.now : Date.now();
  const createdAt = typeof message.createdAt === 'number' && Number.isFinite(message.createdAt) ? message.createdAt : now;
  const content = typeof message.content === 'string' ? message.content : '';
  const ageDays = typeof message.authorCreatedAt === 'number' && Number.isFinite(message.authorCreatedAt)
    ? Math.max(0, Math.floor((now - message.authorCreatedAt) / 86400000))
    : null;
  return {
    content,
    authorName: message.authorName ?? null,
    channelName: message.channelName ?? null,
    messageLength: content.length,
    authorAgeDays: ageDays,
    hasAttachment: Boolean(message.hasAttachment),
    isBot: Boolean(message.isBot),
    hour: new Date(createdAt).getUTCHours(),
    memberRoles: message.memberRoles ?? null,
  };
}

/** Embed de repli historique construit depuis l'EmbedSpec, sans dependance au rendu V2. */
export function ruleLegacyPayload(spec: EmbedSpec): MessageCreateOptions {
  const embed: Record<string, unknown> = { title: spec.title };
  if (spec.description) embed.description = spec.description;
  if (spec.fields?.length) embed.fields = spec.fields;
  if (spec.footer) embed.footer = { text: spec.footer };
  return { embeds: [embed] } as unknown as MessageCreateOptions;
}

export interface ConditionalRulePreview {
  result: RuleDryRunResult;
  spec: EmbedSpec;
  legacyPayload: MessageCreateOptions;
}

export interface ConditionalRulesRuntimeOptions {
  rules?: () => readonly ConditionalRule[];
  definitions?: readonly AutomationDefinition[] | (() => readonly AutomationDefinition[] | Promise<readonly AutomationDefinition[]>);
  now?: () => number;
  title?: string;
}

export interface ConditionalRulesRuntime {
  rules(): readonly ConditionalRule[];
  refresh(): Promise<number>;
  evaluate(facts: RuleFacts): ConditionalRulePreview;
  observeMessage(message: DiscordRuleMessageLike): ConditionalRulePreview;
  lastPreview(): ConditionalRulePreview | null;
  sendPreview(
    sender: (payload: MessageCreateOptions) => Promise<unknown>,
    preview: ConditionalRulePreview,
  ): Promise<ComponentsV2DispatchResult>;
}

async function loadDefinitions(options: ConditionalRulesRuntimeOptions): Promise<readonly ConditionalRule[]> {
  if (options.rules) return [...options.rules()];
  const source = options.definitions;
  if (!source) return [];
  const definitions = typeof source === 'function' ? await source() : source;
  return conditionalRulesFromDefinitions(definitions);
}

/** Runtime des regles conditionnelles : evaluation dry-run, dernier apercu et envoi V2 avec repli. */
export function createConditionalRulesRuntime(options: ConditionalRulesRuntimeOptions = {}): ConditionalRulesRuntime {
  let cached: readonly ConditionalRule[] = options.rules ? [...options.rules()] : [];
  let last: ConditionalRulePreview | null = null;
  const now = options.now ?? (() => Date.now());

  const evaluate = (facts: RuleFacts): ConditionalRulePreview => {
    const result = planConditionalRules(cached, facts, { now: now() });
    const spec = buildRuleDryRunSpec(result, options.title ? { title: options.title } : {});
    return { result, spec, legacyPayload: ruleLegacyPayload(spec) };
  };

  return {
    rules: () => cached,
    async refresh() {
      cached = await loadDefinitions(options);
      return cached.length;
    },
    evaluate,
    observeMessage(message) {
      last = evaluate(ruleFactsFromMessage(message));
      return last;
    },
    lastPreview: () => last,
    sendPreview(sender, preview) {
      return sendSpecWithV2Fallback(sender, preview.spec, preview.legacyPayload, { category: 'automations' });
    },
  };
}
