import { describe, expect, it, vi } from 'vitest';
import type { PartnerEvent } from '../../../packages/victor-hugo-partners/src/index';
import { buildPartnersPanel, type PartnersPanelRuntime } from './partners-command';
import {
  PARTNER_CHANNEL_SETTINGS_MODULE,
  MemoryPartnerChannelSettingsStore,
  buildPartnerAnnouncement,
  buildPartnerStaffNotice,
  createPrismaPartnerChannelSettingsStore,
  defaultPartnerChannelSettings,
  loadPartnerChannelSettings,
  normalizePartnerChannelSettings,
  processPartnerEvent,
  updatePartnerChannelSettings,
  type PartnerDiscordMessage,
  type PartnerEventTransport,
} from './partners-channels';
import { PartnerNoticeGuard, replyPartnerNoticeOnce } from './partners-notices';

const GUILD = '111111111111111111';
const ANNONCES = '222222222222222222';
const STAFF = '333333333333333333';

function runtimeOf(): PartnersPanelRuntime {
  return {
    configured: true,
    lookup: vi.fn(async (code: string) => ({ ok: true, server: { code, name: 'Serveur partenaire', open: true } })),
    getServer: vi.fn(async () => ({
      ok: true,
      code: 'VH-ABC123',
      server: { code: 'VH-ABC123', name: 'Gaming FR', pub: 'Viens @everyone', invite: 'https://discord.gg/gamingfr', open: true, min_members: 100 },
    })),
    putServer: vi.fn(async () => ({ ok: true, code: 'VH-ABC123' })),
    propose: vi.fn(async () => ({ ok: true })),
    listLinks: vi.fn(async () => ({ ok: true, links: [] })),
    status: vi.fn(() => ({
      configured: true,
      running: true,
      connected: true,
      keyMasked: 'vhp_••••••••',
      pendingRequests: 0,
      activeLinks: 1,
      requests: [],
      links: [],
    })),
  };
}

function fieldValue(payload: any, name: string): string | undefined {
  const embed = payload.embeds[0]!.toJSON();
  const fields = (embed.fields ?? []) as Array<{ name?: string; value?: string }>;
  return fields.find((field) => field.name === name)?.value;
}

function componentsOf(payload: any): any[] {
  return payload.components.flatMap((row: any) => (row.toJSON() as any).components ?? []);
}

function memoryTransport(): PartnerEventTransport & { sent: Array<{ channelId: string; payload: PartnerDiscordMessage }>; deleted: Array<{ channelId: string; messageId: string }> } {
  const sent: Array<{ channelId: string; payload: PartnerDiscordMessage }> = [];
  const deleted: Array<{ channelId: string; messageId: string }> = [];
  let seq = 70000;
  return {
    sent,
    deleted,
    async send(channelId, payload) {
      seq += 1;
      sent.push({ channelId, payload });
      return { id: String(seq) };
    },
    async delete(channelId, messageId) {
      deleted.push({ channelId, messageId });
      return true;
    },
  };
}

