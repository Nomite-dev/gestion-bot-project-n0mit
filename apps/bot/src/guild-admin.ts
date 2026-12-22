/**
 * V2-90 - administration des salons et des roles depuis le panneau admin.
 * Actions bornees, controle permission + hierarchie, dry-run, audit et repli
 * propre sans faux succes. Aucun secret n est renvoye ni journalise.
 */
import { PermissionFlagsBits } from 'discord.js';
import { redactSecrets, sanitizeErrorText } from '@nomite/core';

export const GUILD_ADMIN_BASE_PATH = '/api/admin/guild';
export const GUILD_ADMIN_MAX_GUILDS = 40;
export const GUILD_CHANNEL_NAME_MAX = 100;
export const GUILD_CHANNEL_TOPIC_MAX = 1024;
export const GUILD_CHANNEL_TOPIC_PREVIEW_MAX = 160;
export const GUILD_CHANNEL_SLOWMODE_MAX = 21600;
export const GUILD_CHANNEL_LIST_MAX = 200;
export const GUILD_ROLE_NAME_MAX = 100;
export const GUILD_ROLE_POSITION_MAX = 250;
export const GUILD_ROLE_COLOR_MAX = 0xffffff;
export const GUILD_ROLE_LIST_MAX = 100;
export const GUILD_ROLE_PERMISSIONS_MAX = 40;
export const GUILD_ROLE_PERMISSIONS_SHOWN_MAX = 60;
export const GUILD_ADMIN_REASON = 'Modification via panneau admin Nomite';
export const GUILD_ADMIN_AUDIT_ACTIONS = ['admin.guild.channel.update', 'admin.guild.role.create', 'admin.guild.role.update'];

export type GuildAdminAction = 'channel.update' | 'role.create' | 'role.update';

export type GuildAdminErrorCode =
  | 'invalid_input'
  | 'invalid_permission'
  | 'missing_permission'
  | 'hierarchy_forbidden'
  | 'everyone_forbidden'
  | 'managed_role'
  | 'unsupported_channel_type'
  | 'bot_offline'
  | 'guild_not_found'
  | 'channel_not_found'
  | 'role_not_found'
  | 'discord_error'
  | 'no_guilds'
  | 'target_unavailable'
  | 'confirmation_required';

export class GuildAdminError extends Error {
  constructor(public readonly code: GuildAdminErrorCode, message: string, public readonly status: number) {
    super(message);
    this.name = 'GuildAdminError';
  }
}

/** Permissions explicitement pilotables depuis le panneau. Administrator et ManageGuild sont volontairement exclus. */
export const ALLOWED_ROLE_PERMISSIONS: Record<string, bigint> = {
  AddReactions: PermissionFlagsBits.AddReactions,
  AttachFiles: PermissionFlagsBits.AttachFiles,
  BanMembers: PermissionFlagsBits.BanMembers,
  Connect: PermissionFlagsBits.Connect,
  CreatePrivateThreads: PermissionFlagsBits.CreatePrivateThreads,
  CreatePublicThreads: PermissionFlagsBits.CreatePublicThreads,
  DeafenMembers: PermissionFlagsBits.DeafenMembers,
  EmbedLinks: PermissionFlagsBits.EmbedLinks,
  KickMembers: PermissionFlagsBits.KickMembers,
  ManageChannels: PermissionFlagsBits.ManageChannels,
  ManageEvents: PermissionFlagsBits.ManageEvents,
  ManageMessages: PermissionFlagsBits.ManageMessages,
  ManageNicknames: PermissionFlagsBits.ManageNicknames,
  ManageRoles: PermissionFlagsBits.ManageRoles,
  ManageThreads: PermissionFlagsBits.ManageThreads,
  ManageWebhooks: PermissionFlagsBits.ManageWebhooks,
  MentionEveryone: PermissionFlagsBits.MentionEveryone,
  ModerateMembers: PermissionFlagsBits.ModerateMembers,
  MoveMembers: PermissionFlagsBits.MoveMembers,
  MuteMembers: PermissionFlagsBits.MuteMembers,
  ReadMessageHistory: PermissionFlagsBits.ReadMessageHistory,
  RequestToSpeak: PermissionFlagsBits.RequestToSpeak,
  SendMessages: PermissionFlagsBits.SendMessages,
  SendMessagesInThreads: PermissionFlagsBits.SendMessagesInThreads,
  Speak: PermissionFlagsBits.Speak,
  Stream: PermissionFlagsBits.Stream,
  UseApplicationCommands: PermissionFlagsBits.UseApplicationCommands,
  UseExternalEmojis: PermissionFlagsBits.UseExternalEmojis,
  UseExternalStickers: PermissionFlagsBits.UseExternalStickers,
  UseSoundboard: PermissionFlagsBits.UseSoundboard,
  ViewAuditLog: PermissionFlagsBits.ViewAuditLog,
  ViewChannel: PermissionFlagsBits.ViewChannel,
};
export const ALLOWED_ROLE_PERMISSION_NAMES: string[] = Object.keys(ALLOWED_ROLE_PERMISSIONS).sort();
const ALLOWED_ROLE_PERMISSION_MASK: bigint = Object.values(ALLOWED_ROLE_PERMISSIONS).reduce((acc: bigint, bit: bigint) => acc | bit, 0n);

export interface GuildAdminGuildRef {
  botId: string;
  botName: string;
  guildId: string;
  guildName: string;
  memberCount: number;
  canManageChannels: boolean;
  canManageRoles: boolean;
}

