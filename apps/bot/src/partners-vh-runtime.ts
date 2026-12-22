import { prisma } from '@nomite/database';
import { createShardIsolationGuard, type ShardIsolationGuard } from './sharding';
import {
  PartnerEventsProcessor,
  VhPartnerApiError,
  maskPartnerKey,
  sanitizePartnerEvent,
  sanitizePartnerLink,
  VictorHugoPartnersClient,
} from '../../../packages/victor-hugo-partners/src/index';
import type {
  PartnerCursorStore,
  PartnerEvent,
  PartnerEventHandler,
  PartnerEventsResponse,
  PartnerLink,
  PartnerLinksResponse,
  PartnerLookupResponse,
  PartnerPollSummary,
  PartnerRequestResponse,
  PartnerServerInput,
  PartnerServerResponse,
} from '../../../packages/victor-hugo-partners/src/index';

const CURSOR_GUILD = '__partners__';
const CURSOR_MODULE = 'victor-hugo';
const DEFAULT_BASE_URL = 'https://api.ac-victorhugo.fr';

type ModuleSettingsLike = {
  findUnique(args: { where: { guildId_moduleId: { guildId: string; moduleId: string } } }): Promise<{ settings?: unknown } | null>;
  upsert(args: unknown): Promise<unknown>;
};

/** Curseur persistant dans ModuleSettings (aucune migration Prisma). */
export function createPrismaPartnerCursorStore(
  settings: ModuleSettingsLike = prisma.moduleSettings as unknown as ModuleSettingsLike,
): PartnerCursorStore {
  return {
    async load(): Promise<number> {
      try {
        const row = await settings.findUnique({
          where: { guildId_moduleId: { guildId: CURSOR_GUILD, moduleId: CURSOR_MODULE } },
        });
        const raw = row?.settings;
        if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
          const value = Number((raw as Record<string, unknown>)['lastId']);
          if (Number.isFinite(value) && value > 0) return Math.floor(value);
        }
        return 0;
      } catch {
        return 0;
      }
    },
    async save(lastId: number): Promise<void> {
      const value = Math.max(0, Math.floor(Number(lastId) || 0));
      const payload = { lastId: value, updatedAt: new Date().toISOString() };
      await settings.upsert({
        where: { guildId_moduleId: { guildId: CURSOR_GUILD, moduleId: CURSOR_MODULE } },
        create: { guildId: CURSOR_GUILD, moduleId: CURSOR_MODULE, enabled: true, settings: payload },
        update: { settings: payload },
      });
    },
  };
}

export type PartnersClientLike = {
  apiKeyMasked?: string;
  putServer(guildId: string, profile: PartnerServerInput): Promise<PartnerServerResponse>;
  getServer(guildId: string): Promise<PartnerServerResponse>;
  deleteServer(guildId: string): Promise<PartnerServerResponse>;
  lookup(code: string): Promise<PartnerLookupResponse>;
  createRequest(input: { guild_id: string; code: string; by?: string }): Promise<PartnerRequestResponse>;
  acceptRequest(id: number | string, input: { guild_id: string; by?: string }): Promise<PartnerRequestResponse>;
  refuseRequest(id: number | string, input: { guild_id: string; by?: string }): Promise<PartnerRequestResponse>;
  cancelRequest(id: number | string, input: { guild_id: string }): Promise<PartnerRequestResponse>;
  endLink(id: number | string, input: { guild_id: string; by?: string }): Promise<PartnerRequestResponse>;
  listLinks(guild_id: string, status?: string): Promise<PartnerLinksResponse>;
  getLink(id: number | string, guild_id: string): Promise<PartnerLinksResponse>;
  getEvents(input?: { after?: number; wait?: number }): Promise<PartnerEventsResponse>;
};

export interface PartnersRuntimeOptions {
  apiKey?: string;
  baseUrl?: string;
  timeoutMs?: number;
  pollWait?: number;
  store?: PartnerCursorStore;
  client?: PartnersClientLike;
  keyMasked?: string;
  onEvent?: PartnerEventHandler;
  idleDelayMs?: number;
  errorBackoffMs?: number;
  fetchImpl?: ConstructorParameters<typeof VictorHugoPartnersClient>[0]['fetchImpl'];
  shardGuard?: ShardIsolationGuard;
}