describe('V2-31 — Partenariats : salons persistés, mention, anti-doublon 429', () => {
  it('normalise les réglages par défaut sans mention forcée', () => {
    expect(normalizePartnerChannelSettings(null)).toEqual({
      salon_annonces: null,
      salon_staff: null,
      mention: 'none',
      published: {},
    });
    const dirty = normalizePartnerChannelSettings({
      salon_annonces: 'abc',
      salon_staff: STAFF,
      mention: 'inconnue',
      published: { ok: { channelId: ANNONCES, messageId: '70001' }, bad: { channelId: 'x' } },
    });
    expect(dirty.salon_annonces).toBeNull();
    expect(dirty.salon_staff).toBe(STAFF);
    expect(dirty.mention).toBe('none');
    expect(dirty.published).toEqual({ ok: { channelId: ANNONCES, messageId: '70001' } });
  });

  it('persiste les salons et la mention séparément par serveur', async () => {
    const store = new MemoryPartnerChannelSettingsStore();
    const g1 = await updatePartnerChannelSettings(GUILD, { salon_annonces: ANNONCES, salon_staff: STAFF, mention: 'here' }, store);
    await updatePartnerChannelSettings('999999999999999999', { salon_annonces: null, mention: 'none' }, store);
    expect(g1).toMatchObject({ salon_annonces: ANNONCES, salon_staff: STAFF, mention: 'here' });
    expect(await loadPartnerChannelSettings(GUILD, store)).toMatchObject({ salon_annonces: ANNONCES, salon_staff: STAFF, mention: 'here' });
    expect(await loadPartnerChannelSettings('999999999999999999', store)).toMatchObject({ salon_annonces: null, salon_staff: null, mention: 'none' });
    expect(await loadPartnerChannelSettings('888888888888888888', store)).toEqual(defaultPartnerChannelSettings());
  });

  it('utilise ModuleSettings par serveur sans migration Prisma', async () => {
    const findUnique = vi.fn(async () => ({ settings: { salon_annonces: ANNONCES, salon_staff: STAFF, mention: 'everyone' } }));
    const upsert = vi.fn(async (args: unknown) => args);
    const store = createPrismaPartnerChannelSettingsStore({ findUnique, upsert } as any);
    const loaded = await store.load(GUILD);
    expect(findUnique).toHaveBeenCalledWith({
      where: { guildId_moduleId: { guildId: GUILD, moduleId: PARTNER_CHANNEL_SETTINGS_MODULE } },
    });
    expect(loaded).toMatchObject({ salon_annonces: ANNONCES, salon_staff: STAFF, mention: 'everyone' });
    await store.save(GUILD, { ...loaded, salon_annonces: null });
    expect(upsert).toHaveBeenCalledTimes(1);
    const args = upsert.mock.calls[0]![0] as any;
    expect(args.where.guildId_moduleId).toEqual({ guildId: GUILD, moduleId: PARTNER_CHANNEL_SETTINGS_MODULE });
    expect(args.update.settings.salon_annonces).toBeNull();
    expect(args.create.enabled).toBe(true);
  });

  it('affiche deux sélecteurs de salons, le choix de mention et un bouton clair pour éditer la fiche', async () => {
    const settings = { salon_annonces: ANNONCES, salon_staff: STAFF, mention: 'here' as const, published: {} };
    const payload = await buildPartnersPanel(runtimeOf(), { guildId: GUILD, args: [], memberCanManage: true, settings });
    expect(fieldValue(payload, 'Salon annonces')).toBe('<#' + ANNONCES + '>');
    expect(fieldValue(payload, 'Salon staff')).toBe('<#' + STAFF + '>');
    expect(fieldValue(payload, 'Mention annonce')).toBe('@here');
    const components = componentsOf(payload);
    const annonces = components.find((component) => component.custom_id === 'partenariat:salon:annonces');
    const staff = components.find((component) => component.custom_id === 'partenariat:salon:staff');
    expect(annonces).toMatchObject({ placeholder: 'Salon des annonces', min_values: 0, max_values: 1 });
    expect(staff).toMatchObject({ placeholder: 'Salon du staff', min_values: 0, max_values: 1 });
    expect(annonces?.disabled).not.toBe(true);
    const mention = components.find((component) => component.custom_id === 'partenariat:mention');
    expect(mention.options.map((option: any) => option.value)).toEqual(['none', 'here', 'everyone']);
    expect(mention.options.find((option: any) => option.value === 'here')?.default).toBe(true);
    expect(components.find((component) => component.custom_id === 'partenariat:modifier')).toBeUndefined();
    const action = components.find((component) => component.custom_id === 'partenariat:action');
    const modifier = action.options.find((option: any) => option.value === 'modifier');
    expect(modifier?.label).toBe('Modifier la fiche');
    expect(modifier?.disabled).not.toBe(true);
  });

  it('affiche aucune mention par défaut et désactive les réglages sans permission', async () => {
    const payload = await buildPartnersPanel(runtimeOf(), { guildId: GUILD, args: [], memberCanManage: false, settings: null });
    expect(fieldValue(payload, 'Salon annonces')).toBe('Non configuré');
    expect(fieldValue(payload, 'Mention annonce')).toBe('Aucune');
    const components = componentsOf(payload);
    const mention = components.find((component) => component.custom_id === 'partenariat:mention');
    expect(mention.options.find((option: any) => option.value === 'none')?.default).toBe(true);
    expect(components.find((component) => component.custom_id === 'partenariat:salon:annonces')?.disabled).toBe(true);
    const action = components.find((component) => component.custom_id === 'partenariat:action');
    expect(action.options.find((option: any) => option.value === 'modifier')).toBeUndefined();
    expect(components.find((component) => component.custom_id === 'partenariat:modifier')).toBeUndefined();
  });

  it('publie automatiquement accepted dans salon_annonces avec neutralisation, puis retire sur ended', async () => {
    const store = new MemoryPartnerChannelSettingsStore({
      [GUILD]: { salon_annonces: ANNONCES, salon_staff: STAFF, mention: 'none' },
    });
    const transport = memoryTransport();
    const accepted: PartnerEvent = {
      id: 10,
      type: 'accepted',
      guild_id: GUILD,
      link: {
        id: 42,
        status: 'active',
        code: 'VH-ABC123',
        peer: { code: 'VH-ABC123', name: 'Gaming @everyone', pub: 'Venez @everyone et @here', invite: 'https://discord.gg/gamingfr' },
      },
    };
    const result = await processPartnerEvent(accepted, { transport, store });
    expect(result).toMatchObject({ handled: true, action: 'announced', channelId: ANNONCES, messageId: '70001' });
    expect(transport.sent).toHaveLength(1);
    const message = transport.sent[0]!;
    expect(message.channelId).toBe(ANNONCES);
    expect(message.payload.content).toBe('Nouveau partenariat : Gaming @\u200beveryone');
    expect(message.payload.content).not.toContain('@everyone');
    expect(message.payload.embeds[0]!.description).toContain('@\u200beveryone');
    expect(message.payload.embeds[0]!.description).toContain('@\u200bhere');
    expect(message.payload.allowedMentions).toEqual({ parse: [] });
    expect(store.peek(GUILD).published['42']).toEqual({ channelId: ANNONCES, messageId: '70001' });

    const ended: PartnerEvent = { id: 11, type: 'ended', guild_id: GUILD, link: { id: 42, status: 'ended' } };
    const removal = await processPartnerEvent(ended, { transport, store });
    expect(removal).toMatchObject({ handled: true, action: 'removed', channelId: ANNONCES, messageId: '70001', removed: true });
    expect(transport.deleted).toEqual([{ channelId: ANNONCES, messageId: '70001' }]);
    expect(store.peek(GUILD).published['42']).toBeUndefined();
  });

  it('applique la mention choisie sans jamais forcer @everyone par défaut', () => {
    const event: PartnerEvent = {
      id: 12,
      type: 'accepted',
      guild_id: GUILD,
      link: { id: 43, peer: { name: 'Gaming FR', pub: 'Venez @everyone' } },
    };
    const byDefault = buildPartnerAnnouncement(event, defaultPartnerChannelSettings());
    expect(byDefault.content).not.toContain('@everyone');
    expect(byDefault.content).not.toContain('@here');
    expect(byDefault.allowedMentions).toEqual({ parse: [] });
    const here = buildPartnerAnnouncement(event, { ...defaultPartnerChannelSettings(), mention: 'here' });
    expect(here.content.startsWith('@here ')).toBe(true);
    expect(here.allowedMentions).toEqual({ parse: ['everyone'] });
    const explicit = buildPartnerAnnouncement(event, { ...defaultPartnerChannelSettings(), mention: 'everyone' });
    expect(explicit.content.startsWith('@everyone ')).toBe(true);
    expect((explicit.content.match(/@everyone/g) ?? []).length).toBe(1);
    expect(explicit.embeds[0]!.description).toContain('@\u200beveryone');
    expect(explicit.embeds[0]!.description).not.toContain('@everyone');
    expect(explicit.allowedMentions).toEqual({ parse: ['everyone'] });
  });

  it('notifie salon_staff pour request, refused et cancelled', async () => {
    const store = new MemoryPartnerChannelSettingsStore({
      [GUILD]: { salon_annonces: ANNONCES, salon_staff: STAFF, mention: 'none' },
    });
    const transport = memoryTransport();
    for (const [index, type] of ['request', 'refused', 'cancelled'].entries()) {
      const event: PartnerEvent = {
        id: 20 + index,
        type,
        guild_id: GUILD,
        by: 'staff@everyone',
        link: { id: 50 + index, code: 'VH-ABC123', peer: { name: 'Gaming FR', pub: 'Venez @here', code: 'VH-ABC123' } },
      };
      const result = await processPartnerEvent(event, { transport, store });
      expect(result).toMatchObject({ handled: true, action: 'staff', channelId: STAFF });
    }
    expect(transport.sent).toHaveLength(3);
    for (const item of transport.sent) {
      expect(item.channelId).toBe(STAFF);
      expect(item.payload.allowedMentions).toEqual({ parse: [] });
      expect(item.payload.content).not.toContain('@everyone');
      expect(item.payload.content).not.toContain('@here');
      expect(item.payload.embeds[0]!.description).not.toContain('@here');
    }
    expect(buildPartnerStaffNotice({ id: 99, type: 'accepted', guild_id: GUILD })).toBeNull();
  });

  it('ignore proprement les événements sans salon configuré et ne lève jamais', async () => {
    const transport = memoryTransport();
    const store = new MemoryPartnerChannelSettingsStore();
    const accepted: PartnerEvent = { id: 30, type: 'accepted', guild_id: GUILD, link: { id: 60, peer: { name: 'Gaming FR' } } };
    expect(await processPartnerEvent(accepted, { transport, store })).toEqual({ handled: false, action: 'ignored', reason: 'salon_annonces_missing' });
    const request: PartnerEvent = { id: 31, type: 'request', guild_id: GUILD, link: { id: 61, peer: { name: 'Gaming FR' } } };
    expect(await processPartnerEvent(request, { transport, store })).toEqual({ handled: false, action: 'ignored', reason: 'salon_staff_missing' });
    expect(transport.sent).toHaveLength(0);
    const failing: PartnerEventTransport = {
      send: vi.fn(async () => { throw new Error('boom'); }),
      delete: vi.fn(async () => false),
    };
    const configured = new MemoryPartnerChannelSettingsStore({ [GUILD]: { salon_annonces: ANNONCES } });
    expect(await processPartnerEvent(accepted, { transport: failing, store: configured })).toEqual({ handled: false, action: 'ignored', reason: 'event_error' });
  });

  it('déduplique les éphémères 429 répétés pour le même membre', async () => {
    let now = 1000;
    const guard = new PartnerNoticeGuard({ windowMs: 5000, now: () => now });
    expect(guard.shouldSend('g:u', 'Cooldown API (429) : réessaie dans 42 s.')).toBe(true);
    now += 1000;
    expect(guard.shouldSend('g:u', 'Cooldown API (429) : réessaie dans 41 s.')).toBe(false);
    expect(guard.shouldSend('g:u2', 'Cooldown API (429) : réessaie dans 41 s.')).toBe(true);
    expect(guard.shouldSend('g:u', 'Permission Gérer le serveur requise.')).toBe(true);
    now += 5000;
    expect(guard.shouldSend('g:u', 'Cooldown API (429) : réessaie dans 36 s.')).toBe(true);

    const reply = vi.fn(async (_payload: { content: string; ephemeral: boolean }) => undefined);
    const deferUpdate = vi.fn(async () => undefined);
    const interaction = { id: 'i1', guildId: 'g', user: { id: 'u' }, replied: false, deferred: false, reply, deferUpdate };
    const secondGuard = new PartnerNoticeGuard({ windowMs: 5000, now: () => 9000 });
    expect(await replyPartnerNoticeOnce(interaction, 'Cooldown API (429) : réessaie dans 42 s.', { guard: secondGuard })).toBe(true);
    expect(await replyPartnerNoticeOnce(interaction, 'Cooldown API (429) : réessaie dans 41 s.', { guard: secondGuard })).toBe(false);
    expect(reply).toHaveBeenCalledTimes(1);
    expect(reply.mock.calls[0]![0]).toEqual({ content: 'Cooldown API (429) : réessaie dans 42 s.', ephemeral: true });
    expect(deferUpdate).toHaveBeenCalledTimes(1);
  });
});