export interface GuildChannelItem {
  id: string;
  name: string;
  type: number;
  categoryId: string | null;
  categoryName: string | null;
  position: number;
  topic: string | null;
  slowmode: number;
  nsfw: boolean;
  editable: boolean;
}

export interface GuildChannelListing {
  items: GuildChannelItem[];
  truncated: boolean;
}

export interface GuildRoleItem {
  id: string;
  name: string;
  color: number;
  colorHex: string;
  position: number;
  managed: boolean;
  everyone: boolean;
  hoist: boolean;
  mentionable: boolean;
  permissions: string[];
  editable: boolean;
}

export interface GuildRoleListing {
  items: GuildRoleItem[];
  truncated: boolean;
}

export interface GuildAdminMutation {
  ok: true;
  action: GuildAdminAction;
  dryRun: boolean;
  botId: string;
  guildId: string;
  guildName: string;
  targetId: string;
  targetName: string;
  changedFields: string[];
  before: Record<string, unknown> | null;
  after: Record<string, unknown>;
}

export interface GuildAdminRuntime {
  guildAdminGuilds(): GuildAdminGuildRef[];
  listGuildChannels(botId: string, guildId: string): Promise<GuildChannelListing>;
  listGuildRoles(botId: string, guildId: string): Promise<GuildRoleListing>;
  updateGuildChannel(botId: string, guildId: string, channelId: string, input: Record<string, unknown>, options?: { dryRun?: boolean }): Promise<GuildAdminMutation>;
  createGuildRole(botId: string, guildId: string, input: Record<string, unknown>, options?: { dryRun?: boolean }): Promise<GuildAdminMutation>;
  updateGuildRole(botId: string, guildId: string, roleId: string, input: Record<string, unknown>, options?: { dryRun?: boolean }): Promise<GuildAdminMutation>;
}

export interface GuildAdminPrismaLike {
  auditLog?: {
    create?: (args: { data: Record<string, unknown> }) => Promise<unknown>;
    findMany?: (args: Record<string, unknown>) => Promise<unknown[]>;
  };
}

export function normalizeSnowflake(value: unknown): string | null {
  const raw = String(value ?? '').trim();
  return /^[0-9]{15,21}$/.test(raw) ? raw : null;
}

export function maskId(value: unknown): string {
  const raw = String(value ?? '');
  if (!raw) return '';
  return raw.length > 8 ? raw.slice(0, 3) + '...' + raw.slice(-4) : raw;
}

function cleanSpaces(value: unknown, max = 300): string {
  const raw = typeof value === 'string' ? value : '';
  return redactSecrets(raw).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function hasKey(input: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(input, key) && input[key] !== undefined;
}

export function normalizeChannelName(value: unknown): string {
  const raw = typeof value === 'string' ? value : '';
  const base = redactSecrets(raw)
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/[#\s]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!base) throw new GuildAdminError('invalid_input', 'nom de salon obligatoire', 400);
  if (base.length > GUILD_CHANNEL_NAME_MAX) throw new GuildAdminError('invalid_input', 'nom de salon limite a ' + GUILD_CHANNEL_NAME_MAX + ' caracteres', 400);
  return base;
}

export function normalizeChannelTopic(value: unknown): string {
  const raw = typeof value === 'string' ? value : '';
  const cleaned = redactSecrets(raw.replace(/[\u0000-\u001f\u007f]+/g, ' ')).replace(/\s+/g, ' ').trim();
  if (cleaned.length > GUILD_CHANNEL_TOPIC_MAX) throw new GuildAdminError('invalid_input', 'sujet de salon limite a ' + GUILD_CHANNEL_TOPIC_MAX + ' caracteres', 400);
  return cleaned;
}

export function normalizeSlowmode(value: unknown): number {
  if (typeof value === 'boolean' || value === null || value === undefined || value === '') {
    throw new GuildAdminError('invalid_input', 'slowmode doit etre un entier entre 0 et ' + GUILD_CHANNEL_SLOWMODE_MAX + ' secondes', 400);
  }
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > GUILD_CHANNEL_SLOWMODE_MAX) {
    throw new GuildAdminError('invalid_input', 'slowmode doit etre un entier entre 0 et ' + GUILD_CHANNEL_SLOWMODE_MAX + ' secondes', 400);
  }
  return n;
}

export function normalizeRoleName(value: unknown): string {
  const raw = typeof value === 'string' ? value : '';
  const cleaned = redactSecrets(raw).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) throw new GuildAdminError('invalid_input', 'nom de role obligatoire', 400);
  if (cleaned.length > GUILD_ROLE_NAME_MAX) throw new GuildAdminError('invalid_input', 'nom de role limite a ' + GUILD_ROLE_NAME_MAX + ' caracteres', 400);
  return cleaned;
}

export function normalizeRoleColor(value: unknown): number {
  if (typeof value === 'number') {
    if (!Number.isInteger(value) || value < 0 || value > GUILD_ROLE_COLOR_MAX) throw new GuildAdminError('invalid_input', 'couleur de role invalide (0 a ' + GUILD_ROLE_COLOR_MAX + ')', 400);
    return value;
  }
  if (typeof value === 'string') {
    const s = value.trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{6}$/.test(s)) return parseInt(s, 16);
  }
  throw new GuildAdminError('invalid_input', 'couleur de role invalide (numero 0 a ' + GUILD_ROLE_COLOR_MAX + ' ou hexadecimal #rrggbb)', 400);
}

export function normalizeRolePosition(value: unknown): number {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > GUILD_ROLE_POSITION_MAX) {
    throw new GuildAdminError('invalid_input', 'position de role doit etre un entier entre 0 et ' + GUILD_ROLE_POSITION_MAX, 400);
  }
  return n;
}

