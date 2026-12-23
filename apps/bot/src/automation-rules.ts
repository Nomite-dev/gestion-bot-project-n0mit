import type { EmbedSpec } from './commands';

/**
 * V2-124 - regles d'automatisation conditionnelles (0.7.0-A).
 * Moteur pur, sans Discord ni base : evaluation des conditions, dry-run et apercu.
 * Aucune action n'est executee ici : le plan decrit seulement ce qui serait fait.
 */

export type RuleFactField =
  | 'content'
  | 'authorName'
  | 'channelName'
  | 'messageLength'
  | 'authorAgeDays'
  | 'hasAttachment'
  | 'isBot'
  | 'hour'
  | 'memberRoles';

export type RuleOperator =
  | 'equals'
  | 'not_equals'
  | 'contains'
  | 'not_contains'
  | 'starts_with'
  | 'ends_with'
  | 'in'
  | 'not_in'
  | 'gte'
  | 'lte'
  | 'exists';

export type RuleValue = string | number | boolean | null | string[];

export interface RuleFacts {
  content?: string | null;
  authorName?: string | null;
  channelName?: string | null;
  messageLength?: number | null;
  authorAgeDays?: number | null;
  hasAttachment?: boolean | null;
  isBot?: boolean | null;
  hour?: number | null;
  memberRoles?: readonly string[] | null;
}

export interface RuleCondition {
  field: RuleFactField;
  operator: RuleOperator;
  value?: RuleValue;
  caseSensitive?: boolean;
  negate?: boolean;
}

export type RuleActionKind =
  | 'repondre'
  | 'supprimer_message'
  | 'avertir'
  | 'ajouter_role'
  | 'retirer_role'
  | 'journaliser'
  | 'notifier_staff'
  | 'ouvrir_ticket';

export interface RuleAction {
  kind: RuleActionKind;
  label?: string;
}

export interface ConditionalRule {
  id: string;
  name: string;
  enabled?: boolean;
  match?: 'all' | 'any';
  conditions: readonly RuleCondition[];
  actions: readonly RuleAction[];
  cooldownSec?: number;
  priority?: number;
}

export interface ConditionTrace {
  field: RuleFactField;
  operator: RuleOperator;
  ok: boolean;
  detail: string;
}

export interface RuleEvaluation {
  ruleId: string;
  name: string;
  matched: boolean;
  trace: ConditionTrace[];
}

export type RuleSkipReason = 'desactivee' | 'aucune_condition' | 'conditions_non_remplies' | 'cooldown_actif';

export interface RuleSkip {
  ruleId: string;
  name: string;
  reason: RuleSkipReason;
  retryAt?: number;
}

export interface PlannedRule {
  ruleId: string;
  name: string;
  actions: RuleAction[];
}

export interface RuleDryRunResult {
  now: number;
  dryRun: true;
  matched: PlannedRule[];
  skipped: RuleSkip[];
  evaluations: RuleEvaluation[];
}

export interface RuleDryRunState {
  now: number;
  lastRunAt?: Record<string, number>;
}

/** Libelle lisible d'une action, sans jamais exposer de configuration sensible. */
export function ruleActionLabel(action: RuleAction): string {
  if (typeof action.label === 'string' && action.label.trim().length > 0) return action.label.trim().slice(0, 120);
  switch (action.kind) {
    case 'repondre':
      return 'repondre au message';
    case 'supprimer_message':
      return 'supprimer le message';
    case 'avertir':
      return 'avertir l auteur';
    case 'ajouter_role':
      return 'ajouter un role';
    case 'retirer_role':
      return 'retirer un role';
    case 'journaliser':
      return 'journaliser l evenement';
    case 'notifier_staff':
      return 'notifier le staff';
    case 'ouvrir_ticket':
      return 'ouvrir un ticket';
    default:
      return String((action as { kind?: unknown }).kind ?? 'action');
  }
}

export const RULE_SKIP_LABELS: Record<RuleSkipReason, string> = {
  desactivee: 'regle desactivee',
  aucune_condition: 'aucune condition definie',
  conditions_non_remplies: 'conditions non remplies',
  cooldown_actif: 'cooldown actif',
};

function readFact(facts: RuleFacts, field: RuleFactField): string | number | boolean | string[] | null {
  switch (field) {
    case 'content':
      return typeof facts.content === 'string' ? facts.content : null;
    case 'authorName':
      return typeof facts.authorName === 'string' ? facts.authorName : null;
    case 'channelName':
      return typeof facts.channelName === 'string' ? facts.channelName : null;
    case 'messageLength':
      return typeof facts.messageLength === 'number' ? facts.messageLength : null;
    case 'authorAgeDays':
      return typeof facts.authorAgeDays === 'number' ? facts.authorAgeDays : null;
    case 'hasAttachment':
      return typeof facts.hasAttachment === 'boolean' ? facts.hasAttachment : null;
    case 'isBot':
      return typeof facts.isBot === 'boolean' ? facts.isBot : null;
    case 'hour':
      return typeof facts.hour === 'number' ? facts.hour : null;
    case 'memberRoles':
      return Array.isArray(facts.memberRoles) ? [...facts.memberRoles] : null;
    default:
      return null;
  }
}

