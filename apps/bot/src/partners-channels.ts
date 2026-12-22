import type { Guild } from 'discord.js';
import { prisma } from '@nomite/database';
import type { ShardIsolationGuard } from './sharding';
import { BoundedCache } from './cache-policy';
import {
  neutralizeMassMentions,
  type PartnerEvent,
} from '../../../packages/victor-hugo-partners/src/index';

export type PartnerMentionMode = 'none' | 'here' | 'everyone';

export interface PartnerPublishedMessage {
  channelId: string;
  messageId: string;
}

export interface PartnerChannelSettings {
  salon_annonces: string | null;
  salon_staff: string | null;
  mention: PartnerMentionMode;
  published: Record<string, PartnerPublishedMessage>;
}

export const PARTNER_CHANNEL_SETTINGS_MODULE = '__partenariats__';

export function defaultPartnerChannelSettings(): PartnerChannelSettings {
  return { salon_annonces: null, salon_staff: null, mention: 'none', published: {} };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeSnowflake(value: unknown): string | null {
  const text = typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
  return /^\d{5,25}$/.test(text) ? text : null;
}

function normalizeMention(value: unknown): PartnerMentionMode {
  const mode = String(value ?? '').trim().toLowerCase();
  if (mode === 'here' || mode === 'everyone') return mode;
  return 'none';
}

function normalizePublished(value: unknown): Record<string, PartnerPublishedMessage> {
  const output: Record<string, PartnerPublishedMessage> = {};
  if (!isRecord(value)) return output;
  for (const [key, raw] of Object.entries(value).slice(0, 300)) {
    const cleanKey = String(key ?? '').trim().slice(0, 128);
    if (!cleanKey || !isRecord(raw)) continue;
    const channelId = normalizeSnowflake(raw['channelId']);
    const messageId = normalizeSnowflake(raw['messageId']);
    if (channelId && messageId) output[cleanKey] = { channelId, messageId };
  }
  return output;
}

export function normalizePartnerChannelSettings(raw: unknown): PartnerChannelSettings {
  const row = isRecord(raw) ? raw : {};
  return {
    salon_annonces: normalizeSnowflake(row['salon_annonces'] ?? row['salonAnnonces']),
    salon_staff: normalizeSnowflake(row['salon_staff'] ?? row['salonStaff']),
    mention: normalizeMention(row['mention']),
    published: normalizePublished(row['published']),
  };
}

export interface PartnerChannelSettingsStore {
  load(guildId: string): Promise<PartnerChannelSettings>;
  save(guildId: string, settings: PartnerChannelSettings): Promise<void>;
}

type ModuleSettingsLike = {
  findUnique(args: { where: { guildId_moduleId: { guildId: string; moduleId: string } } }): Promise<{ settings?: unknown } | null>;
  upsert(args: unknown): Promise<unknown>;
};

export function createPrismaPartnerChannelSettingsStore(
  settings: ModuleSettingsLike = prisma.moduleSettings as unknown as ModuleSettingsLike,
): PartnerChannelSettingsStore {
  return {
    async load(guildId: string): Promise<PartnerChannelSettings> {
      try {
        const row = await settings.findUnique({
          where: { guildId_moduleId: { guildId, moduleId: PARTNER_CHANNEL_SETTINGS_MODULE } },
        });
        return normalizePartnerChannelSettings(row?.settings);
      } catch {
        return defaultPartnerChannelSettings();
      }
    },
    async save(guildId: string, value: PartnerChannelSettings): Promise<void> {
      const clean = normalizePartnerChannelSettings(value);
      await settings.upsert({
        where: { guildId_moduleId: { guildId, moduleId: PARTNER_CHANNEL_SETTINGS_MODULE } },
        update: { settings: clean },
        create: { guildId, moduleId: PARTNER_CHANNEL_SETTINGS_MODULE, enabled: true, settings: clean },
      });
    },
  };
}

export class MemoryPartnerChannelSettingsStore implements PartnerChannelSettingsStore {
  private readonly rows: BoundedCache<PartnerChannelSettings>;
  constructor(initial: Record<string, unknown> = {}, options: { name?: string; maxEntries?: number; register?: boolean } = {}) {
    this.rows = new BoundedCache<PartnerChannelSettings>({
      name: options.name ?? 'partners.channels.memory',
      ttlMs: 10 * 60_000,
      maxEntries: options.maxEntries ?? 5000,
      register: options.register,
    });
    for (const [guildId, raw] of Object.entries(initial)) {
      this.rows.set(guildId, normalizePartnerChannelSettings(raw));
    }
  }
  async load(guildId: string): Promise<PartnerChannelSettings> {
    return normalizePartnerChannelSettings(this.rows.get(guildId) ?? defaultPartnerChannelSettings());
  }
  async save(guildId: string, settings: PartnerChannelSettings): Promise<void> {
    this.rows.set(guildId, normalizePartnerChannelSettings(settings));
  }
  peek(guildId: string): PartnerChannelSettings {
    return normalizePartnerChannelSettings(this.rows.get(guildId) ?? defaultPartnerChannelSettings());
  }
}

export async function loadPartnerChannelSettings(
  guildId: string,
  store: PartnerChannelSettingsStore = createPrismaPartnerChannelSettingsStore(),
): Promise<PartnerChannelSettings> {
  return store.load(guildId);
}

export interface PartnerChannelSettingsPatch {
  salon_annonces?: string | null;
  salon_staff?: string | null;
  mention?: PartnerMentionMode;
  published?: Record<string, PartnerPublishedMessage>;
}

export async function updatePartnerChannelSettings(
  guildId: string,
  patch: PartnerChannelSettingsPatch,
  store: PartnerChannelSettingsStore = createPrismaPartnerChannelSettingsStore(),
): Promise<PartnerChannelSettings> {
  const current = await store.load(guildId);
  const next = normalizePartnerChannelSettings({
    ...current,
    ...patch,
    published: patch.published ?? current.published,
  });
  await store.save(guildId, next);
  return next;
}

export function partnerMentionPrefix(mode: PartnerMentionMode): string {
  if (mode === 'here') return '@here';
  if (mode === 'everyone') return '@everyone';
  return '';
}

export function partnerAllowedMentions(mode: PartnerMentionMode): { parse: string[] } {
  return mode === 'none' ? { parse: [] } : { parse: ['everyone'] };
}

function cleanInline(raw: unknown, max: number): string {
  return neutralizeMassMentions(String(raw ?? ''))
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function cleanBlock(raw: unknown, max: number): string {
  // Preserve les sauts de ligne, paragraphes (\n\n), le Markdown, les emojis et les liens.
  return neutralizeMassMentions(String(raw ?? ''))
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .trim()
    .slice(0, max);
}

export interface PartnerEventInfo {
  name: string;
  code: string | null;
  pub: string | null;
  invite: string | null;
  by: string | null;
}

export function partnerEventInfo(event: PartnerEvent): PartnerEventInfo {
  const peer = event.link?.peer ?? null;
  const name = cleanInline(peer?.name ?? event.link?.code ?? '', 100) || 'Serveur partenaire';
  const code = cleanInline(peer?.code ?? event.link?.code ?? '', 24);
  const pub = cleanBlock(peer?.pub ?? '', 900);
  const invite = cleanInline(peer?.invite ?? '', 200);
  const by = cleanInline(event.by ?? '', 80);
  return {
    name,
    code: code || null,
    pub: pub || null,
    invite: invite || null,
    by: by || null,
  };
}

export interface PartnerDiscordEmbedField {
  name: string;
  value: string;
  inline?: boolean;
}

export interface PartnerDiscordMessage {
  content: string;
  embeds: Array<{ title: string; description: string; fields: PartnerDiscordEmbedField[] }>;
  allowedMentions: { parse: string[] };
}

export function buildPartnerAnnouncement(event: PartnerEvent, settings: PartnerChannelSettings): PartnerDiscordMessage {
  const info = partnerEventInfo(event);
  const prefix = partnerMentionPrefix(settings.mention);
  const fields: PartnerDiscordEmbedField[] = [{ name: 'Serveur', value: info.name, inline: true }];
  if (info.code) fields.push({ name: 'Code', value: info.code, inline: true });
  if (info.invite) fields.push({ name: 'Invitation', value: info.invite, inline: false });
  return {
    content: (prefix ? prefix + ' ' : '') + 'Nouveau partenariat : ' + info.name,
    embeds: [
      {
        title: 'Nouveau partenariat',
        description: info.pub || 'Un nouveau serveur partenaire rejoint le réseau.',
        fields,
      },
    ],
    allowedMentions: partnerAllowedMentions(settings.mention),
  };
}

const STAFF_TITLES: Record<string, string> = {
  request: 'Nouvelle demande de partenariat',
  refused: 'Demande de partenariat refusée',
  cancelled: 'Demande de partenariat annulée',
};

export function buildPartnerStaffNotice(event: PartnerEvent): PartnerDiscordMessage | null {
  const type = String(event.type ?? '');
  const title = STAFF_TITLES[type];
  if (!title) return null;
  const info = partnerEventInfo(event);
  const fields: PartnerDiscordEmbedField[] = [{ name: 'Serveur', value: info.name, inline: true }];
  if (info.code) fields.push({ name: 'Code', value: info.code, inline: true });
  if (info.by) fields.push({ name: 'Par', value: info.by, inline: true });
  if (info.invite) fields.push({ name: 'Invitation', value: info.invite, inline: false });
  if (info.pub) fields.push({ name: 'Publicité', value: info.pub, inline: false });
  const summary = [title + ' : ' + info.name + (info.code ? ' · ' + info.code : '')];
  if (info.by) summary.push('Par : ' + info.by);
  return {
    content: summary.join('\n'),
    embeds: [{ title, description: info.pub || 'Un événement de partenariat est arrivé.', fields }],
    allowedMentions: { parse: [] },
  };
}

export interface PartnerEventTransport {
  send(channelId: string, payload: PartnerDiscordMessage): Promise<{ id: string } | null>;
  delete(channelId: string, messageId: string): Promise<boolean>;
}

export function createDiscordPartnerTransport(guild: Guild): PartnerEventTransport {
  const resolve = async (channelId: string): Promise<any> => {
    const cached = guild.channels.cache.get(channelId) as any;
    if (cached) return cached;
    return (await guild.channels.fetch(channelId).catch(() => null)) as any;
  };
  return {
    async send(channelId: string, payload: PartnerDiscordMessage): Promise<{ id: string } | null> {
      const channel = await resolve(channelId);
      if (!channel || !channel.isTextBased?.() || typeof channel.send !== 'function') return null;
      const message = await channel.send(payload).catch(() => null);
      return message?.id ? { id: String(message.id) } : null;
    },
    async delete(channelId: string, messageId: string): Promise<boolean> {
      const channel = await resolve(channelId);
      if (!channel || !channel.isTextBased?.() || !channel.messages?.fetch) return false;
      const message = await channel.messages.fetch(messageId).catch(() => null);
      if (!message) return false;
      await message.delete().catch(() => false);
      return true;
    },
  };
}

export interface PartnerEventProcessResult {
  handled: boolean;
  action: 'announced' | 'removed' | 'staff' | 'ignored';
  channelId?: string | null;
  messageId?: string | null;
  removed?: boolean;
  reason?: string;
}

function partnerLinkKey(event: PartnerEvent): string {
  const id = event.link?.id ?? event.id;
  return id === undefined || id === null ? '' : String(id);
}

export interface ProcessPartnerEventOptions {
  transport: PartnerEventTransport;
  store?: PartnerChannelSettingsStore;
  guard?: ShardIsolationGuard;
}

/** Publie/retire les annonces et notifie le staff selon les salons persistés du serveur. */
export async function processPartnerEvent(
  event: PartnerEvent,
  options: ProcessPartnerEventOptions,
): Promise<PartnerEventProcessResult> {
  const guildId = String(event.guild_id ?? '').trim();
  if (!guildId) return { handled: false, action: 'ignored', reason: 'guild_missing' };
  if (options.guard && !options.guard.shouldHandleGuild(guildId)) {
    return { handled: false, action: 'ignored', reason: 'foreign-shard' };
  }
  const store = options.store ?? createPrismaPartnerChannelSettingsStore();
  let settings: PartnerChannelSettings;
  try {
    settings = await store.load(guildId);
  } catch {
    return { handled: false, action: 'ignored', reason: 'store_error' };
  }
  const type = String(event.type ?? '');
  try {
    if (type === 'accepted') {
      if (!settings.salon_annonces) return { handled: false, action: 'ignored', reason: 'salon_annonces_missing' };
      const payload = buildPartnerAnnouncement(event, settings);
      const sent = await options.transport.send(settings.salon_annonces, payload);
      if (!sent?.id) return { handled: false, action: 'announced', reason: 'send_failed' };
      const key = partnerLinkKey(event);
      if (key) {
        const fresh = await store.load(guildId).catch(() => settings);
        fresh.published[key] = { channelId: settings.salon_annonces, messageId: String(sent.id) };
        await store.save(guildId, fresh).catch(() => undefined);
      }
      return { handled: true, action: 'announced', channelId: settings.salon_annonces, messageId: String(sent.id) };
    }
    if (type === 'ended') {
      const key = partnerLinkKey(event);
      const published = key ? settings.published[key] : undefined;
      if (!published) return { handled: false, action: 'removed', reason: 'no_published_message' };
      const removed = await options.transport.delete(published.channelId, published.messageId).catch(() => false);
      const fresh = await store.load(guildId).catch(() => settings);
      if (fresh.published[key]) {
        delete fresh.published[key];
        await store.save(guildId, fresh).catch(() => undefined);
      }
      return {
        handled: removed,
        action: 'removed',
        channelId: published.channelId,
        messageId: published.messageId,
        removed,
        ...(removed ? {} : { reason: 'delete_failed' }),
      };
    }
    if (type === 'request' || type === 'refused' || type === 'cancelled') {
      if (!settings.salon_staff) return { handled: false, action: 'ignored', reason: 'salon_staff_missing' };
      const payload = buildPartnerStaffNotice(event);
      if (!payload) return { handled: false, action: 'ignored', reason: 'event_ignored' };
      const sent = await options.transport.send(settings.salon_staff, payload);
      return sent?.id
        ? { handled: true, action: 'staff', channelId: settings.salon_staff, messageId: String(sent.id) }
        : { handled: false, action: 'staff', reason: 'send_failed' };
    }
    return { handled: false, action: 'ignored', reason: 'event_ignored' };
  } catch {
    return { handled: false, action: 'ignored', reason: 'event_error' };
  }
}