export function permissionBitsFromNames(names: string[]): bigint {
  let bits = 0n;
  for (const name of names) {
    const flag = ALLOWED_ROLE_PERMISSIONS[name];
    if (flag !== undefined) bits |= flag;
  }
  return bits;
}

export function allowedPermissionNamesFromBits(bits: bigint): string[] {
  const out: string[] = [];
  for (const name of ALLOWED_ROLE_PERMISSION_NAMES) {
    const flag = ALLOWED_ROLE_PERMISSIONS[name];
    if (flag !== undefined && (bits & flag) === flag) out.push(name);
  }
  return out;
}

export interface NormalizedRolePermissions {
  names: string[];
  bitfield: bigint;
}

export function normalizeRolePermissions(value: unknown): NormalizedRolePermissions {
  if (!Array.isArray(value)) throw new GuildAdminError('invalid_input', 'permissions doit etre une liste explicite de noms', 400);
  if (value.length > GUILD_ROLE_PERMISSIONS_MAX) throw new GuildAdminError('invalid_input', 'au plus ' + GUILD_ROLE_PERMISSIONS_MAX + ' permissions explicites', 400);
  const names: string[] = [];
  let bitfield = 0n;
  for (const entry of value) {
    if (typeof entry !== 'string') throw new GuildAdminError('invalid_permission', 'nom de permission invalide', 400);
    const name = entry.trim();
    const flag = ALLOWED_ROLE_PERMISSIONS[name];
    if (flag === undefined) throw new GuildAdminError('invalid_permission', 'permission non autorisee : ' + cleanSpaces(name, 40), 400);
    if (!names.includes(name)) {
      names.push(name);
      bitfield |= flag;
    }
  }
  names.sort();
  return { names, bitfield };
}

export function roleColorHex(color: number): string {
  const safe = Math.max(0, Math.min(GUILD_ROLE_COLOR_MAX, Math.floor(Number(color) || 0)));
  return '#' + safe.toString(16).padStart(6, '0');
}

function permissionGranted(permissions: any, flag: bigint): boolean {
  try {
    if (!permissions || typeof permissions.has !== 'function') return false;
    return Boolean(permissions.has(flag) || permissions.has(PermissionFlagsBits.Administrator));
  } catch {
    return false;
  }
}

async function resolveBotMember(guild: any): Promise<any> {
  if (guild?.members?.me) return guild.members.me;
  if (typeof guild?.members?.fetchMe === 'function') {
    return await guild.members.fetchMe().catch(() => null);
  }
  return null;
}

async function requireGuildPermission(guild: any, flag: bigint, message: string): Promise<any> {
  const me = await resolveBotMember(guild);
  if (!me) throw new GuildAdminError('bot_offline', 'Membre du bot introuvable sur ce serveur', 409);
  if (!permissionGranted(me.permissions, flag)) throw new GuildAdminError('missing_permission', message, 403);
  return me;
}

function botTopPosition(me: any): number {
  return Number(me?.roles?.highest?.position ?? 0) || 0;
}

function mapDiscordError(err: unknown, fallback: string): GuildAdminError {
  if (err instanceof GuildAdminError) return err;
  const raw = err as any;
  const code = Number(raw?.code ?? raw?.rawError?.code ?? 0);
  const text = String(raw?.message ?? raw ?? '');
  if (code === 50013 || /missing permissions/i.test(text)) return new GuildAdminError('missing_permission', 'Permissions Discord insuffisantes pour cette action', 403);
  if (code === 50001 || /missing access/i.test(text)) return new GuildAdminError('missing_permission', 'Acces Discord insuffisant pour ce serveur', 403);
  if (code === 10003 || /unknown channel/i.test(text)) return new GuildAdminError('channel_not_found', 'Salon introuvable', 404);
  if (code === 10011 || /unknown role/i.test(text)) return new GuildAdminError('role_not_found', 'Role introuvable', 404);
  if (code === 10004 || /unknown guild/i.test(text)) return new GuildAdminError('guild_not_found', 'Serveur introuvable', 404);
  if (code === 50035 || /invalid form body/i.test(text)) return new GuildAdminError('invalid_input', 'Discord a refuse les valeurs envoyees', 400);
  return new GuildAdminError('discord_error', sanitizeErrorText(err) || fallback, 502);
}

function rolePermissionBits(role: any): bigint {
  try {
    const perms = role?.permissions;
    if (typeof perms === 'bigint') return perms;
    if (perms && typeof perms.bitfield === 'bigint') return perms.bitfield;
    if (typeof perms === 'string' && /^[0-9]+$/.test(perms)) return BigInt(perms);
    if (Array.isArray(perms)) return permissionBitsFromNames(perms.filter((x: unknown): x is string => typeof x === 'string'));
    if (perms && typeof perms.has === 'function') {
      let bits = 0n;
      for (const name of ALLOWED_ROLE_PERMISSION_NAMES) {
        const flag = ALLOWED_ROLE_PERMISSIONS[name];
        if (flag !== undefined && perms.has(flag)) bits |= flag;
      }
      return bits;
    }
  } catch {
    return 0n;
  }
  return 0n;
}

function rolePermissionNames(role: any): string[] {
  try {
    const perms = role?.permissions;
    if (Array.isArray(perms)) return perms.filter((x: unknown): x is string => typeof x === 'string').slice(0, GUILD_ROLE_PERMISSIONS_SHOWN_MAX);
    if (perms && typeof perms.toArray === 'function') {
      const list = perms.toArray() as unknown[];
      return list.filter((x: unknown): x is string => typeof x === 'string').slice(0, GUILD_ROLE_PERMISSIONS_SHOWN_MAX);
    }
    return allowedPermissionNamesFromBits(rolePermissionBits(role)).slice(0, GUILD_ROLE_PERMISSIONS_SHOWN_MAX);
  } catch {
    return [];
  }
}

