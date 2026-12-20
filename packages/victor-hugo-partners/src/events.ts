import { sanitizePartnerEvent } from './sanitize';
import type { PartnerEvent, PartnerEventsResponse } from './types';

export interface PartnerCursorStore {
  load(): Promise<number>;
  save(lastId: number): Promise<void>;
}

export class MemoryPartnerCursorStore implements PartnerCursorStore {
  private lastId: number;

  constructor(initial = 0) {
    const value = Number(initial);
    this.lastId = Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  }

  async load(): Promise<number> {
    return this.lastId;
  }

  async save(lastId: number): Promise<void> {
    const value = Number(lastId);
    if (Number.isFinite(value) && value > 0) this.lastId = Math.floor(value);
  }

  peek(): number {
    return this.lastId;
  }
}

export interface PartnerEventsSource {
  getEvents(input: { after: number; wait?: number }): Promise<PartnerEventsResponse>;
}

export type PartnerEventHandler = (event: PartnerEvent) => void | Promise<void>;

export interface PartnerPollSummary {
  after: number;
  lastId: number;
  processed: number;
  duplicates: number;
  total: number;
  responseLastId: number | null;
}

/** Curseur last_id avancé uniquement après traitement complet de chaque événement. */
export class PartnerEventsProcessor {
  constructor(
    private readonly source: PartnerEventsSource,
    private readonly store: PartnerCursorStore,
    private readonly handler: PartnerEventHandler,
  ) {}

  async pollOnce(wait = 25): Promise<PartnerPollSummary> {
    const stored = Number(await this.store.load());
    const before = Number.isFinite(stored) && stored > 0 ? Math.floor(stored) : 0;
    const response = await this.source.getEvents({ after: before, wait });
    const rawEvents = Array.isArray(response.events) ? response.events : [];
    const events = rawEvents
      .map(sanitizePartnerEvent)
      .filter((event) => Number.isFinite(Number(event.id)))
      .sort((a, b) => Number(a.id) - Number(b.id));

    let cursor = before;
    let processed = 0;
    let duplicates = 0;
    for (const event of events) {
      const id = Math.floor(Number(event.id));
      if (id <= cursor) {
        duplicates += 1;
        continue;
      }
      await this.handler(event);
      cursor = id;
      await this.store.save(cursor);
      processed += 1;
    }
    const responseLastId = typeof response.last_id === 'number' && Number.isFinite(response.last_id) ? response.last_id : null;
    return { after: before, lastId: cursor, processed, duplicates, total: events.length, responseLastId };
  }
}
