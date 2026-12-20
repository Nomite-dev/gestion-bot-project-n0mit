import {
  AutomationEngine,
  type AutomationDefinition,
  type AutomationDispatchReport,
  type AutomationEvent,
  type AutomationEventDraft,
  type AutomationTriggerType,
} from './engine';
import type { AutomationJournalEntry } from './actions';

export interface DiscordAuthorLike {
  id?: string;
  bot?: boolean;
}

export interface DiscordMessageLike {
  id: string;
  guildId?: string | null;
  channelId?: string | null;
  content?: string | null;
  author?: DiscordAuthorLike | null;
  createdAt?: Date | string | number;
  webhookId?: string | null;
}

export interface DiscordMemberJoinLike {
  guildId: string;
  memberId: string;
  joinedAt?: Date | string | number;
}

export interface DiscordRoleAddLike {
  guildId: string;
  userId: string;
  roleId: string;
  at?: Date | string | number;
}

export interface DiscordTicketOpenLike {
  guildId: string;
  channelId: string;
  ticketId: string;
  userId?: string;
  at?: Date | string | number;
}

function toDate(value: Date | string | number | undefined, fallback: Date): Date {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === 'number' && Number.isFinite(value)) return new Date(value);
  if (typeof value === 'string') { const d = new Date(value); if (!Number.isNaN(d.getTime())) return d; }
  return fallback;
}

/** Adapte un message Discord en événement d'automatisation ; ignore les bots et messages système. */
export function messageToAutomationEvent(message: DiscordMessageLike, botId: string, now: Date = new Date()): AutomationEvent | null {
  if (!message || typeof message.id !== 'string' || !message.id) return null;
  if (message.author?.bot === true || (message.webhookId && message.author?.id === message.webhookId)) return null;
  if (!message.guildId) return null;
  const actorId = message.author?.id;
  const channelId = message.channelId ?? undefined;
  return {
    id: 'discord:message:' + message.id,
    type: 'message_create',
    botId,
    guildId: message.guildId,
    occurredAt: toDate(message.createdAt, now),
    ...(actorId ? { actorId } : {}),
    ...(channelId ? { channelId } : {}),
    payload: { content: message.content ?? '', messageId: message.id, ...(channelId ? { channelId } : {}), ...(actorId ? { authorId: actorId } : {}) },
  };
}

export function memberJoinToAutomationEvent(input: DiscordMemberJoinLike, botId: string, now: Date = new Date()): AutomationEvent | null {
  if (!input || !input.guildId || !input.memberId) return null;
  return {
    id: 'discord:member_join:' + input.guildId + ':' + input.memberId + ':' + toDate(input.joinedAt, now).getTime(),
    type: 'member_join',
    botId,
    guildId: input.guildId,
    occurredAt: toDate(input.joinedAt, now),
    actorId: input.memberId,
    payload: { memberId: input.memberId },
  };
}

export function roleAddToAutomationEvent(input: DiscordRoleAddLike, botId: string, now: Date = new Date()): AutomationEvent | null {
  if (!input || !input.guildId || !input.userId || !input.roleId) return null;
  return {
    id: 'discord:role_add:' + input.guildId + ':' + input.userId + ':' + input.roleId + ':' + toDate(input.at, now).getTime(),
    type: 'role_add',
    botId,
    guildId: input.guildId,
    occurredAt: toDate(input.at, now),
    actorId: input.userId,
    payload: { userId: input.userId, roleId: input.roleId },
  };
}

export function ticketOpenToAutomationEvent(input: DiscordTicketOpenLike, botId: string, now: Date = new Date()): AutomationEvent | null {
  if (!input || !input.guildId || !input.channelId || !input.ticketId) return null;
  return {
    id: 'discord:ticket_open:' + input.guildId + ':' + input.ticketId,
    type: 'ticket_open',
    botId,
    guildId: input.guildId,
    occurredAt: toDate(input.at, now),
    ...(input.userId ? { actorId: input.userId } : {}),
    channelId: input.channelId,
    payload: { ticketId: input.ticketId, channelId: input.channelId, ...(input.userId ? { userId: input.userId } : {}) },
  };
}

export interface AutomationJournalReader {
  append(entry: AutomationJournalEntry): Promise<void> | void;
  list(limit?: number): AutomationJournalEntry[];
}

export interface AutomationRuntimeOptions {
  botId: string;
  engine: AutomationEngine;
  journal?: AutomationJournalReader;
  definitions: () => Promise<readonly AutomationDefinition[]> | readonly AutomationDefinition[];
  clock?: () => Date;
  maxRememberedEvents?: number;
}

export interface AutomationRuntimeStats {
  eventsReceived: number;
  dispatched: number;
  executed: number;
  skipped: number;
  failed: number;
  blockedLoops: number;
  ignoredBotMessages: number;
  ignoredDuplicates: number;
  ignoredWhileDisabled: number;
  lastEventAt: string | null;
  lastDispatchAt: string | null;
  lastError: string | null;
}

export interface AutomationAdminSnapshot {
  title: string;
  updatedAt: string;
  botId: string;
  enabled: boolean;
  automationsLoaded: number;
  status: AutomationRuntimeStats;
  journal: AutomationJournalEntry[];
}

/**
 * Pont runtime Discord → moteur d'automatisations.
 * Filtre les messages de bots, déduplique les événements déjà vus et n'expose jamais
 * d'exception au client Discord. Le moteur applique profondeur, self-loop, cooldown et rate-limit.
 */