function isTextLikeChannelType(type: number): boolean {
  return type === 0 || type === 5;
}

function isEveryoneRole(guild: any, role: any): boolean {
  return Boolean(role && (role.id === guild?.id || role.name === '@everyone'));
}

export async function listGuildChannelsForPanel(guild: any, limit: number = GUILD_CHANNEL_LIST_MAX): Promise<GuildChannelListing> {
  await requireGuildPermission(guild, PermissionFlagsBits.ManageChannels, 'Permission Gerer les salons requise pour ce bot');
  const cache = guild?.channels?.cache;
  const raw: any[] = cache && typeof cache.values === 'function' ? [...cache.values()] : [];
  const cap = Math.max(1, Math.min(GUILD_CHANNEL_LIST_MAX, Math.floor(Number(limit) || GUILD_CHANNEL_LIST_MAX)));
  const namesById = new Map<string, string>();
  for (const c of raw) if (c && c.id && typeof c.name === 'string') namesById.set(String(c.id), redactSecrets(c.name));
  const sorted = [...raw].sort((a, b) => (Number(a?.position ?? 0) || 0) - (Number(b?.position ?? 0) || 0) || String(a?.name ?? '').localeCompare(String(b?.name ?? '')));
  const truncated = sorted.length > cap;
  const items: GuildChannelItem[] = sorted.slice(0, cap).map((c: any) => {
    const type = Number(c?.type ?? 0) || 0;
    const parentId = c?.parentId ? String(c.parentId) : null;
    const parentName = c?.parent && typeof c.parent.name === 'string' ? redactSecrets(c.parent.name) : parentId ? (namesById.get(parentId) ?? null) : null;
    const topic = typeof c?.topic === 'string' && c.topic ? redactSecrets(c.topic).slice(0, GUILD_CHANNEL_TOPIC_MAX) : null;
    return {
      id: String(c?.id ?? ''),
      name: redactSecrets(String(c?.name ?? 'salon')),
      type,
      categoryId: parentId,
      categoryName: parentName,
      position: Number(c?.position ?? 0) || 0,
      topic,
      slowmode: Math.max(0, Number(c?.rateLimitPerUser ?? 0) || 0),
      nsfw: c?.nsfw === true,
      editable: isTextLikeChannelType(type),
    };
  }).filter((item: GuildChannelItem) => Boolean(item.id));
  return { items, truncated };
}

export async function listGuildRolesForPanel(guild: any, limit: number = GUILD_ROLE_LIST_MAX): Promise<GuildRoleListing> {
  const me = await requireGuildPermission(guild, PermissionFlagsBits.ManageRoles, 'Permission Gerer les roles requise pour ce bot');
  const cache = guild?.roles?.cache;
  const raw: any[] = cache && typeof cache.values === 'function' ? [...cache.values()] : [];
  const cap = Math.max(1, Math.min(GUILD_ROLE_LIST_MAX, Math.floor(Number(limit) || GUILD_ROLE_LIST_MAX)));
  const botPos = botTopPosition(me);
  const sorted = [...raw].sort((a, b) => (Number(b?.position ?? 0) || 0) - (Number(a?.position ?? 0) || 0) || String(a?.name ?? '').localeCompare(String(b?.name ?? '')));
  const truncated = sorted.length > cap;
  const items: GuildRoleItem[] = sorted.slice(0, cap).map((r: any) => {
    const color = Math.max(0, Math.min(GUILD_ROLE_COLOR_MAX, Math.floor(Number(r?.color ?? 0) || 0)));
    const position = Number(r?.position ?? 0) || 0;
    const managed = r?.managed === true;
    const everyone = isEveryoneRole(guild, r);
    return {
      id: String(r?.id ?? ''),
      name: everyone ? '@everyone' : redactSecrets(String(r?.name ?? 'role')),
      color,
      colorHex: roleColorHex(color),
      position,
      managed,
      everyone,
      hoist: r?.hoist === true,
      mentionable: r?.mentionable === true,
      permissions: rolePermissionNames(r),
      editable: !managed && !everyone && position < botPos,
    };
  }).filter((item: GuildRoleItem) => Boolean(item.id));
  return { items, truncated };
}

async function findChannel(guild: any, channelId: string): Promise<any> {
  let channel: any = null;
  try {
    if (guild?.channels?.cache && typeof guild.channels.cache.get === 'function') channel = guild.channels.cache.get(channelId) ?? null;
    if (!channel && typeof guild?.channels?.fetch === 'function') channel = await guild.channels.fetch(channelId).catch(() => null);
  } catch {
    channel = null;
  }
  if (!channel) throw new GuildAdminError('channel_not_found', 'Salon introuvable sur ce serveur', 404);
  return channel;
}

function channelSnapshot(channel: any): Record<string, unknown> {
  const topic = typeof channel?.topic === 'string' ? channel.topic : '';
  return {
    name: String(channel?.name ?? ''),
    topic: redactSecrets(topic).slice(0, GUILD_CHANNEL_TOPIC_MAX),
    slowmode: Math.max(0, Number(channel?.rateLimitPerUser ?? 0) || 0),
  };
}