function factToText(value: string | number | boolean | string[] | null): string {
  if (value === null) return '';
  if (Array.isArray(value)) return value.join(', ');
  return String(value);
}

function expectedToText(value: RuleValue | undefined): string {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.join(', ');
  return String(value);
}

function sameText(a: string, b: string, caseSensitive: boolean): boolean {
  return caseSensitive ? a === b : a.toLowerCase() === b.toLowerCase();
}

function textIncludes(haystack: string, needle: string, caseSensitive: boolean): boolean {
  if (needle.length === 0) return false;
  return caseSensitive ? haystack.includes(needle) : haystack.toLowerCase().includes(needle.toLowerCase());
}

/** Evalue une condition isolee et renvoie sa trace, y compris le detail masque. */
export function evaluateCondition(condition: RuleCondition, facts: RuleFacts): ConditionTrace {
  const fact = readFact(facts, condition.field);
  const caseSensitive = condition.caseSensitive === true;
  const expected = condition.value;
  const expectedText = expectedToText(expected);
  const factText = factToText(fact);
  let ok = false;

  switch (condition.operator) {
    case 'exists':
      ok = fact !== null && factText.length > 0;
      break;
    case 'equals':
      ok = fact !== null && sameText(factText, expectedText, caseSensitive);
      break;
    case 'not_equals':
      ok = fact !== null && !sameText(factText, expectedText, caseSensitive);
      break;
    case 'contains':
      ok = Array.isArray(fact)
        ? fact.some((item) => sameText(item, expectedText, caseSensitive))
        : fact !== null && textIncludes(factText, expectedText, caseSensitive);
      break;
    case 'not_contains':
      ok = Array.isArray(fact)
        ? !fact.some((item) => sameText(item, expectedText, caseSensitive))
        : fact !== null && !textIncludes(factText, expectedText, caseSensitive);
      break;
    case 'starts_with':
      ok = fact !== null && textIncludes(factText.slice(0, expectedText.length), expectedText, caseSensitive);
      break;
    case 'ends_with':
      ok = expectedText.length > 0 && fact !== null && textIncludes(factText.slice(Math.max(0, factText.length - expectedText.length)), expectedText, caseSensitive);
      break;
    case 'in':
    case 'not_in': {
      const wanted = Array.isArray(expected) ? expected : null;
      const found = wanted
        ? Array.isArray(fact)
          ? fact.some((entry) => wanted.some((candidate) => sameText(entry, String(candidate), caseSensitive)))
          : wanted.some((candidate) => sameText(factText, String(candidate), caseSensitive))
        : false;
      ok = condition.operator === 'in' ? found : wanted !== null ? !found : false;
      break;
    }
    case 'gte': {
      const left = Number(factText);
      const right = Number(expectedText);
      ok = fact !== null && expectedText.length > 0 && Number.isFinite(left) && Number.isFinite(right) && left >= right;
      break;
    }
    case 'lte': {
      const left = Number(factText);
      const right = Number(expectedText);
      ok = fact !== null && expectedText.length > 0 && Number.isFinite(left) && Number.isFinite(right) && left <= right;
      break;
    }
    default:
      ok = false;
  }

  const finalOk = condition.negate === true ? !ok : ok;
  const operator: RuleOperator = condition.operator;
  return {
    field: condition.field,
    operator,
    ok: finalOk,
    detail: condition.field + ' ' + operator + ' : ' + (finalOk ? 'ok' : 'non') + ' [' + maskRulePreview(factText, 80) + ']',
  };
}

/** Evalue toutes les conditions d'une regle (mode all par defaut, any au choix). */
export function evaluateRule(rule: ConditionalRule, facts: RuleFacts): RuleEvaluation {
  const trace = rule.conditions.map((condition) => evaluateCondition(condition, facts));
  const matched = trace.length > 0 && (rule.match === 'any' ? trace.some((item) => item.ok) : trace.every((item) => item.ok));
  return { ruleId: rule.id, name: rule.name, matched, trace };
}

/**
 * Dry-run : ordonne par priorite decroissante, eclate chaque regle en trace,
 * applique le cooldown et rend le plan des actions qui seraient lancees.
 */
