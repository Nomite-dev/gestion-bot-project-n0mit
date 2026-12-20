import { prisma as databasePrisma } from '@nomite/database';
import type { Prisma } from '@prisma/client';
import type {
  AutomationAction,
  AutomationActionOutcome,
  AutomationDefinition,
  AutomationEvent,
  AutomationEventDraft,
  AutomationRunRequest,
  AutomationRunResponse,
  AutomationRunner,
} from './engine';

export interface AutomationActionHandlerResult {
  ok: boolean;
  detail?: string;
  emit?: AutomationEventDraft[];
  metadata?: Record<string, unknown>;
}

export interface AutomationActionContext {
  automation: AutomationDefinition;
  event: AutomationEvent;
  action: AutomationAction;
  idempotencyKey: string;
}

export type AutomationActionHandler = (context: AutomationActionContext) => Promise<AutomationActionHandlerResult> | AutomationActionHandlerResult;

export interface AutomationJournalEntry {
  id: string;
  at: string;
  automationId: string;
  automationName: string;
  guildId: string;
  eventId: string;
  actionId: string;
  actionType: string;
  status: 'ok' | 'failed' | 'skipped';
  detail?: string;
  error?: string;
  idempotencyKey: string;
  durationMs: number;
  metadata?: Record<string, unknown>;
}

export interface AutomationAuditSink {
  append(entry: AutomationJournalEntry): Promise<void> | void;
}

export interface AutomationIdempotencyContext {
  automationId: string;
  eventId: string;
  actionId: string;
  actionType: string;
}

export interface AutomationIdempotencyStore {
  reserve(key: string, context?: AutomationIdempotencyContext): Promise<boolean>;
}

const SECRET_KEY = /token|secret|password|passwd|authorization|api[-_]?key|cookie|session/i;

export function redactAutomationText(value: string): string {
  return value
    .replace(/(bearer\s+)[A-Za-z0-9._~+\/-]+/gi, '$1[REDACTED]')
    .replace(/([A-Za-z0-9_-]*(?:token|secret|password|api[-_]?key)[A-Za-z0-9_-]*\s*[:=]\s*)[^\s,;]+/gi, '$1[REDACTED]');
}

export function sanitizeAutomationMetadata(value: unknown, depth: number = 0): unknown {
  if (depth > 6) return '[TRUNCATED]';
  if (typeof value === 'string') return redactAutomationText(value);
  if (Array.isArray(value)) return value.map((item) => sanitizeAutomationMetadata(item, depth + 1));
  if (value && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      result[key] = SECRET_KEY.test(key) ? '[REDACTED]' : sanitizeAutomationMetadata(item, depth + 1);
    }
    return result;
  }
  return value;
}

export function redactAutomationEntry(entry: AutomationJournalEntry): AutomationJournalEntry {
  const metadata = entry.metadata ? sanitizeAutomationMetadata(entry.metadata) : undefined;
  return {
    ...entry,
    detail: entry.detail ? redactAutomationText(entry.detail) : entry.detail,
    error: entry.error ? redactAutomationText(entry.error) : entry.error,
    metadata: metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata as Record<string, unknown> : undefined,
  };
}

export class InMemoryAutomationJournal implements AutomationAuditSink {
  private readonly entries: AutomationJournalEntry[] = [];

  append(entry: AutomationJournalEntry): void {
    this.entries.push(redactAutomationEntry(entry));
  }

  list(limit: number = 50): AutomationJournalEntry[] {
    const capped = Number.isFinite(limit) ? Math.max(1, Math.min(200, Math.floor(limit))) : 50;
    return this.entries.slice(-capped).reverse().map((entry) => redactAutomationEntry(entry));
  }

  panelView(limit: number = 50): { title: string; updatedAt: string; entries: AutomationJournalEntry[] } {
    return { title: 'Journal des automatisations', updatedAt: new Date().toISOString(), entries: this.list(limit) };
  }
}

export class InMemoryAutomationIdempotencyStore implements AutomationIdempotencyStore {
  private readonly reserved = new Set<string>();

  async reserve(key: string): Promise<boolean> {
    if (this.reserved.has(key)) return false;
    this.reserved.add(key);
    return true;
  }

  has(key: string): boolean {
    return this.reserved.has(key);
  }
}

export interface AutomationActionExecutorOptions {
  handlers: Record<string, AutomationActionHandler>;
  journal: AutomationAuditSink;
  idempotency?: AutomationIdempotencyStore;
  clock?: () => Date;
  maxActionsPerRun?: number;
  entryId?: (sequence: number) => string;
}

export class AutomationActionExecutor {
  private readonly handlers: Record<string, AutomationActionHandler>;
  private readonly journal: AutomationAuditSink;
  private readonly idempotency: AutomationIdempotencyStore;
  private readonly clock: () => Date;
  private readonly maxActionsPerRun: number;
  private readonly entryId: (sequence: number) => string;
  private sequence = 0;

  constructor(options: AutomationActionExecutorOptions) {
    this.handlers = options.handlers;
    this.journal = options.journal;
    this.idempotency = options.idempotency ?? new InMemoryAutomationIdempotencyStore();
    this.clock = options.clock ?? (() => new Date());
    this.maxActionsPerRun = options.maxActionsPerRun ?? 20;
    this.entryId = options.entryId ?? ((sequence) => 'aj_' + sequence);
  }

  private async writeEntry(input: Omit<AutomationJournalEntry, 'id' | 'at'>): Promise<void> {
    this.sequence += 1;
    const entry: AutomationJournalEntry = {
      ...input,
      id: this.entryId(this.sequence),
      at: this.clock().toISOString(),
    };
    await this.journal.append(redactAutomationEntry(entry));
  }