export async function executeChannelUpdate(
  guild: any,
  channelId: string,
  input: Record<string, unknown>,
  options: { dryRun?: boolean; botId?: string; guildId?: string; guildName?: string } = {},
): Promise<GuildAdminMutation> {
  await requireGuildPermission(guild, PermissionFlagsBits.ManageChannels, 'Permission Gerer les salons requise pour ce bot');
  const channel = await findChannel(guild, channelId);
  const type = Number(channel?.type ?? 0) || 0;
  if (!isTextLikeChannelType(type)) throw new GuildAdminError('unsupported_channel_type', 'Seuls les salons texte et annonces sont modifiables depuis le panneau', 400);
  const before = channelSnapshot(channel);
  const payload: Record<string, unknown> = {};
  const changedFields: string[] = [];
  if (hasKey(input, 'name')) {
    const name = normalizeChannelName(input.name);
    if (name !== before.name) { payload.name = name; changedFields.push('name'); }
  }
  if (hasKey(input, 'topic')) {
    const topic = normalizeChannelTopic(input.topic);
    if (topic !== String(before.topic ?? '')) { payload.topic = topic; changedFields.push('topic'); }
  }
  if (hasKey(input, 'slowmode')) {
    const slowmode = normalizeSlowmode(input.slowmode);
    if (slowmode !== Number(before.slowmode ?? 0)) { payload.rateLimitPerUser = slowmode; changedFields.push('slowmode'); }
  }
  if (!hasKey(input, 'name') && !hasKey(input, 'topic') && !hasKey(input, 'slowmode')) {
    throw new GuildAdminError('invalid_input', 'aucune modification de salon fournie (name, topic ou slowmode)', 400);
  }
  const after: Record<string, unknown> = {
    name: typeof payload.name === 'string' ? payload.name : before.name,
    topic: typeof payload.topic === 'string' ? payload.topic : before.topic,
    slowmode: typeof payload.rateLimitPerUser === 'number' ? payload.rateLimitPerUser : before.slowmode,
  };
  const targetName = String(before.name ?? '');
  const base = {
    ok: true as const,
    action: 'channel.update' as const,
    botId: String(options.botId ?? ''),
    guildId: String(options.guildId ?? guild?.id ?? ''),
    guildName: String(options.guildName ?? guild?.name ?? ''),
    targetId: channelId,
    targetName,
  };
  if (options.dryRun === true) {
    return { ...base, dryRun: true, changedFields, before, after };
  }
  if (changedFields.length === 0) {
    return { ...base, dryRun: false, changedFields, before, after };
  }
  if (typeof channel?.edit !== 'function') throw new GuildAdminError('discord_error', 'Modification du salon indisponible sur ce serveur', 502);
  try {
    await channel.edit(payload, GUILD_ADMIN_REASON);
    return { ...base, dryRun: false, changedFields, before, after };
  } catch (err) {
    throw mapDiscordError(err, 'Modification du salon refusee par Discord');
  }
}

export async function executeRoleCreate(
  guild: any,
  input: Record<string, unknown>,
  options: { dryRun?: boolean; botId?: string; guildId?: string; guildName?: string } = {},
): Promise<GuildAdminMutation> {
  const me = await requireGuildPermission(guild, PermissionFlagsBits.ManageRoles, 'Permission Gerer les roles requise pour ce bot');
  const botPos = botTopPosition(me);
  if (botPos < 1) throw new GuildAdminError('hierarchy_forbidden', 'Le bot n a aucun role lui permettant de creer un role', 403);
  const name = normalizeRoleName(input.name);
  const color = hasKey(input, 'color') ? normalizeRoleColor(input.color) : 0;
  let position: number | undefined;
  if (hasKey(input, 'position')) {
    position = normalizeRolePosition(input.position);
    if (position >= botPos) throw new GuildAdminError('hierarchy_forbidden', 'La position doit rester sous le role le plus haut du bot', 403);
  }
  const requested = hasKey(input, 'permissions') ? normalizeRolePermissions(input.permissions) : { names: [] as string[], bitfield: 0n };
  const after: Record<string, unknown> = {
    name,
    color,
    colorHex: roleColorHex(color),
    position: position === undefined ? null : position,
    permissions: requested.names,
  };
  const changedFields = ['name'].concat(color !== 0 ? ['color'] : []).concat(position !== undefined ? ['position'] : []).concat(requested.names.length ? ['permissions'] : []);
  const base = {
    ok: true as const,
    action: 'role.create' as const,
    botId: String(options.botId ?? ''),
    guildId: String(options.guildId ?? guild?.id ?? ''),
    guildName: String(options.guildName ?? guild?.name ?? ''),
    targetId: '',
    targetName: name,
  };
  if (options.dryRun === true) return { ...base, dryRun: true, changedFields, before: null, after };
  if (typeof guild?.roles?.create !== 'function') throw new GuildAdminError('discord_error', 'Creation de role indisponible sur ce serveur', 502);
  try {
    const createPayload: Record<string, unknown> = { name, color, permissions: requested.bitfield, reason: GUILD_ADMIN_REASON };
    if (position !== undefined) createPayload.position = position;
    const created = await guild.roles.create(createPayload);
    return { ...base, dryRun: false, changedFields, before: null, after, targetId: String(created?.id ?? ''), targetName: String(created?.name ?? name) };
  } catch (err) {
    throw mapDiscordError(err, 'Creation de role refusee par Discord');
  }
}

