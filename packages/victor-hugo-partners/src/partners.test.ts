import { describe, expect, it } from 'vitest';
import {
  MemoryPartnerCursorStore,
  PartnerEventsProcessor,
  VhPartnerApiError,
  VictorHugoPartnersClient,
  maskPartnerKey,
  neutralizeMassMentions,
  type FetchLike,
  type FetchLikeResponse,
  type PartnerEvent,
} from './index';

const KEY = ['vhp', 'test', 'local', 'key'].join('_');
const GUILD = '333333333333333333';

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): FetchLikeResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    async text() {
      return JSON.stringify(body);
    },
  };
}

function captureClient(fetchImpl: FetchLike, timeoutMs = 1000): { client: VictorHugoPartnersClient; calls: Array<{ url: string; init?: Parameters<FetchLike>[1] }> } {
  const calls: Array<{ url: string; init?: Parameters<FetchLike>[1] }> = [];
  const wrapped: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return fetchImpl(url, init);
  };
  return { client: new VictorHugoPartnersClient({ apiKey: KEY, baseUrl: 'https://api.example.test', timeoutMs, fetchImpl: wrapped }), calls };
}

describe('Partenariats Victor Hugo - mentions et masquage', () => {
  it('neutralise @everyone et @here sans toucher au texte normal', () => {
    expect(neutralizeMassMentions('Salut @everyone et @here et @EVERYONE')).toBe('Salut @\u200beveryone et @\u200bhere et @\u200bEVERYONE');
    expect(neutralizeMassMentions('@everyone2 reste intact')).toBe('@everyone2 reste intact');
  });

  it('masque toujours la cle et ne la recopie jamais dans une erreur de configuration', () => {
    expect(maskPartnerKey(KEY)).toBe('vhp_••••••••');
    expect(maskPartnerKey('autre-secret')).toBe('••••••••');
    let message = '';
    try {
      new VictorHugoPartnersClient({ apiKey: 'secret_sans_prefixe', fetchImpl: async () => jsonResponse(200, { ok: true }) });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('invalide');
    expect(message).not.toContain('secret_sans_prefixe');
  });
});

describe('Partenariats Victor Hugo - client HTTP', () => {
  it('appelle PUT /v1/partners/servers/{guild_id} avec Bearer et un corps JSON', async () => {
    const { client, calls } = captureClient(async () => jsonResponse(200, { ok: true, code: 'VH-7K3Q9P' }));
    await client.putServer(GUILD, { name: 'Gaming FR', members: 1240, pub: 'Tournois', invite: 'https://discord.gg/gamingfr' });
    const call = calls[0]!;
    expect(call.url).toBe('https://api.example.test/v1/partners/servers/' + GUILD);
    expect(call.init?.method).toBe('PUT');
    expect(call.init?.headers?.Authorization).toBe('Bearer ' + KEY);
    expect(call.init?.headers?.['Content-Type']).toBe('application/json');
    expect(JSON.parse(call.init?.body ?? '{}')).toMatchObject({ name: 'Gaming FR', members: 1240, invite: 'https://discord.gg/gamingfr' });
    expect(client.apiKeyMasked).toBe('vhp_••••••••');
    expect(JSON.stringify(client.apiKeyMasked)).not.toContain(KEY);
  });

  it('respecte les routes lookup, cancel et events du cahier d API', async () => {
    const { client, calls } = captureClient(async () => jsonResponse(200, { ok: true, last_id: 57, events: [] }));
    await client.lookup('vh-8hhwmj');
    await client.cancelRequest(42, { guild_id: GUILD });
    await client.getEvents({ after: 12, wait: 25 });
    expect(calls[0]!.url).toBe('https://api.example.test/v1/partners/lookup/VH-8HHWMJ');
    expect(calls[1]!.url).toBe('https://api.example.test/v1/partners/requests/42/cancel');
    expect(calls[1]!.init?.method).toBe('POST');
    expect(calls[2]!.url).toContain('/v1/partners/events?');
    expect(calls[2]!.url).toContain('after=12');
    expect(calls[2]!.url).toContain('wait=25');
  });

  it('remonte une erreur 429 propre et masque la cle si le message la contient', async () => {
    const { client } = captureClient(async () => jsonResponse(429, { ok: false, error: 'Trop de requetes pour ' + KEY }, { 'retry-after': '12' }));
    let caught: unknown = null;
    try {
      await client.getServer(GUILD);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(VhPartnerApiError);
    const apiError = caught as VhPartnerApiError;
    expect(apiError.status).toBe(429);
    expect(apiError.code).toBe('rate_limited');
    expect(apiError.retryAfterSec).toBe(12);
    expect(apiError.message).toContain('[REDACTED]');
    expect(apiError.message).not.toContain(KEY);
  });

  it('convertit un depassement de delai en erreur timeout sans fuite de cle', async () => {
    const hang: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    const client = new VictorHugoPartnersClient({ apiKey: KEY, fetchImpl: hang, timeoutMs: 20 });
    await expect(client.getServer(GUILD)).rejects.toMatchObject({ status: 0, code: 'timeout' });
  });

  it('neutralise link.peer.pub dans les evenements renvoyes par le client', async () => {
    const { client } = captureClient(async () =>
      jsonResponse(200, {
        ok: true,
        last_id: 57,
        events: [
          {
            id: 57,
            type: 'accepted',
            guild_id: GUILD,
            link: { id: 42, status: 'active', peer: { code: 'VH-8HHWMJ', name: 'Academie', pub: 'Venez @everyone et @here' } },
          },
        ],
      }),
    );
    const result = await client.getEvents({ after: 56, wait: 0 });
    const pub = result.events?.[0]?.link?.peer?.pub ?? '';
    expect(pub).not.toContain('@everyone');
    expect(pub).not.toContain('@here');
    expect(pub).toContain('@\u200beveryone');
    expect(pub).toContain('@\u200bhere');
  });
});

describe('Partenariats Victor Hugo - curseur last_id', () => {
  const event = (id: number, type: PartnerEvent['type']): PartnerEvent => ({
    id,
    type,
    guild_id: GUILD,
    link: { id, status: type === 'accepted' ? 'active' : 'pending', peer: { pub: 'Texte @everyone' } },
    ts: 1797700100,
  });

  it('avance le curseur par evenement, ignore les doublons et reste idempotent au redemarrage', async () => {
    const store = new MemoryPartnerCursorStore(4);
    const calls: Array<{ after: number; wait?: number }> = [];
    const source = {
      async getEvents(input: { after: number; wait?: number }) {
        calls.push(input);
        return { ok: true, last_id: 6, events: [event(5, 'request'), event(6, 'accepted'), event(6, 'accepted')] };
      },
    };
    const seen: number[] = [];
    const processor = new PartnerEventsProcessor(source, store, (item) => {
      seen.push(item.id);
    });
    const first = await processor.pollOnce(5);
    expect(first).toMatchObject({ after: 4, lastId: 6, processed: 2, duplicates: 1 });
    expect(store.peek()).toBe(6);
    expect(seen).toEqual([5, 6]);
    const second = await processor.pollOnce(5);
    expect(second).toMatchObject({ after: 6, processed: 0, duplicates: 3 });
    expect(calls[0]!.after).toBe(4);
    expect(calls[1]!.after).toBe(6);
  });

  it('ne fait pas avancer le curseur si le traitement d un evenement echoue', async () => {
    const store = new MemoryPartnerCursorStore(7);
    const source = {
      async getEvents() {
        return { ok: true, last_id: 9, events: [event(8, 'cancelled'), event(9, 'ended')] };
      },
    };
    const processor = new PartnerEventsProcessor(source, store, (item) => {
      if (item.id === 9) throw new Error('boom');
    });
    await expect(processor.pollOnce(0)).rejects.toThrow('boom');
    expect(store.peek()).toBe(8);
  });
});
