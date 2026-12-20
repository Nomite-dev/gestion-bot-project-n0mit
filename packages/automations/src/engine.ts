export type AutomationTriggerType = 'message_create' | 'member_join' | 'role_add' | 'ticket_open' | 'custom';
export type AutomationConditionOperator = 'equals' | 'not_equals' | 'contains' | 'starts_with' | 'ends_with' | 'exists' | 'in' | 'gt' | 'lt';

export interface AutomationTrigger {
  type: AutomationTriggerType;
  guildId?: string;
  channelId?: string;
  contains?: string;
  userId?: string;
}

export interface AutomationCondition {
  field: string;
  operator: AutomationConditionOperator;
  value?: unknown;
}

export interface AutomationAction {
  id: string;
  type: string;
  config: Record<string, unknown>;
}

export interface AutomationDefinition {
  id: string;
  botId: string;
  guildId: string;
  name: string;
  enabled?: boolean;
  trigger: AutomationTrigger;
  conditions: readonly AutomationCondition[];
  actions: readonly AutomationAction[];
  cooldownMs?: number;
  maxRunsPerWindow?: number;
  windowMs?: number;
}

export interface AutomationEvent {
  id: string;
  type: AutomationTriggerType;
  botId: string;
  guildId: string;
  occurredAt: Date;
  actorId?: string;
  channelId?: string;
  payload: Record<string, unknown>;
  depth?: number;
  causedByAutomationId?: string;
}

export interface AutomationEventDraft {
  id?: string;
  type: AutomationTriggerType;
  payload?: Record<string, unknown>;
  actorId?: string;
  channelId?: string;
  occurredAt?: Date;
}

export interface AutomationActionOutcome {
  actionId: string;
  type: string;
  status: 'ok' | 'failed' | 'skipped';
  detail?: string;
  error?: string;
}

export interface AutomationRunRequest {
  automation: AutomationDefinition;
  event: AutomationEvent;
}

export interface AutomationRunResponse {
  outcomes: AutomationActionOutcome[];
  followUps?: AutomationEventDraft[];
}

export type AutomationRunner = (request: AutomationRunRequest) => Promise<AutomationRunResponse> | AutomationRunResponse;

export interface AutomationRunOutcome {
  automationId: string;
  eventId: string;
  status: 'executed' | 'skipped' | 'failed';
  reason?: string;
  outcomes?: AutomationActionOutcome[];
  error?: string;
}

export interface AutomationDispatchReport {
  eventId: string;
  results: AutomationRunOutcome[];
  executed: number;
  skipped: number;
  failed: number;
  blockedLoops: number;
}

export interface AutomationEngineOptions {
  runner?: AutomationRunner;
  clock?: () => Date;
  maxDepth?: number;
  defaultRateWindowMs?: number;
  defaultMaxRunsPerWindow?: number;
  maxEventsPerDispatch?: number;
}