export async function executeRoleUpdate(
  guild: any,
  roleId: string,
  input: Record<string, unknown>,
  options: { dryRun?: boolean; botId?: string; guildId?: string; guildName?: string } = {},
): Promise<GuildAdminMutation> {
  const me = await requireGuildPermission(guild, PermissionFlagsBits.ManageRoles, 'Permission Gerer les roles requise pour ce bot');
  let role: any = null;
  try {
    if (guild?.roles?.cache && typeof guild.roles.cache.get === 'function') role = guild.roles.cache.get(roleId) ?? null;
    if (!role && typeof guild?.roles?.fetch === 'function') role = await guild.roles.fetch(roleId).catch(() => null);
  } catch {
    role = null;
  }
  if (!role) throw new GuildAdminError('role_not_found', 'Role introuvable sur ce serveur', 404);
  if (isEveryoneRole(guild, role)) throw new GuildAdminError('everyone_forbidden', 'Le role @everyone ne peut pas etre modifie', 403);
  if (role?.managed === true) throw new GuildAdminError('managed_role', 'Ce role est gere par une integration et ne peut pas etre modifie', 403);
  const botPos = botTopPosition(me);
  const currentPosition = Number(role?.position ?? 0) || 0;
  if (currentPosition >= botPos) throw new GuildAdminError('hierarchy_forbidden', 'Ce role est superieur ou egal au role le plus haut du bot', 403);
  const currentBits = rolePermissionBits(role);
  const before: Record<string, unknown> = {
    name: String(role?.name ?? ''),
    color: Number(role?.color ?? 0) || 0,
    colorHex: roleColorHex(Number(role?.color ?? 0) || 0),
    position: currentPosition,
    permissions: allowedPermissionNamesFromBits(currentBits),
    otherPermissions: rolePermissionNames(role).filter((n) => ALLOWED_ROLE_PERMISSIONS[n] === undefined).length,
  };
  const payload: Record<string, unknown> = {};
  const changedFields: string[] = [];
  let nextName = String(before.name ?? '');
  let nextColor = Number(before.color ?? 0);
  let nextPosition = currentPosition;
  let nextBits = currentBits;
  if (hasKey(input, 'name')) {
    nextName = normalizeRoleName(input.name);
    if (nextName !== before.name) { payload.name = nextName; changedFields.push('name'); }
  }
  if (hasKey(input, 'color')) {
    nextColor = normalizeRoleColor(input.color);
    if (nextColor !== Number(before.color ?? 0)) { payload.color = nextColor; changedFields.push('color'); }
  }
  if (hasKey(input, 'position')) {
    nextPosition = normalizeRolePosition(input.position);
    if (nextPosition !== currentPosition) {
      if (nextPosition >= botPos) throw new GuildAdminError('hierarchy_forbidden', 'La position doit rester sous le role le plus haut du bot', 403);
      payload.position = nextPosition;
      changedFields.push('position');
    }
  }
  let nextManagedNames = allowedPermissionNamesFromBits(currentBits);
  if (hasKey(input, 'permissions')) {
    const requested = normalizeRolePermissions(input.permissions);
    nextBits = (currentBits & ~ALLOWED_ROLE_PERMISSION_MASK) | requested.bitfield;
    nextManagedNames = requested.names;
    if (nextBits !== currentBits) { payload.permissions = nextBits; changedFields.push('permissions'); }
  }
  const after: Record<string, unknown> = {
    name: nextName,
    color: nextColor,
    colorHex: roleColorHex(nextColor),
    position: nextPosition,
    permissions: nextManagedNames,
    otherPermissions: Number(before.otherPermissions ?? 0),
  };
  const base = {
    ok: true as const,
    action: 'role.update' as const,
    botId: String(options.botId ?? ''),
    guildId: String(options.guildId ?? guild?.id ?? ''),
    guildName: String(options.guildName ?? guild?.name ?? ''),
    targetId: roleId,
    targetName: String(before.name ?? ''),
  };
  if (!hasKey(input, 'name') && !hasKey(input, 'color') && !hasKey(input, 'position') && !hasKey(input, 'permissions')) {
    throw new GuildAdminError('invalid_input', 'aucune modification de role fournie (name, color, position ou permissions)', 400);
  }
  if (options.dryRun === true) return { ...base, dryRun: true, changedFields, before, after };
  if (changedFields.length === 0) return { ...base, dryRun: false, changedFields, before, after };
  if (typeof role?.edit !== 'function') throw new GuildAdminError('discord_error', 'Modification du role indisponible sur ce serveur', 502);
  try {
    await role.edit(payload, GUILD_ADMIN_REASON);
    return { ...base, dryRun: false, changedFields, before, after };
  } catch (err) {
    throw mapDiscordError(err, 'Modification du role refusee par Discord');
  }
}

function cleanRef(value: unknown, max: number): string {
  return cleanSpaces(value, max);
}

function dedupeGuildRefs(list: GuildAdminGuildRef[]): GuildAdminGuildRef[] {
  const map = new Map<string, GuildAdminGuildRef>();
  for (const item of list) {
    if (!item || !item.guildId || !item.botId) continue;
    if (!map.has(item.guildId)) map.set(item.guildId, item);
  }
  return [...map.values()].sort((a, b) => a.guildName.localeCompare(b.guildName) || a.guildId.localeCompare(b.guildId));
}

function safeGuildRefs(list: GuildAdminGuildRef[]): GuildAdminGuildRef[] {
  return dedupeGuildRefs(list).map((g) => ({
    botId: cleanRef(g.botId, 64),
    botName: cleanRef(g.botName, 100),
    guildId: cleanRef(g.guildId, 32),
    guildName: cleanRef(g.guildName, 120),
    memberCount: Math.max(0, Math.floor(Number(g.memberCount) || 0)),
    canManageChannels: g.canManageChannels === true,
    canManageRoles: g.canManageRoles === true,
  }));
}