export class AutomationRuntime {
  private readonly botId: string;
  private readonly engine: AutomationEngine;
  private readonly journal?: AutomationJournalReader;
  private readonly definitionsProvider: () => Promise<readonly AutomationDefinition[]> | readonly AutomationDefinition[];
  private readonly clock: () => Date;
  private readonly maxRememberedEvents: number;
  private readonly seen = new Set<string>();
  private readonly seenOrder: string[] = [];
  private stats: AutomationRuntimeStats = {
    eventsReceived: 0, dispatched: 0, executed: 0, skipped: 0, failed: 0, blockedLoops: 0,
    ignoredBotMessages: 0, ignoredDuplicates: 0, ignoredWhileDisabled: 0,
    lastEventAt: null, lastDispatchAt: null, lastError: null,
  };
  private enabled = true;
  private automationsLoaded = 0;

  constructor(options: AutomationRuntimeOptions) {
    this.botId = options.botId;
    this.engine = options.engine;
    this.journal = options.journal;
    this.definitionsProvider = options.definitions;
    this.clock = options.clock ?? (() => new Date());
    this.maxRememberedEvents = options.maxRememberedEvents ?? 1000;
  }

  setEnabled(enabled: boolean): void { this.enabled = enabled; }
  isEnabled(): boolean { return this.enabled; }

  private remember(eventId: string): boolean {
    if (this.seen.has(eventId)) return false;
    this.seen.add(eventId);
    this.seenOrder.push(eventId);
    while (this.seenOrder.length > this.maxRememberedEvents) {
      const old = this.seenOrder.shift();
      if (old) this.seen.delete(old);
    }
    return true;
  }

  async dispatchEvent(event: AutomationEvent | null, info?: { ignoredBot?: boolean }): Promise<AutomationDispatchReport | null> {
    if (info?.ignoredBot) { this.stats.ignoredBotMessages += 1; return null; }
    if (!event) return null;
    if (!this.enabled) { this.stats.ignoredWhileDisabled += 1; return null; }
    if (event.botId !== this.botId) event = { ...event, botId: this.botId };
    if (!this.remember(event.id)) { this.stats.ignoredDuplicates += 1; return null; }
    this.stats.eventsReceived += 1;
    this.stats.lastEventAt = this.clock().toISOString();
    try {
      const definitions = await this.definitionsProvider();
      this.automationsLoaded = definitions.length;
      const report = await this.engine.dispatch(event, definitions);
      this.stats.dispatched += 1;
      this.stats.executed += report.executed;
      this.stats.skipped += report.skipped;
      this.stats.failed += report.failed;
      this.stats.blockedLoops += report.blockedLoops;
      this.stats.lastDispatchAt = this.clock().toISOString();
      return report;
    } catch (err) {
      this.stats.failed += 1;
      this.stats.lastError = err instanceof Error ? err.message : String(err);
      return null;
    }
  }

  async handleMessageCreate(message: DiscordMessageLike): Promise<AutomationDispatchReport | null> {
    if (message?.author?.bot === true || message?.webhookId) return this.dispatchEvent(null, { ignoredBot: true });
    const event = messageToAutomationEvent(message, this.botId, this.clock());
    return this.dispatchEvent(event);
  }

  async handleMemberJoin(input: DiscordMemberJoinLike): Promise<AutomationDispatchReport | null> {
    return this.dispatchEvent(memberJoinToAutomationEvent(input, this.botId, this.clock()));
  }

  async handleRoleAdd(input: DiscordRoleAddLike): Promise<AutomationDispatchReport | null> {
    return this.dispatchEvent(roleAddToAutomationEvent(input, this.botId, this.clock()));
  }

  async handleTicketOpen(input: DiscordTicketOpenLike): Promise<AutomationDispatchReport | null> {
    return this.dispatchEvent(ticketOpenToAutomationEvent(input, this.botId, this.clock()));
  }

  async dispatchDraft(draft: AutomationEventDraft, guildId: string, actorId?: string, depth: number = 0): Promise<AutomationDispatchReport | null> {
    const type: AutomationTriggerType = draft.type;
    const event: AutomationEvent = {
      id: draft.id ?? 'draft:' + type + ':' + this.clock().getTime() + ':' + Math.random().toString(36).slice(2, 8),
      type,
      botId: this.botId,
      guildId,
      occurredAt: draft.occurredAt ?? this.clock(),
      ...(draft.actorId ?? actorId ? { actorId: draft.actorId ?? actorId } : {}),
      ...(draft.channelId ? { channelId: draft.channelId } : {}),
      payload: { ...(draft.payload ?? {}) },
      depth,
    };
    return this.dispatchEvent(event);
  }

  /** Charge le nombre de définitions actives sans attendre un premier événement. */
  async refreshDefinitions(): Promise<number> {
    try {
      const definitions = await this.definitionsProvider();
      this.automationsLoaded = definitions.length;
      return definitions.length;
    } catch (err) {
      this.stats.lastError = err instanceof Error ? err.message : String(err);
      return 0;
    }
  }

  status(): AutomationRuntimeStats { return { ...this.stats }; }

  panelSnapshot(limit: number = 20): AutomationAdminSnapshot {
    const capped = Number.isFinite(limit) ? Math.max(1, Math.min(100, Math.floor(limit))) : 20;
    return {
      title: 'Centre admin — Automatisations',
      updatedAt: this.clock().toISOString(),
      botId: this.botId,
      enabled: this.enabled,
      automationsLoaded: this.automationsLoaded,
      status: this.status(),
      journal: this.journal ? this.journal.list(capped) : [],
    };
  }
}
