import { describe, expect, it, vi } from 'vitest';
import { MemoryPartnerCursorStore } from '../../../packages/victor-hugo-partners/src/index';
import type { PartnerEvent } from '../../../packages/victor-hugo-partners/src/index';
import {
  createVictorHugoPartnersRuntime,
  type PartnersClientLike,
} from './partners-vh-runtime';

const KEY = ['vhp', 'test', 'runtime', 'key'].join('_');
const GUILD = '333333333333333333';

function fakeClient(overrides: Partial<PartnersClientLike> = {}): PartnersClientLike {
  return {
    putServer: vi.fn(async () => ({ ok: true, code: 'VH-7K3Q9P' })),
    getServer: vi.fn(async () => ({ ok: true })),
    deleteServer: vi.fn(async () => ({ ok: true })),
    lookup: vi.fn(async () => ({ ok: true })),
    createRequest: vi.fn(async () => ({ ok: true })),
    acceptRequest: vi.fn(async () => ({ ok: true })),
    refuseRequest: vi.fn(async () => ({ ok: true })),
    cancelRequest: vi.fn(async () => ({ ok: true })),
    endLink: vi.fn(async () => ({ ok: true })),
    listLinks: vi.fn(async () => ({ ok: true, links: [] })),
    getLink: vi.fn(async () => ({ ok: true })),
    getEvents: vi.fn(async () => ({ ok: true, last_id: 0, events: [] })),
    ...overrides,
  };
}

function event(id: number, type: PartnerEvent['type'], linkId: number, pub = 'Annonce @everyone'): PartnerEvent {
  return {
    id,
    type,
    guild_id: GUILD,
    ts: 1797700100 + id,
    link: { id: linkId, status: type === 'accepted' ? 'active' : 'pending', direction: 'in', peer: { code: 'VH-8HHWMJ', name: 'Academie', pub } },
  };
}

describe('Partenariats Victor Hugo - runtime opt-in', () => {
  it('reste inactif sans cle, sans erreur et sans curseur expose', async () => {
    const runtime = createVictorHugoPartnersRuntime({ apiKey: '', store: new MemoryPartnerCursorStore() });
    const status = runtime.status();
    expect(status.configured).toBe(false);
    expect(status.running).toBe(false);
    expect(status.keyMasked).toBeNull();
    expect(await runtime.start()).toBe(false);
    await expect(runtime.pollOnce()).rejects.toMatchObject({ code: 'not_configured' });
  });

  it('configure le client par env et masque la cle dans tout l etat', () => {
    const runtime = createVictorHugoPartnersRuntime({ apiKey: KEY, store: new MemoryPartnerCursorStore(), baseUrl: 'https://api.example.test' });
    const status = runtime.status();
    expect(status.configured).toBe(true);
    expect(status.keyMasked).toBe('vhp_••••••••');
    expect(status.baseUrl).toBe('https://api.example.test');
    expect(JSON.stringify(status)).not.toContain(KEY);
  });

  it('traite les cinq types d evenements, neutralise link.peer.pub et ignore les rejeux', async () => {
    const events: PartnerEvent[] = [
      event(11, 'request', 1),
      event(12, 'accepted', 1, 'Rejoignez @everyone et @here'),
      event(13, 'request', 2),
      event(14, 'refused', 2),
      event(15, 'request', 3),
      event(16, 'cancelled', 3),
      event(17, 'request', 4),
      event(18, 'accepted', 4),
      event(19, 'ended', 4),
    ];
    const calls: Array<{ after?: number; wait?: number }> = [];
    const client = fakeClient({
      getEvents: vi.fn(async (input) => {
        calls.push(input ?? {});
        return { ok: true, last_id: 19, events };
      }),
    });
    const store = new MemoryPartnerCursorStore(10);
    const runtime = createVictorHugoPartnersRuntime({ client, keyMasked: 'vhp_••••••••', store, pollWait: 0 });
    const first = await runtime.pollOnce();
    expect(first).toMatchObject({ after: 10, lastId: 19, processed: 9, duplicates: 0 });
    expect(store.peek()).toBe(19);
    const status = runtime.status();
    expect(status.connected).toBe(true);
    expect(status.lastId).toBe(19);
    expect(status.eventsProcessed).toBe(9);
    expect(status.byType).toMatchObject({ request: 4, accepted: 2, refused: 1, cancelled: 1, ended: 1 });
    expect(status.pendingRequests).toBe(0);
    expect(status.activeLinks).toBe(1);
    expect(status.links[0]?.id).toBe(1);
    const pub = status.links[0]?.peer?.pub ?? '';
    expect(pub).not.toContain('@everyone');
    expect(pub).not.toContain('@here');
    expect(pub).toContain('@\u200beveryone');
    expect(status.lastEventType).toBe('ended');
    const second = await runtime.pollOnce();
    expect(second).toMatchObject({ after: 19, lastId: 19, processed: 0, duplicates: 9 });
    expect(runtime.status().eventsProcessed).toBe(9);
    expect(runtime.status().duplicatesIgnored).toBe(9);
    expect(calls.map((call) => call.after)).toEqual([10, 19]);
  });

  it('expose les operations fiche, demandes et liens avec suivi de connexion', async () => {
    const client = fakeClient();
    const runtime = createVictorHugoPartnersRuntime({ client, keyMasked: 'vhp_••••••••', store: new MemoryPartnerCursorStore() });
    await runtime.putServer(GUILD, { name: 'Gaming FR', members: 1240, invite: 'https://discord.gg/gamingfr' });
    await runtime.propose({ guild_id: GUILD, code: 'VH-8HHWMJ', by: 'Lucas' });
    await runtime.accept(42, { guild_id: GUILD, by: 'Evan' });
    await runtime.refuse(43, { guild_id: GUILD, by: 'Evan' });
    await runtime.cancel(44, { guild_id: GUILD });
    await runtime.end(45, { guild_id: GUILD, by: 'Lucas' });
    await runtime.listLinks(GUILD);
    expect(client.putServer).toHaveBeenCalledWith(GUILD, { name: 'Gaming FR', members: 1240, invite: 'https://discord.gg/gamingfr' });
    expect(client.createRequest).toHaveBeenCalledWith({ guild_id: GUILD, code: 'VH-8HHWMJ', by: 'Lucas' });
    expect(client.acceptRequest).toHaveBeenCalledWith(42, { guild_id: GUILD, by: 'Evan' });
    expect(client.refuseRequest).toHaveBeenCalledWith(43, { guild_id: GUILD, by: 'Evan' });
    expect(client.cancelRequest).toHaveBeenCalledWith(44, { guild_id: GUILD });
    expect(client.endLink).toHaveBeenCalledWith(45, { guild_id: GUILD, by: 'Lucas' });
    expect(client.listLinks).toHaveBeenCalledWith(GUILD, 'active');
    expect(runtime.status().connected).toBe(true);
  });
});