function recentAudits(prisma?: GuildAdminPrismaLike): Promise<Array<Record<string, unknown>>> {
  const model = prisma?.auditLog;
  if (!model || typeof model.findMany !== 'function') return Promise.resolve([]);
  return model.findMany({
    where: { action: { in: GUILD_ADMIN_AUDIT_ACTIONS } },
    orderBy: { createdAt: 'desc' },
    take: 20,
  }).then((rows) => (Array.isArray(rows) ? rows : []).map((row: any) => {
    const details = row?.details && typeof row.details === 'object' && !Array.isArray(row.details) ? row.details : {};
    const createdAt = row?.createdAt instanceof Date ? row.createdAt.toISOString() : String(row?.createdAt ?? '');
    const fields = Array.isArray(details.changedFields) ? details.changedFields.filter((x: unknown): x is string => typeof x === 'string').slice(0, 8) : [];
    return {
      at: createdAt,
      actorId: cleanRef(row?.actorId ?? 'panel-admin', 80),
      action: cleanRef(row?.action ?? '', 80),
      targetMasked: maskId(row?.target),
      guildId: cleanRef(details.guildId ?? '', 32),
      guildName: cleanRef(details.guildName ?? '', 120),
      targetName: cleanRef(details.targetName ?? '', 120),
      outcome: cleanRef(details.outcome ?? 'unknown', 30),
      code: details.code ? cleanRef(details.code, 60) : null,
      changedFields: fields,
    };
  })).catch(() => []);
}

async function writeAudit(
  prisma: GuildAdminPrismaLike | undefined,
  actor: string,
  action: GuildAdminAction,
  entry: {
    botId: string;
    guildId: string;
    guildName: string;
    targetId: string;
    targetName: string;
    outcome: string;
    code?: string | null;
    error?: string | null;
    changedFields?: string[];
  },
): Promise<boolean> {
  const model = prisma?.auditLog;
  if (!model || typeof model.create !== 'function') return false;
  const auditAction = action === 'channel.update' ? 'admin.guild.channel.update' : action === 'role.create' ? 'admin.guild.role.create' : 'admin.guild.role.update';
  try {
    await model.create({
      data: {
        actorId: cleanRef(actor, 80) || 'panel-admin',
        action: auditAction,
        target: entry.targetId,
        details: redactSecrets({
          botId: cleanRef(entry.botId, 64),
          guildId: cleanRef(entry.guildId, 32),
          guildName: cleanRef(entry.guildName, 120),
          targetName: cleanRef(entry.targetName, 120),
          outcome: entry.outcome,
          code: entry.code ?? null,
          error: entry.error ? cleanRef(entry.error, 300) : null,
          changedFields: Array.isArray(entry.changedFields) ? entry.changedFields.slice(0, 8).map((x) => cleanRef(x, 40)) : [],
          dryRun: false,
          source: 'panel-admin',
        }),
      },
    });
    return true;
  } catch {
    return false;
  }
}

export interface GuildAdminContext {
  method: string;
  path: string;
  query?: URLSearchParams;
  readBody: () => Promise<Record<string, unknown>>;
  runtime?: GuildAdminRuntime;
  prisma?: GuildAdminPrismaLike;
  actor?: string;
}

function safeResponse(body: Record<string, unknown>): Record<string, unknown> {
  return redactSecrets(body);
}

function errorResponse(err: unknown, fallback: string): { status: number; body: Record<string, unknown> } {
  if (err instanceof GuildAdminError) return { status: err.status, body: { ok: false, code: err.code, error: err.message } };
  return { status: 502, body: { ok: false, code: 'discord_error', error: sanitizeErrorText(err) || fallback } };
}