  readonly run: AutomationRunner = (request: AutomationRunRequest): Promise<AutomationRunResponse> => this.execute(request);

  async execute(request: AutomationRunRequest): Promise<AutomationRunResponse> {
    const { automation, event } = request;
    const outcomes: AutomationActionOutcome[] = [];
    const followUps: AutomationEventDraft[] = [];
    const actions = automation.actions.slice(0, Math.max(0, this.maxActionsPerRun));
    for (let index = 0; index < actions.length; index += 1) {
      const action = actions[index];
      if (!action) continue;
      const actionId = action.id || 'action_' + (index + 1);
      const idempotencyKey = automation.id + ':' + event.id + ':' + actionId;
      const started = this.clock().getTime();
      let reserved = false;
      try {
        reserved = await this.idempotency.reserve(idempotencyKey, {
          automationId: automation.id,
          eventId: event.id,
          actionId,
          actionType: action.type,
        });
      } catch (err) {
        const message = redactAutomationText(err instanceof Error ? err.message : String(err));
        const outcome: AutomationActionOutcome = { actionId, type: action.type, status: 'failed', error: message };
        outcomes.push(outcome);
        await this.writeEntry({
          automationId: automation.id,
          automationName: automation.name,
          guildId: event.guildId,
          eventId: event.id,
          actionId,
          actionType: action.type,
          status: 'failed',
          error: message,
          idempotencyKey,
          durationMs: 0,
          metadata: sanitizeAutomationMetadata({ config: action.config }) as Record<string, unknown>,
        });
        continue;
      }
      if (!reserved) {
        outcomes.push({ actionId, type: action.type, status: 'skipped', detail: 'already_executed' });
        await this.writeEntry({
          automationId: automation.id,
          automationName: automation.name,
          guildId: event.guildId,
          eventId: event.id,
          actionId,
          actionType: action.type,
          status: 'skipped',
          detail: 'already_executed',
          idempotencyKey,
          durationMs: 0,
          metadata: { duplicate: true },
        });
        continue;
      }
      const handler = this.handlers[action.type];
      if (!handler) {
        const outcome: AutomationActionOutcome = { actionId, type: action.type, status: 'failed', error: 'unknown_action' };
        outcomes.push(outcome);
        await this.writeEntry({
          automationId: automation.id,
          automationName: automation.name,
          guildId: event.guildId,
          eventId: event.id,
          actionId,
          actionType: action.type,
          status: 'failed',
          error: 'unknown_action',
          idempotencyKey,
          durationMs: Math.max(0, this.clock().getTime() - started),
          metadata: sanitizeAutomationMetadata({ config: action.config }) as Record<string, unknown>,
        });
        continue;
      }
      try {
        const result = await handler({ automation, event, action, idempotencyKey });
        const ok = Boolean(result?.ok);
        const outcome: AutomationActionOutcome = {
          actionId,
          type: action.type,
          status: ok ? 'ok' : 'failed',
          detail: result?.detail ? redactAutomationText(result.detail) : undefined,
        };
        outcomes.push(outcome);
        if (ok && result?.emit) followUps.push(...result.emit);
        await this.writeEntry({
          automationId: automation.id,
          automationName: automation.name,
          guildId: event.guildId,
          eventId: event.id,
          actionId,
          actionType: action.type,
          status: ok ? 'ok' : 'failed',
          detail: outcome.detail,
          idempotencyKey,
          durationMs: Math.max(0, this.clock().getTime() - started),
          metadata: sanitizeAutomationMetadata({ config: action.config, ...(result?.metadata ?? {}) }) as Record<string, unknown>,
        });
      } catch (err) {
        const error = redactAutomationText(err instanceof Error ? err.message : String(err));
        outcomes.push({ actionId, type: action.type, status: 'failed', error });
        await this.writeEntry({
          automationId: automation.id,
          automationName: automation.name,
          guildId: event.guildId,
          eventId: event.id,
          actionId,
          actionType: action.type,
          status: 'failed',
          error,
          idempotencyKey,
          durationMs: Math.max(0, this.clock().getTime() - started),
          metadata: sanitizeAutomationMetadata({ config: action.config }) as Record<string, unknown>,
        });
      }
    }
    return { outcomes, followUps };
  }
}

type PrismaLike = typeof databasePrisma;

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2002';
}

export function createPrismaAutomationIdempotencyStore(db: PrismaLike = databasePrisma): AutomationIdempotencyStore {
  return {
    async reserve(key: string, context?: AutomationIdempotencyContext): Promise<boolean> {
      try {
        await db.automationActionReceipt.create({
          data: {
            idempotencyKey: key,
            automationId: context?.automationId ?? '',
            eventId: context?.eventId ?? '',
            actionId: context?.actionId ?? '',
            actionType: context?.actionType ?? '',
          },
        });
        return true;
      } catch (err) {
        if (isUniqueViolation(err)) return false;
        throw err;
      }
    },
  };
}

export function createPrismaAutomationAuditSink(db: PrismaLike = databasePrisma): AutomationAuditSink {
  return {
    async append(entry: AutomationJournalEntry): Promise<void> {
      const safe = redactAutomationEntry(entry);
      await db.auditLog.create({
        data: {
          actorId: 'automation:' + safe.automationId,
          action: 'automation.action',
          target: safe.guildId,
          details: safe as unknown as Prisma.InputJsonValue,
        },
      });
    },
  };
}