export interface PartnerResponseShape {
  keys: string[];
  eventsCount?: number;
  lastIdType?: string;
}

export interface PartnersRuntimeStatus {
  configured: boolean;
  running: boolean;
  connected: boolean;
  keyMasked: string | null;
  baseUrl: string;
  lastId: number;
  lastPollAt: string | null;
  lastSuccessAt: string | null;
  lastEventAt: string | null;
  lastEventType: string | null;
  lastError: string | null;
  eventsProcessed: number;
  duplicatesIgnored: number;
  shardSkippedEvents: number;
  byType: Record<string, number>;
  pendingRequests: number;
  activeLinks: number;
  requests: PartnerLink[];
  links: PartnerLink[];
  lastResponseShape?: PartnerResponseShape | null;
  lastResponseAt?: string | null;
}

function nowIso(): string {
  return new Date().toISOString();
}

function responseShape(value: unknown): PartnerResponseShape | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const shape: PartnerResponseShape = { keys: Object.keys(record).sort().slice(0, 30) };
  if (Array.isArray(record['events'])) shape.eventsCount = record['events'].length;
  if (record['last_id'] !== undefined) shape.lastIdType = typeof record['last_id'];
  return shape;
}

function safeError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? 'erreur inconnue');
  return message
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [masqué]')
    .replace(/vhp_[A-Za-z0-9._-]{4,}/g, 'vhp_••••••••')
    .replace(/[\r\n]+/g, ' ')
    .slice(0, 300);
}

function eventIso(event: PartnerEvent): string {
  const ts = Number(event.ts);
  if (Number.isFinite(ts) && ts > 0) return new Date(ts * 1000).toISOString();
  return nowIso();
}

function linkKey(link: PartnerLink | null | undefined): string | null {
  if (!link || link.id === undefined || link.id === null) return null;
  return String(link.id);
}

/** Service opt-in : inactif sans VH_PARTNER_KEY, aucun secret dans l'état exposé. */
export class VictorHugoPartnersRuntime {
  private readonly client: PartnersClientLike | null;
  private readonly store: PartnerCursorStore;
  private readonly pollWait: number;
  private readonly idleDelayMs: number;
  private readonly errorBackoffMs: number;
  private readonly onEvent: PartnerEventHandler | null;
  private readonly shardGuard: ShardIsolationGuard;
  private readonly baseUrl: string;
  private readonly keyMasked: string | null;
  private processor: PartnerEventsProcessor | null = null;
  private running = false;
  private connected = false;
  private lastId = 0;
  private lastPollAt: string | null = null;
  private lastSuccessAt: string | null = null;
  private lastEventAt: string | null = null;
  private lastEventType: string | null = null;
  private lastError: string | null = null;
  private lastResponseShape: PartnerResponseShape | null = null;
  private lastResponseAt: string | null = null;
  private eventsProcessed = 0;
  private duplicatesIgnored = 0;
  private shardSkippedEvents = 0;
  private readonly byType: Record<string, number> = {};
  private readonly requests = new Map<string, PartnerLink>();
  private readonly links = new Map<string, PartnerLink>();
  private loopPromise: Promise<void> | null = null;