export async function handleGuildAdminRequest(ctx: GuildAdminContext): Promise<{ status: number; body: Record<string, unknown> } | null> {
  if (ctx.path !== GUILD_ADMIN_BASE_PATH && !ctx.path.startsWith(GUILD_ADMIN_BASE_PATH + '/')) return null;
  const runtime = ctx.runtime;
  if (!runtime) return { status: 503, body: { ok: false, error: 'administration des salons et roles indisponible' } };
  const method = ctx.method.toUpperCase();
  const methodNotAllowed = (): { status: number; body: Record<string, unknown> } => ({ status: 405, body: { ok: false, error: 'methode non autorisee' } });

  if (ctx.path === GUILD_ADMIN_BASE_PATH && method === 'GET') {
    try {
      return {
        status: 200,
        body: safeResponse({
          ok: true,
          guilds: safeGuildRefs(runtime.guildAdminGuilds()),
          permissionNames: ALLOWED_ROLE_PERMISSION_NAMES,
          limits: {
            channelNameMax: GUILD_CHANNEL_NAME_MAX,
            channelTopicMax: GUILD_CHANNEL_TOPIC_MAX,
            slowmodeMax: GUILD_CHANNEL_SLOWMODE_MAX,
            roleNameMax: GUILD_ROLE_NAME_MAX,
            rolePositionMax: GUILD_ROLE_POSITION_MAX,
            roleColorMax: GUILD_ROLE_COLOR_MAX,
          },
          audits: await recentAudits(ctx.prisma),
          at: new Date().toISOString(),
        }),
      };
    } catch (err) {
      return { status: 503, body: { ok: false, error: sanitizeErrorText(err) || 'administration des salons et roles indisponible', code: 'unavailable' } };
    }
  }

  const listingPaths = [GUILD_ADMIN_BASE_PATH + '/channels', GUILD_ADMIN_BASE_PATH + '/roles'];
  if (listingPaths.includes(ctx.path)) {
    if (method !== 'GET') return methodNotAllowed();
    try {
      const allGuilds = safeGuildRefs(runtime.guildAdminGuilds());
      const botId = cleanRef(ctx.query?.get('botId') ?? '', 64);
      const guildId = cleanRef(ctx.query?.get('guildId') ?? '', 32);
      if (!botId || !guildId) return { status: 400, body: { ok: false, code: 'invalid_input', error: 'botId et guildId obligatoires' } };
      const target = allGuilds.find((g) => g.botId === botId && g.guildId === guildId);
      if (!target) return { status: 404, body: { ok: false, code: 'target_unavailable', error: 'bot ou serveur introuvable parmi les serveurs connectes' } };
      const audits = await recentAudits(ctx.prisma);
      if (ctx.path.endsWith('/channels')) {
        const listing = await runtime.listGuildChannels(botId, guildId);
        return { status: 200, body: safeResponse({ ok: true, botId, guildId, guildName: target.guildName, guilds: allGuilds, channels: listing.items, truncated: listing.truncated, permissionNames: ALLOWED_ROLE_PERMISSION_NAMES, audits, at: new Date().toISOString() }) };
      }
      const listing = await runtime.listGuildRoles(botId, guildId);
      return { status: 200, body: safeResponse({ ok: true, botId, guildId, guildName: target.guildName, guilds: allGuilds, roles: listing.items, truncated: listing.truncated, permissionNames: ALLOWED_ROLE_PERMISSION_NAMES, audits, at: new Date().toISOString() }) };
    } catch (err) {
      const out = errorResponse(err, 'lecture des salons et roles impossible');
      return { status: out.status, body: safeResponse(out.body) };
    }
  }

  const postPaths = [GUILD_ADMIN_BASE_PATH + '/channels/update', GUILD_ADMIN_BASE_PATH + '/roles/create', GUILD_ADMIN_BASE_PATH + '/roles/update'];
  if (postPaths.includes(ctx.path)) {
    if (method !== 'POST') return methodNotAllowed();
    let body: Record<string, unknown>;
    try {
      body = await ctx.readBody().catch(() => ({} as Record<string, unknown>));
    } catch {
      body = {};
    }
    const dryRun = body.dryRun === true;
    if (!dryRun && body.confirm !== true) {
      return { status: 400, body: { ok: false, error: 'confirmation explicite requise pour une modification sensible', code: 'confirmation_required' } };
    }
    const botId = cleanRef(body.botId, 64);
    const guildId = cleanRef(body.guildId, 32);
    const allGuilds = safeGuildRefs(runtime.guildAdminGuilds());
    const target = allGuilds.find((g) => g.botId === botId && g.guildId === guildId);
    if (!botId || !guildId) return { status: 400, body: { ok: false, code: 'invalid_input', error: 'botId et guildId obligatoires' } };
    if (!target) return { status: 404, body: { ok: false, code: 'target_unavailable', error: 'bot ou serveur introuvable parmi les serveurs connectes' } };
    const action: GuildAdminAction = ctx.path.endsWith('/channels/update') ? 'channel.update' : ctx.path.endsWith('/roles/create') ? 'role.create' : 'role.update';
    const targetId = action === 'channel.update' ? normalizeSnowflake(body.channelId) : action === 'role.update' ? normalizeSnowflake(body.roleId) : '';
    if (action !== 'role.create' && !targetId) {
      return { status: 400, body: { ok: false, code: 'invalid_input', error: 'identifiant Discord cible invalide (15 a 21 chiffres)' } };
    }
    try {
      let mutation: GuildAdminMutation;
      if (action === 'channel.update') {
        mutation = await runtime.updateGuildChannel(botId, guildId, targetId as string, body, { dryRun });
      } else if (action === 'role.create') {
        mutation = await runtime.createGuildRole(botId, guildId, body, { dryRun });
      } else {
        mutation = await runtime.updateGuildRole(botId, guildId, targetId as string, body, { dryRun });
      }
      let audited = false;
      if (!dryRun) {
        audited = await writeAudit(ctx.prisma, ctx.actor ?? 'panel-admin', action, {
          botId, guildId, guildName: target.guildName, targetId: mutation.targetId, targetName: mutation.targetName,
          outcome: mutation.changedFields.length ? 'succeeded' : 'noop', changedFields: mutation.changedFields,
        });
      }
      return {
        status: 200,
        body: safeResponse({
          ok: true,
          action,
          dryRun,
          botId,
          guildId,
          guildName: target.guildName,
          targetId: mutation.targetId,
          targetIdMasked: maskId(mutation.targetId),
          targetName: mutation.targetName,
          changedFields: mutation.changedFields,
          changed: mutation.changedFields.length > 0,
          before: mutation.before,
          after: mutation.after,
          auditLogged: audited,
        }),
      };
    } catch (err) {
      const out = errorResponse(err, 'modification refusee');
      const code = typeof out.body.code === 'string' ? out.body.code : 'discord_error';
      const message = typeof out.body.error === 'string' ? out.body.error : 'modification refusee';
      let audited = false;
      if (!dryRun) {
        audited = await writeAudit(ctx.prisma, ctx.actor ?? 'panel-admin', action, {
          botId, guildId, guildName: target.guildName, targetId: targetId ?? '', targetName: '', outcome: code === 'missing_permission' || code === 'hierarchy_forbidden' || code === 'everyone_forbidden' || code === 'managed_role' || code === 'invalid_permission' ? 'refused' : 'failed', code, error: message,
        });
      }
      return { status: out.status, body: safeResponse({ ...out.body, action, dryRun, auditLogged: audited }) };
    }
  }

  return { status: 404, body: { ok: false, error: 'route salons et roles inconnue' } };
}