export function planConditionalRules(
  rules: readonly ConditionalRule[],
  facts: RuleFacts,
  state: RuleDryRunState,
): RuleDryRunResult {
  const ordered = rules
    .map((rule, index) => ({ rule, index }))
    .sort((a, b) => (b.rule.priority ?? 0) - (a.rule.priority ?? 0) || a.index - b.index)
    .map((entry) => entry.rule);
  const matched: PlannedRule[] = [];
  const skipped: RuleSkip[] = [];
  const evaluations: RuleEvaluation[] = [];

  for (const rule of ordered) {
    if (rule.enabled === false) {
      skipped.push({ ruleId: rule.id, name: rule.name, reason: 'desactivee' });
      continue;
    }
    const evaluation = evaluateRule(rule, facts);
    evaluations.push(evaluation);
    if (rule.conditions.length === 0) {
      skipped.push({ ruleId: rule.id, name: rule.name, reason: 'aucune_condition' });
      continue;
    }
    if (!evaluation.matched) {
      skipped.push({ ruleId: rule.id, name: rule.name, reason: 'conditions_non_remplies' });
      continue;
    }
    const cooldownMs = Math.max(0, rule.cooldownSec ?? 0) * 1000;
    const last = state.lastRunAt ? state.lastRunAt[rule.id] : undefined;
    if (cooldownMs > 0 && typeof last === 'number' && state.now - last < cooldownMs) {
      skipped.push({ ruleId: rule.id, name: rule.name, reason: 'cooldown_actif', retryAt: last + cooldownMs });
      continue;
    }
    matched.push({ ruleId: rule.id, name: rule.name, actions: [...rule.actions] });
  }

  return { now: state.now, dryRun: true, matched, skipped, evaluations };
}

const ZERO_WIDTH_SPACE = String.fromCharCode(0x200b);

/** Neutralise @everyone et @here sans casser le texte (espace insecable de largeur nulle). */
export function defuseRuleMentions(value: string): string {
  return String(value ?? '').replace(/@(everyone|here)(?![\w])/gi, (_match: string, word: string) => '@' + ZERO_WIDTH_SPACE + word);
}

/** Masque secrets, jetons, liens de base et mentions de masse avant tout apercu. */
export function maskRulePreview(input: unknown, max: number = 300): string {
  let text = String(input ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  text = text
    .replace(/Bearer\s+[A-Za-z0-9._-]{10,}/g, 'Bearer [masque]')
    .replace(/postgres(?:ql)?:\/\/[^\s]+/g, 'postgres://[masque]')
    .replace(/NT-[0-9A-F]{4}(?:-[0-9A-F]{4}){3}/gi, 'NT-[masque]')
    .replace(/(?:sk_live_|sk_test_|gsk_|ghp_|gho_|xoxb-|xoxp-)[A-Za-z0-9_-]{6,}/g, '[masque]')
    .replace(/\b[A-Za-z0-9_-]{24,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{20,}\b/g, '[jeton masque]');
  text = defuseRuleMentions(text);
  const limit = Math.max(1, Math.min(4000, Math.trunc(Number.isFinite(max) ? max : 300)));
  return text.length <= limit ? text : text.slice(0, limit - 1) + '\u2026';
}

export const RULE_PREVIEW_MAX = 4000;

function truncatePreview(text: string, max: number = RULE_PREVIEW_MAX): string {
  const limit = Math.max(1, max);
  return text.length <= limit ? text : text.slice(0, limit - 1) + '\u2026';
}

/**
 * Apercu d'un dry-run : un embed de repli et un texte Components V2 borne a 4 000 caracteres.
 * Le texte V2 reste la source de verite de l'envoi ; l'embed sert au repli historique.
 */
export function buildRuleDryRunSpec(result: RuleDryRunResult, options: { title?: string } = {}): EmbedSpec {
  const title = typeof options.title === 'string' && options.title.trim().length > 0
    ? options.title.trim().slice(0, 200)
    : 'Regles conditionnelles : apercu dry-run';
  const summary = 'Dry-run sans action reelle : ' + String(result.matched.length) + ' regle(s) declenchee(s), ' + String(result.skipped.length) + ' ecartee(s).';
  const lines: string[] = ['### ' + title, summary];
  if (result.matched.length === 0) {
    lines.push('Aucune regle ne s applique aux faits fournis.');
  }
  for (const rule of result.matched) {
    const labels = rule.actions.map((action) => maskRulePreview(ruleActionLabel(action), 120)).join(', ');
    lines.push('- **' + maskRulePreview(rule.name, 80) + '** -> ' + (labels || 'aucune action'));
  }
  for (const skip of result.skipped) {
    const retry = typeof skip.retryAt === 'number' ? ' (a partir de ' + new Date(skip.retryAt).toISOString() + ')' : '';
    lines.push('· ' + maskRulePreview(skip.name, 80) + ' : ' + RULE_SKIP_LABELS[skip.reason] + retry);
  }
  const fields = result.matched.slice(0, 5).map((rule) => ({
    name: maskRulePreview(rule.name, 200),
    value: maskRulePreview(rule.actions.map((action) => ruleActionLabel(action)).join(', ') || 'aucune action', 300),
  }));
  return {
    title,
    domain: 'automations',
    description: summary,
    fields,
    footer: 'Dry-run : aucune action executee',
    v2Text: truncatePreview(lines.join('\n')),
  };
}