  constructor(options: PartnersRuntimeOptions = {}) {
    const env: Record<string, string | undefined> = (typeof process !== 'undefined' ? process.env : {}) as Record<string, string | undefined>;
    const apiKey = String(options.apiKey ?? env['VH_PARTNER_KEY'] ?? '').trim();
    this.baseUrl = String(options.baseUrl ?? env['VH_PARTNER_API_URL'] ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
    const envWait = Number(env['VH_PARTNER_POLL_WAIT'] ?? 25);
    const rawWait = Number(options.pollWait ?? (Number.isFinite(envWait) ? envWait : 25));
    this.pollWait = Number.isFinite(rawWait) ? Math.max(0, Math.min(50, Math.floor(rawWait))) : 25;
    this.idleDelayMs = Math.max(10, Math.floor(options.idleDelayMs ?? 1000));
    this.errorBackoffMs = Math.max(10, Math.floor(options.errorBackoffMs ?? 5000));
    this.store = options.store ?? createPrismaPartnerCursorStore();
    this.onEvent = options.onEvent ?? null;
    this.shardGuard = options.shardGuard ?? createShardIsolationGuard();

    if (options.client) {
      this.client = options.client;
      this.keyMasked = options.keyMasked ?? (apiKey ? maskPartnerKey(apiKey) : null);
      return;
    }
    if (!apiKey) {
      this.client = null;
      this.keyMasked = null;
      return;
    }
    try {
      this.client = new VictorHugoPartnersClient({
        apiKey,
        baseUrl: this.baseUrl,
        timeoutMs: options.timeoutMs,
        fetchImpl: options.fetchImpl,
      });
      this.keyMasked = maskPartnerKey(apiKey);
    } catch (error) {
      this.client = null;
      this.keyMasked = null;
      this.lastError = safeError(error);
    }
  }

  get configured(): boolean {
    return this.client !== null;
  }

  private requireClient(): PartnersClientLike {
    if (!this.client) throw new VhPartnerApiError('Partenariats non configures', 0, 'not_configured');
    return this.client;
  }

  private async call<T>(operation: (client: PartnersClientLike) => Promise<T>): Promise<T> {
    const client = this.requireClient();
    try {
      const result = await operation(client);
      this.lastResponseShape = responseShape(result);
      this.lastResponseAt = nowIso();
      this.connected = true;
      this.lastSuccessAt = nowIso();
      this.lastError = null;
      return result;
    } catch (error) {
      const missingResource = error instanceof VhPartnerApiError && error.status === 404;
      if (missingResource) {
        // L'API a répondu : une fiche absente n'est pas une panne de connexion.
        this.connected = true;
        this.lastSuccessAt = nowIso();
        this.lastError = null;
      } else {
        this.connected = false;
        this.lastError = safeError(error);
      }
      throw error;
    }
  }

  putServer(guildId: string, profile: PartnerServerInput): Promise<PartnerServerResponse> {
    return this.call((client) => client.putServer(guildId, profile));
  }

  getServer(guildId: string): Promise<PartnerServerResponse> {
    return this.call((client) => client.getServer(guildId));
  }

  deleteServer(guildId: string): Promise<PartnerServerResponse> {
    return this.call((client) => client.deleteServer(guildId));
  }

  lookup(code: string): Promise<PartnerLookupResponse> {
    return this.call((client) => client.lookup(code));
  }

  propose(input: { guild_id: string; code: string; by?: string }): Promise<PartnerRequestResponse> {
    return this.call((client) => client.createRequest(input));
  }

  accept(id: number | string, input: { guild_id: string; by?: string }): Promise<PartnerRequestResponse> {
    return this.call((client) => client.acceptRequest(id, input));
  }

  refuse(id: number | string, input: { guild_id: string; by?: string }): Promise<PartnerRequestResponse> {
    return this.call((client) => client.refuseRequest(id, input));
  }

  cancel(id: number | string, input: { guild_id: string }): Promise<PartnerRequestResponse> {
    return this.call((client) => client.cancelRequest(id, input));
  }

  end(id: number | string, input: { guild_id: string; by?: string }): Promise<PartnerRequestResponse> {
    return this.call((client) => client.endLink(id, input));
  }

  listLinks(guildId: string, status = 'active'): Promise<PartnerLinksResponse> {
    return this.call((client) => client.listLinks(guildId, status));
  }

  getLink(id: number | string, guildId: string): Promise<PartnerLinksResponse> {
    return this.call((client) => client.getLink(id, guildId));
  }

  private async handleEvent(rawEvent: PartnerEvent): Promise<void> {
    const event = sanitizePartnerEvent(rawEvent);
    const guildId = String(event.guild_id ?? '').trim();
    if (!this.shardGuard.shouldHandleGuild(guildId)) {
      this.shardSkippedEvents += 1;
      return;
    }
    if (this.onEvent) await this.onEvent(event);
    const type = String(event.type || 'unknown');
    this.byType[type] = (this.byType[type] ?? 0) + 1;
    this.lastEventAt = eventIso(event);
    this.lastEventType = type;
    const key = linkKey(event.link);
    const link = sanitizePartnerLink(event.link);
    if (type === 'request') {
      if (key && link) this.requests.set(key, { ...link, status: link.status ?? 'pending' });
    } else if (type === 'accepted') {
      if (key) this.requests.delete(key);
      if (key && link) this.links.set(key, { ...link, status: link.status ?? 'active' });
    } else if (type === 'refused' || type === 'cancelled') {
      if (key) this.requests.delete(key);
    } else if (type === 'ended') {
      if (key) this.links.delete(key);
    }
  }

  async pollOnce(): Promise<PartnerPollSummary> {
    const client = this.requireClient();
    if (!this.processor) {
      this.processor = new PartnerEventsProcessor(
        { getEvents: async (input) => {
          const response = await client.getEvents(input);
          this.lastResponseShape = responseShape(response);
          this.lastResponseAt = nowIso();
          return response;
        } },
        this.store,
        (event) => this.handleEvent(event),
      );
    }
    try {
      const summary = await this.processor.pollOnce(this.pollWait);
      this.lastId = summary.lastId;
      this.eventsProcessed += summary.processed;
      this.duplicatesIgnored += summary.duplicates;
      this.connected = true;
      this.lastPollAt = nowIso();
      this.lastSuccessAt = this.lastPollAt;
      this.lastError = null;
      return summary;
    } catch (error) {
      this.connected = false;
      this.lastPollAt = nowIso();
      this.lastError = safeError(error);
      throw error;
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private async runLoop(): Promise<void> {
    while (this.running) {
      try {
        await this.pollOnce();
      } catch {
        if (!this.running) break;
        await this.delay(this.errorBackoffMs);
        continue;
      }
      if (this.running) await this.delay(this.idleDelayMs);
    }
  }

  async start(): Promise<boolean> {
    if (!this.client) return false;
    if (this.running) return true;
    this.running = true;
    try {
      const cursor = Number(await this.store.load());
      if (Number.isFinite(cursor) && cursor > 0) this.lastId = Math.floor(cursor);
    } catch {
      /* le curseur repart de 0 si le stockage est indisponible */
    }
    this.loopPromise = this.runLoop();
    return true;
  }

  stop(): void {
    this.running = false;
    void this.loopPromise;
  }

  status(): PartnersRuntimeStatus {
    const copyLink = (link: PartnerLink): PartnerLink => ({
      ...link,
      ...(link.peer ? { peer: { ...link.peer } } : {}),
    });
    return {
      configured: this.client !== null,
      running: this.running,
      connected: this.connected,
      keyMasked: this.client ? this.keyMasked : null,
      baseUrl: this.baseUrl,
      lastId: this.lastId,
      lastPollAt: this.lastPollAt,
      lastSuccessAt: this.lastSuccessAt,
      lastEventAt: this.lastEventAt,
      lastEventType: this.lastEventType,
      lastError: this.lastError,
      eventsProcessed: this.eventsProcessed,
      duplicatesIgnored: this.duplicatesIgnored,
      shardSkippedEvents: this.shardSkippedEvents,
      byType: { ...this.byType },
      pendingRequests: this.requests.size,
      activeLinks: this.links.size,
      requests: [...this.requests.values()].map(copyLink),
      links: [...this.links.values()].map(copyLink),
      lastResponseShape: this.lastResponseShape ? { ...this.lastResponseShape, keys: [...this.lastResponseShape.keys] } : null,
      lastResponseAt: this.lastResponseAt,
    };
  }
}

export function createVictorHugoPartnersRuntime(options: PartnersRuntimeOptions = {}): VictorHugoPartnersRuntime {
  return new VictorHugoPartnersRuntime(options);
}