function valueAtPath(source: Record<string, unknown>, field: string): unknown {
  let current: unknown = source;
  for (const part of field.split('.')) {
    if (current === null || current === undefined || typeof current !== 'object' || Array.isArray(current)) return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

export function evaluateCondition(condition: AutomationCondition, source: Record<string, unknown>): boolean {
  const actual = valueAtPath(source, condition.field);
  switch (condition.operator) {
    case 'equals':
      return actual === condition.value;
    case 'not_equals':
      return actual !== condition.value;
    case 'contains':
      if (typeof actual === 'string') return actual.includes(String(condition.value ?? ''));
      if (Array.isArray(actual)) return actual.includes(condition.value);
      return false;
    case 'starts_with':
      return typeof actual === 'string' && actual.startsWith(String(condition.value ?? ''));
    case 'ends_with':
      return typeof actual === 'string' && actual.endsWith(String(condition.value ?? ''));
    case 'exists':
      return actual !== undefined && actual !== null && actual !== '';
    case 'in':
      return Array.isArray(condition.value) && condition.value.includes(actual);
    case 'gt':
      return typeof actual === 'number' && typeof condition.value === 'number' && actual > condition.value;
    case 'lt':
      return typeof actual === 'number' && typeof condition.value === 'number' && actual < condition.value;
    default:
      return false;
  }
}

export function triggerMatches(trigger: AutomationTrigger, event: AutomationEvent): boolean {
  if (trigger.type !== event.type) return false;
  if (trigger.guildId && trigger.guildId !== event.guildId) return false;
  if (trigger.channelId && trigger.channelId !== event.channelId) return false;
  if (trigger.userId && trigger.userId !== event.actorId) return false;
  if (trigger.contains) {
    const content = typeof event.payload.content === 'string' ? event.payload.content : '';
    if (!content.toLowerCase().includes(trigger.contains.toLowerCase())) return false;
  }
  return true;
}

export function conditionsMatch(conditions: readonly AutomationCondition[], event: AutomationEvent): boolean {
  if (conditions.length === 0) return true;
  const source: Record<string, unknown> = {
    ...event.payload,
    eventId: event.id,
    eventType: event.type,
    guildId: event.guildId,
    channelId: event.channelId,
    actorId: event.actorId,
  };
  return conditions.every((condition) => evaluateCondition(condition, source));
}

export class AutomationEngine {
  private readonly runner?: AutomationRunner;
  private readonly clock: () => Date;
  private readonly maxDepth: number;
  private readonly defaultRateWindowMs: number;
  private readonly defaultMaxRunsPerWindow: number;
  private readonly maxEventsPerDispatch: number;
  private readonly lastRuns = new Map<string, number>();
  private readonly runHistory = new Map<string, number[]>();

  constructor(options: AutomationEngineOptions = {}) {
    this.runner = options.runner;
    this.clock = options.clock ?? (() => new Date());
    this.maxDepth = options.maxDepth ?? 3;
    this.defaultRateWindowMs = options.defaultRateWindowMs ?? 60000;
    this.defaultMaxRunsPerWindow = options.defaultMaxRunsPerWindow ?? 20;
    this.maxEventsPerDispatch = options.maxEventsPerDispatch ?? 100;
  }

  resetState(): void {
    this.lastRuns.clear();
    this.runHistory.clear();
  }

  private checkGuard(automation: AutomationDefinition, guildId: string, nowMs: number): 'ok' | 'cooldown' | 'rate_limited' {
    const key = automation.id + ':' + guildId;
    const last = this.lastRuns.get(key);
    if (automation.cooldownMs && automation.cooldownMs > 0 && last !== undefined && nowMs - last < automation.cooldownMs) return 'cooldown';
    const windowMs = automation.windowMs ?? this.defaultRateWindowMs;
    const maxRuns = automation.maxRunsPerWindow ?? this.defaultMaxRunsPerWindow;
    if (windowMs > 0 && maxRuns > 0) {
      const history = (this.runHistory.get(key) ?? []).filter((at) => nowMs - at < windowMs);
      this.runHistory.set(key, history);
      if (history.length >= maxRuns) return 'rate_limited';
    }
    return 'ok';
  }

  private recordRun(automation: AutomationDefinition, guildId: string, nowMs: number): void {
    const key = automation.id + ':' + guildId;
    const windowMs = automation.windowMs ?? this.defaultRateWindowMs;
    const history = (this.runHistory.get(key) ?? []).filter((at) => nowMs - at < windowMs);
    history.push(nowMs);
    this.runHistory.set(key, history);
    this.lastRuns.set(key, nowMs);
  }

  async dispatch(event: AutomationEvent, definitions: readonly AutomationDefinition[]): Promise<AutomationDispatchReport> {
    const report: AutomationDispatchReport = { eventId: event.id, results: [], executed: 0, skipped: 0, failed: 0, blockedLoops: 0 };
    const initialDepth = Number.isFinite(event.depth) ? Math.max(0, Math.floor(Number(event.depth))) : 0;
    const queue: AutomationEvent[] = [{
      ...event,
      payload: { ...(event.payload ?? {}) },
      occurredAt: event.occurredAt instanceof Date ? event.occurredAt : this.clock(),
      depth: initialDepth,
    }];
    const seen = new Set<string>();
    let processed = 0;
    while (queue.length > 0) {
      if (processed >= this.maxEventsPerDispatch) {
        report.blockedLoops += 1;
        report.results.push({ automationId: 'system', eventId: queue[0]?.id ?? event.id, status: 'skipped', reason: 'max_events' });
        break;
      }
      const current = queue.shift();
      if (!current) break;
      processed += 1;
      if (seen.has(current.id)) {
        report.skipped += 1;
        report.results.push({ automationId: 'system', eventId: current.id, status: 'skipped', reason: 'duplicate_event' });
        continue;
      }
      seen.add(current.id);
      const depth = current.depth ?? 0;
      if (depth > this.maxDepth) {
        report.blockedLoops += 1;
        report.results.push({ automationId: 'system', eventId: current.id, status: 'skipped', reason: 'max_depth' });
        continue;
      }
      for (const automation of definitions) {
        if (automation.enabled === false) continue;
        if (automation.botId !== current.botId) continue;
        if (automation.guildId !== '*' && automation.guildId !== current.guildId) continue;
        if (!triggerMatches(automation.trigger, current)) continue;
        if (current.causedByAutomationId === automation.id) {
          report.blockedLoops += 1;
          report.skipped += 1;
          report.results.push({ automationId: automation.id, eventId: current.id, status: 'skipped', reason: 'self_loop' });
          continue;
        }
        if (!conditionsMatch(automation.conditions, current)) {
          report.skipped += 1;
          report.results.push({ automationId: automation.id, eventId: current.id, status: 'skipped', reason: 'conditions' });
          continue;
        }
        const now = this.clock();
        const nowMs = now.getTime();
        const guard = this.checkGuard(automation, current.guildId, nowMs);
        if (guard !== 'ok') {
          report.skipped += 1;
          report.results.push({ automationId: automation.id, eventId: current.id, status: 'skipped', reason: guard });
          continue;
        }
        this.recordRun(automation, current.guildId, nowMs);
        if (!this.runner) {
          report.executed += 1;
          report.results.push({ automationId: automation.id, eventId: current.id, status: 'executed', outcomes: [] });
          continue;
        }
        try {
          const response = await this.runner({ automation, event: current });
          report.executed += 1;
          report.results.push({ automationId: automation.id, eventId: current.id, status: 'executed', outcomes: response.outcomes ?? [] });
          const followUps = response.followUps ?? [];
          for (let i = 0; i < followUps.length; i += 1) {
            const draft = followUps[i];
            if (!draft) continue;
            queue.push({
              id: draft.id ?? current.id + ':' + automation.id + ':followup:' + (i + 1),
              type: draft.type,
              botId: current.botId,
              guildId: current.guildId,
              occurredAt: draft.occurredAt ?? now,
              actorId: draft.actorId ?? current.actorId,
              channelId: draft.channelId ?? current.channelId,
              payload: { ...(draft.payload ?? {}) },
              depth: depth + 1,
              causedByAutomationId: automation.id,
            });
          }
        } catch (err) {
          report.failed += 1;
          report.results.push({ automationId: automation.id, eventId: current.id, status: 'failed', reason: 'executor_error', error: err instanceof Error ? err.message : String(err) });
        }
      }
    }
    return report;
  }
}
