import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PermissionFlagsBits } from 'discord.js';
import type { BotRunner } from './bots';

const db = vi.hoisted(() => {
  const auditCreates: any[] = [];
  const auditRows: any[] = [];
  const table = {
    findMany: vi.fn(async (args: any) => {
      if (args && args.where && args.where.action && Array.isArray(args.where.action.in)) return auditRows;
      return [];
    }),
    findUnique: vi.fn(async () => null),
    findFirst: vi.fn(async () => null),
    create: vi.fn(async (args: any) => { auditCreates.push(args); return {}; }),
    upsert: vi.fn(async () => ({})),
    update: vi.fn(async () => ({})),
    delete: vi.fn(async () => true),
    deleteMany: vi.fn(async () => ({ count: 0 })),
    count: vi.fn(async () => 0),
  };
  return { table, auditCreates, auditRows };
});

vi.mock('@nomite/database', () => ({ prisma: new Proxy({}, { get: () => db.table }), sanctionEvents: { on: () => {} } }));

import { GUILD_ADMIN_PANEL_JS } from './guild-admin-panel';
import {
  ALLOWED_ROLE_PERMISSIONS,
  ALLOWED_ROLE_PERMISSION_NAMES,
  allowedPermissionNamesFromBits,
  executeChannelUpdate,
  executeRoleCreate,
  executeRoleUpdate,
  handleGuildAdminRequest,
  listGuildChannelsForPanel,
  listGuildRolesForPanel,
  normalizeChannelName,
  normalizeChannelTopic,
  normalizeRoleColor,
  normalizeRoleName,
  normalizeRolePermissions,
  normalizeRolePosition,
  normalizeSlowmode,
  permissionBitsFromNames,
  type GuildAdminGuildRef,
  type GuildAdminRuntime,
} from './guild-admin';
import { startServer } from './http';
import { resetCacheRegistryForTests } from './cache-policy';
import { CHANGELOG, VERSION } from './changelog';
import { REGISTRY, SLASH_JSON } from './commands';
import { planSlashSync } from './slash-sync';

const ADMIN = 'admin-token-v290-test';
const GUILD_A = '100000000000000001';
const GUILD_B = '100000000000000002';
const GUILD_C = '100000000000000003';
const BOT_A = '800000000000000001';
const BOT_B = '800000000000000002';
const BOT_C = '800000000000000003';
const OWNER = '900000000000000001';
const BOT_USER = '999999999999999999';
const CAT_ID = '700000000000000001';
const CH_TEXT = '700000000000000002';
const CH_VOICE = '700000000000000003';
const R_TOP = '600000000000000001';
const R_MEMBER = '600000000000000002';
const R_MANAGED = '600000000000000003';
const R_CREATED = '600000000000000009';
const servers: Server[] = [];

const auditWrites = () => db.auditCreates.filter((c) => c.data && typeof c.data.action === 'string' && c.data.action.startsWith('admin.guild.'));
const ROOT = process.cwd();
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');

beforeEach(() => {
  resetCacheRegistryForTests();
  db.auditCreates.length = 0;
  db.auditRows.length = 0;
});
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
  vi.restoreAllMocks();
});

function fakePermissions(names: string[], extraBits = 0n) {
  let bits = extraBits;
  for (const n of names) bits |= ALLOWED_ROLE_PERMISSIONS[n] ?? 0n;
  return {
    bitfield: bits,
    has: (flag: bigint) => (bits & flag) === flag,
    toArray: () => Object.keys(ALLOWED_ROLE_PERMISSIONS).filter((n) => ((ALLOWED_ROLE_PERMISSIONS[n] ?? 0n) & bits) === (ALLOWED_ROLE_PERMISSIONS[n] ?? 0n)),
  };
}

function makeGuild(input: {
  id: string;
  name: string;
  canChannels?: boolean;
  canRoles?: boolean;
  botPos?: number;
}) {
  const channelEdit = vi.fn(async (payload: any) => ({ id: CH_TEXT, ...payload }));
  const roleEdit = vi.fn(async (payload: any) => ({ id: R_MEMBER, ...payload }));
  const roleCreate = vi.fn(async (opts: any) => ({ id: R_CREATED, name: opts.name }));
  const allowed = new Set<bigint>();
  if (input.canChannels !== false) allowed.add(PermissionFlagsBits.ManageChannels);
  if (input.canRoles !== false) allowed.add(PermissionFlagsBits.ManageRoles);
  const me: any = {
    id: BOT_USER,
    permissions: { has: (flag: bigint) => allowed.has(flag) || allowed.has(PermissionFlagsBits.Administrator) },
    roles: { highest: { position: input.botPos ?? 5 } },
  };
  const category: any = { id: CAT_ID, name: 'General', type: 4, position: 0 };
  const textChannel: any = { id: CH_TEXT, name: 'general', type: 0, parentId: CAT_ID, position: 2, topic: 'Bienvenue', rateLimitPerUser: 5, nsfw: false, edit: channelEdit };
  const voiceChannel: any = { id: CH_VOICE, name: 'vocal', type: 2, parentId: CAT_ID, position: 3, topic: null, rateLimitPerUser: 0, nsfw: false, edit: vi.fn() };
  const everyone: any = { id: input.id, name: '@everyone', color: 0, position: 0, managed: false, hoist: false, mentionable: false, permissions: fakePermissions(['ViewChannel']), edit: vi.fn() };
  const topRole: any = { id: R_TOP, name: 'Direction', color: 0xe74c3c, position: 6, managed: false, hoist: true, mentionable: false, permissions: fakePermissions(['ViewChannel', 'ManageGuild']), edit: vi.fn() };
  const member: any = { id: R_MEMBER, name: 'Membre', color: 0x3498db, position: 2, managed: false, hoist: false, mentionable: true, permissions: fakePermissions(['ViewChannel', 'SendMessages'], PermissionFlagsBits.ManageGuild), edit: roleEdit };
  const managed: any = { id: R_MANAGED, name: 'Bot integre', color: 0, position: 1, managed: true, hoist: false, mentionable: false, permissions: fakePermissions([]), edit: vi.fn() };
  const guild: any = {
    id: input.id,
    name: input.name,
    ownerId: OWNER,
    client: { user: { id: BOT_USER } },
    members: { me, fetch: vi.fn(async () => null) },
    channels: { cache: new Map<string, any>([[CAT_ID, category], [CH_TEXT, textChannel], [CH_VOICE, voiceChannel]]), fetch: vi.fn(async () => null) },
    roles: { cache: new Map<string, any>([[input.id, everyone], [R_MANAGED, managed], [R_MEMBER, member], [R_TOP, topRole]]), create: roleCreate, fetch: vi.fn(async () => null) },
  };
  return { guild, channelEdit, roleEdit, roleCreate, textChannel, voiceChannel };
}

function makeRuntime() {
  const alpha = makeGuild({ id: GUILD_A, name: 'Serveur Alpha' });
  const beta = makeGuild({ id: GUILD_B, name: 'Serveur Beta', canChannels: false });
  const gamma = makeGuild({ id: GUILD_C, name: 'Serveur Gamma', canRoles: false });
  const map: Record<string, any> = { [GUILD_A]: alpha.guild, [GUILD_B]: beta.guild, [GUILD_C]: gamma.guild };
  const refs: GuildAdminGuildRef[] = [
    { botId: BOT_C, botName: 'Nomite C', guildId: GUILD_C, guildName: 'Serveur Gamma', memberCount: 30, canManageChannels: true, canManageRoles: false },
    { botId: BOT_A, botName: 'Nomite A', guildId: GUILD_A, guildName: 'Serveur Alpha', memberCount: 100, canManageChannels: true, canManageRoles: true },
    { botId: BOT_B, botName: 'Nomite B', guildId: GUILD_B, guildName: 'Serveur Beta', memberCount: 50, canManageChannels: false, canManageRoles: true },
  ];
  const runtime: GuildAdminRuntime = {
    guildAdminGuilds: () => refs,
    listGuildChannels: async (botId, guildId) => {
      void botId;
      return listGuildChannelsForPanel(map[guildId]!, 200);
    },
    listGuildRoles: async (botId, guildId) => {
      void botId;
      return listGuildRolesForPanel(map[guildId]!, 100);
    },
    updateGuildChannel: async (botId, guildId, channelId, input, options = {}) => {
      const guild = map[guildId]!;
      return executeChannelUpdate(guild, channelId, input, { dryRun: options.dryRun, botId, guildId, guildName: guild.name });
    },
    createGuildRole: async (botId, guildId, input, options = {}) => {
      const guild = map[guildId]!;
      return executeRoleCreate(guild, input, { dryRun: options.dryRun, botId, guildId, guildName: guild.name });
    },
    updateGuildRole: async (botId, guildId, roleId, input, options = {}) => {
      const guild = map[guildId]!;
      return executeRoleUpdate(guild, roleId, input, { dryRun: options.dryRun, botId, guildId, guildName: guild.name });
    },
  };
  return { runtime, alpha, beta, gamma };
}

async function launch(runtime: GuildAdminRuntime): Promise<string> {
  const server = startServer({
    port: 0,
    adminToken: ADMIN,
    bots: runtime as unknown as BotRunner,
    health: () => ({ ok: true, guilds: 0, pingMs: 0, modules: [] }),
  });
  servers.push(server);
  await new Promise<void>((resolve, reject) => {
    if (server.listening) { resolve(); return; }
    server.once('listening', () => resolve());
    server.once('error', reject);
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('adresse serveur indisponible');
  return 'http://127.0.0.1:' + addr.port;
}

async function login(base: string): Promise<{ cookie: string; csrf: string }> {
  const res = await fetch(base + '/api/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.90.0.1' },
    body: JSON.stringify({ token: ADMIN }),
  });
  expect(res.status).toBe(200);
  const raw = res.headers.get('set-cookie') ?? '';
  const parts = raw.split(/,\s*(?=nt(?:_csrf)?=)/);
  const sid = parts.find((p) => p.startsWith('nt='))!.split(';')[0]!.slice(3);
  const csrf = parts.find((p) => p.startsWith('nt_csrf='))!.split(';')[0]!.slice(8);
  return { cookie: 'nt=' + sid + '; nt_csrf=' + csrf, csrf };
}

let ipCounter = 10;
function postJson(base: string, path: string, body: unknown, headers: Record<string, string> = {}) {
  ipCounter += 1;
  return fetch(base + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.91.' + Math.floor(ipCounter / 200) + '.' + (ipCounter % 200), ...headers },
    body: JSON.stringify(body),
  });
}

describe('V2-90 - salons et roles dans le panneau admin', () => {
  it('expose la vue Salons et roles avec confirmation, dry-run et audit sans secret', () => {
    for (const term of [
      'Salons et roles', 'href="#guild"', '/api/admin/guild', '/api/admin/guild/channels/update', '/api/admin/guild/roles/create', '/api/admin/guild/roles/update',
      'gcSaveChannel', 'gcSaveRole', 'gcSaveNewRole', 'gcEditChannel', 'gcEditRole', 'gcNewRole', 'gcChecked', 'gcMask',
      'confirm(', 'confirm=true', 'Dry-run', 'Journal d audit recent', 'permission(s) explicite(s)', 'gcLoad', 'maskText',
    ]) expect(GUILD_ADMIN_PANEL_JS, term).toContain(term);
    expect(GUILD_ADMIN_PANEL_JS).not.toContain(ADMIN);
    expect(GUILD_ADMIN_PANEL_JS).not.toContain('localStorage');
    expect(ALLOWED_ROLE_PERMISSION_NAMES).toHaveLength(32);
    expect(ALLOWED_ROLE_PERMISSION_NAMES).toContain('ViewChannel');
    expect(ALLOWED_ROLE_PERMISSION_NAMES).toContain('SendMessages');
    expect(ALLOWED_ROLE_PERMISSION_NAMES).not.toContain('Administrator');
    expect(ALLOWED_ROLE_PERMISSION_NAMES).not.toContain('ManageGuild');
  });

  it('borne les entrees, controle permissions et hierarchie, et refuse sans faux succes', async () => {
    expect(normalizeChannelName('  #Annonces   general  ')).toBe('Annonces-general');
    expect(() => normalizeChannelName('')).toThrow();
    expect(() => normalizeChannelName('a'.repeat(101))).toThrow();
    expect(normalizeChannelTopic('x'.repeat(1024)).length).toBe(1024);
    expect(() => normalizeChannelTopic('x'.repeat(1025))).toThrow();
    expect(normalizeSlowmode('10')).toBe(10);
    expect(normalizeSlowmode(21600)).toBe(21600);
    for (const bad of [-1, 21601, 1.5, 'abc', '', null, true]) expect(() => normalizeSlowmode(bad)).toThrow();
    expect(normalizeRoleName('  Membre  actif ')).toBe('Membre actif');
    expect(() => normalizeRoleName('r'.repeat(101))).toThrow();
    expect(normalizeRoleColor('#5865F2')).toBe(0x5865f2);
    expect(normalizeRoleColor(16777215)).toBe(16777215);
    for (const bad of [-1, 16777216, 'zzz', '']) expect(() => normalizeRoleColor(bad)).toThrow();
    expect(normalizeRolePosition('3')).toBe(3);
    for (const bad of [-1, 251, 2.5, 'x', null]) expect(() => normalizeRolePosition(bad)).toThrow();
    const perms = normalizeRolePermissions(['ViewChannel', 'SendMessages', 'ViewChannel']);
    expect(perms.names).toEqual(['SendMessages', 'ViewChannel']);
    expect(perms.bitfield).toBe(PermissionFlagsBits.ViewChannel | PermissionFlagsBits.SendMessages);
    expect(() => normalizeRolePermissions(['Administrator'])).toThrow();
    expect(() => normalizeRolePermissions(['ManageGuild'])).toThrow();
    expect(() => normalizeRolePermissions(['NotARealPermission'])).toThrow();
    expect(() => normalizeRolePermissions('ViewChannel')).toThrow();
    expect(allowedPermissionNamesFromBits(permissionBitsFromNames(['SendMessages', 'ViewChannel']))).toEqual(['SendMessages', 'ViewChannel']);

    const { alpha, beta, gamma } = makeRuntime();
    const channels = await listGuildChannelsForPanel(alpha.guild, 10);
    expect(channels.truncated).toBe(false);
    expect(channels.items).toHaveLength(3);
    expect(channels.items.map((c) => c.id)).toEqual([CAT_ID, CH_TEXT, CH_VOICE]);
    expect(channels.items.find((c) => c.id === CH_TEXT)).toMatchObject({ name: 'general', type: 0, categoryName: 'General', slowmode: 5, topic: 'Bienvenue', editable: true });
    expect(channels.items.find((c) => c.id === CH_VOICE)?.editable).toBe(false);
    const limitedChannels = await listGuildChannelsForPanel(alpha.guild, 2);
    expect(limitedChannels.truncated).toBe(true);
    expect(limitedChannels.items).toHaveLength(2);
    await expect(listGuildChannelsForPanel(beta.guild, 10)).rejects.toMatchObject({ code: 'missing_permission', status: 403 });

    const roles = await listGuildRolesForPanel(alpha.guild, 10);
    expect(roles.truncated).toBe(false);
    expect(roles.items.map((r) => r.id)).toEqual([R_TOP, R_MEMBER, R_MANAGED, GUILD_A]);
    expect(roles.items.find((r) => r.id === R_MEMBER)).toMatchObject({ name: 'Membre', colorHex: '#3498db', position: 2, editable: true, managed: false, everyone: false });
    expect(roles.items.find((r) => r.id === R_MANAGED)?.editable).toBe(false);
    expect(roles.items.find((r) => r.id === GUILD_A)).toMatchObject({ name: '@everyone', everyone: true, editable: false });
    expect(roles.items.find((r) => r.id === R_TOP)?.editable).toBe(false);
    const limitedRoles = await listGuildRolesForPanel(alpha.guild, 2);
    expect(limitedRoles.truncated).toBe(true);
    await expect(listGuildRolesForPanel(gamma.guild, 10)).rejects.toMatchObject({ code: 'missing_permission', status: 403 });

    const dry = await executeChannelUpdate(alpha.guild, CH_TEXT, { name: 'annonces', topic: 'Nouveau sujet', slowmode: 10 }, { dryRun: true, botId: BOT_A, guildId: GUILD_A, guildName: 'Serveur Alpha' });
    expect(dry).toMatchObject({ ok: true, action: 'channel.update', dryRun: true, changedFields: ['name', 'topic', 'slowmode'], targetId: CH_TEXT });
    expect(alpha.channelEdit).not.toHaveBeenCalled();
    const real = await executeChannelUpdate(alpha.guild, CH_TEXT, { name: 'annonces', topic: 'Nouveau sujet', slowmode: 10 }, { botId: BOT_A, guildId: GUILD_A, guildName: 'Serveur Alpha' });
    expect(real.changedFields).toEqual(['name', 'topic', 'slowmode']);
    expect(alpha.channelEdit).toHaveBeenCalledWith({ name: 'annonces', topic: 'Nouveau sujet', rateLimitPerUser: 10 }, expect.any(String));
    const noop = await executeChannelUpdate(alpha.guild, CH_TEXT, { name: 'general' });
    expect(noop.changedFields).toEqual([]);
    expect(alpha.channelEdit).toHaveBeenCalledTimes(1);
    await expect(executeChannelUpdate(alpha.guild, CH_VOICE, { name: 'vocal-2' })).rejects.toMatchObject({ code: 'unsupported_channel_type', status: 400 });
    await expect(executeChannelUpdate(alpha.guild, CH_TEXT, { slowmode: 99999 })).rejects.toMatchObject({ code: 'invalid_input', status: 400 });
    await expect(executeChannelUpdate(alpha.guild, CH_TEXT, { name: 'n'.repeat(120) })).rejects.toMatchObject({ code: 'invalid_input', status: 400 });
    await expect(executeChannelUpdate(alpha.guild, CH_TEXT, {})).rejects.toMatchObject({ code: 'invalid_input', status: 400 });
    await expect(executeChannelUpdate(alpha.guild, '999999999999999999', { name: 'absent' })).rejects.toMatchObject({ code: 'channel_not_found', status: 404 });
    await expect(executeChannelUpdate(beta.guild, CH_TEXT, { name: 'refuse' })).rejects.toMatchObject({ code: 'missing_permission', status: 403 });
    alpha.channelEdit.mockRejectedValueOnce(Object.assign(new Error('Missing Permissions'), { code: 50013 }));
    await expect(executeChannelUpdate(alpha.guild, CH_TEXT, { name: 'refuse-discord' })).rejects.toMatchObject({ code: 'missing_permission', status: 403 });

    const dryRole = await executeRoleCreate(alpha.guild, { name: 'Nouveau role', color: '#112233', position: 3, permissions: ['ViewChannel', 'SendMessages'] }, { dryRun: true });
    expect(dryRole).toMatchObject({ ok: true, action: 'role.create', dryRun: true, targetName: 'Nouveau role', before: null });
    expect(dryRole.changedFields).toEqual(['name', 'color', 'position', 'permissions']);
    expect(alpha.roleCreate).not.toHaveBeenCalled();
    const created = await executeRoleCreate(alpha.guild, { name: 'Nouveau role', color: '#112233', position: 3, permissions: ['ViewChannel', 'SendMessages'] });
    expect(created.targetId).toBe(R_CREATED);
    expect(alpha.roleCreate).toHaveBeenCalledTimes(1);
    const createPayload = alpha.roleCreate.mock.calls[0]![0] as any;
    expect(createPayload).toMatchObject({ name: 'Nouveau role', color: 0x112233, position: 3 });
    expect(createPayload.permissions).toBe(PermissionFlagsBits.ViewChannel | PermissionFlagsBits.SendMessages);
    await expect(executeRoleCreate(alpha.guild, { name: 'Trop haut', position: 5 })).rejects.toMatchObject({ code: 'hierarchy_forbidden', status: 403 });
    await expect(executeRoleCreate(alpha.guild, { name: 'Trop haut', position: 6 })).rejects.toMatchObject({ code: 'hierarchy_forbidden', status: 403 });
    await expect(executeRoleCreate(alpha.guild, { name: 'Interdit', permissions: ['Administrator'] })).rejects.toMatchObject({ code: 'invalid_permission', status: 400 });
    await expect(executeRoleCreate(gamma.guild, { name: 'Sans permission' })).rejects.toMatchObject({ code: 'missing_permission', status: 403 });
    alpha.roleCreate.mockRejectedValueOnce(Object.assign(new Error('Invalid Form Body'), { code: 50035 }));
    await expect(executeRoleCreate(alpha.guild, { name: 'Refuse Discord' })).rejects.toMatchObject({ code: 'invalid_input', status: 400 });

    const dryUpdate = await executeRoleUpdate(alpha.guild, R_MEMBER, { name: 'Membre+', color: '#00ff00', position: 3, permissions: ['ViewChannel'] }, { dryRun: true });
    expect(dryUpdate).toMatchObject({ ok: true, action: 'role.update', dryRun: true, changedFields: ['name', 'color', 'position', 'permissions'], targetId: R_MEMBER });
    expect(alpha.roleEdit).not.toHaveBeenCalled();
    const updated = await executeRoleUpdate(alpha.guild, R_MEMBER, { name: 'Membre+', color: '#00ff00', position: 3, permissions: ['ViewChannel'] });
    expect(updated.changedFields).toEqual(['name', 'color', 'position', 'permissions']);
    const editPayload = alpha.roleEdit.mock.calls[0]![0] as any;
    expect(editPayload).toMatchObject({ name: 'Membre+', color: 0x00ff00, position: 3 });
    expect((editPayload.permissions & PermissionFlagsBits.ManageGuild) === PermissionFlagsBits.ManageGuild).toBe(true);
    expect((editPayload.permissions & PermissionFlagsBits.SendMessages) === 0n).toBe(true);
    expect((editPayload.permissions & PermissionFlagsBits.ViewChannel) === PermissionFlagsBits.ViewChannel).toBe(true);
    await expect(executeRoleUpdate(alpha.guild, R_MEMBER, { name: 'Membre' })).resolves.toMatchObject({ changedFields: [] });
    expect(alpha.roleEdit).toHaveBeenCalledTimes(1);
    await expect(executeRoleUpdate(alpha.guild, R_TOP, { name: 'Pirate' })).rejects.toMatchObject({ code: 'hierarchy_forbidden', status: 403 });
    await expect(executeRoleUpdate(alpha.guild, GUILD_A, { name: 'Pirate' })).rejects.toMatchObject({ code: 'everyone_forbidden', status: 403 });
    await expect(executeRoleUpdate(alpha.guild, R_MANAGED, { name: 'Pirate' })).rejects.toMatchObject({ code: 'managed_role', status: 403 });
    await expect(executeRoleUpdate(alpha.guild, R_MEMBER, { position: 5 })).rejects.toMatchObject({ code: 'hierarchy_forbidden', status: 403 });
    await expect(executeRoleUpdate(alpha.guild, R_MEMBER, { permissions: ['Administrator'] })).rejects.toMatchObject({ code: 'invalid_permission', status: 400 });
    await expect(executeRoleUpdate(alpha.guild, '999999999999999999', { name: 'Absent' })).rejects.toMatchObject({ code: 'role_not_found', status: 404 });
    await expect(executeRoleUpdate(alpha.guild, R_MEMBER, {})).rejects.toMatchObject({ code: 'invalid_input', status: 400 });
    alpha.roleEdit.mockRejectedValueOnce(Object.assign(new Error('Unknown Role'), { code: 10011 }));
    await expect(executeRoleUpdate(alpha.guild, R_MEMBER, { name: 'Disparu' })).rejects.toMatchObject({ code: 'role_not_found', status: 404 });
  });

  it('refuse sans session/CSRF puis liste, modifie salon et role, audite chaque resultat', async () => {
    const { runtime, alpha, beta, gamma } = makeRuntime();
    const base = await launch(runtime);

    const appjs = await fetch(base + '/app.js');
    expect(appjs.status).toBe(200);
    const appText = await appjs.text();
    expect(appText).toContain('gcSaveChannel');
    expect(appText).toContain('/api/admin/guild');
    expect(appText).toContain('href="#guild"');
    expect(appText).toContain('mbBan');
    expect(appText).toContain('/api/blacklist/state');
    expect(appText).not.toContain(ADMIN);

    const noAuthGet = await fetch(base + '/api/admin/guild');
    expect(noAuthGet.status).toBe(401);
    await noAuthGet.text();
    const noAuthPost = await postJson(base, '/api/admin/guild/channels/update', { botId: BOT_A, guildId: GUILD_A, channelId: CH_TEXT, name: 'annonces', confirm: true });
    expect(noAuthPost.status).toBe(401);
    await noAuthPost.text();
    const headerOnly = await postJson(base, '/api/admin/guild/roles/update', { botId: BOT_A, guildId: GUILD_A, roleId: R_MEMBER, name: 'Membre+', confirm: true }, { 'x-admin-token': ADMIN });
    expect(headerOnly.status).toBe(403);
    expect(await headerOnly.json()).toMatchObject({ error: 'session administrateur requise pour cette action' });
    const badLogin = await postJson(base, '/api/login', { token: 'mauvais-token' });
    expect(badLogin.status).toBe(401);
    await badLogin.text();

    const { cookie, csrf } = await login(base);
    const noCsrf = await postJson(base, '/api/admin/guild/channels/update', { botId: BOT_A, guildId: GUILD_A, channelId: CH_TEXT, name: 'annonces', confirm: true }, { cookie });
    expect(noCsrf.status).toBe(403);
    await noCsrf.text();
    const badCsrf = await postJson(base, '/api/admin/guild/channels/update', { botId: BOT_A, guildId: GUILD_A, channelId: CH_TEXT, name: 'annonces', confirm: true }, { cookie, 'x-csrf-token': 'mauvais-csrf' });
    expect(badCsrf.status).toBe(403);
    await badCsrf.text();

    const overview = await fetch(base + '/api/admin/guild', { headers: { cookie } });
    expect(overview.status).toBe(200);
    const overviewText = await overview.text();
    expect(overviewText).not.toContain(ADMIN);
    const ov = JSON.parse(overviewText) as any;
    expect(ov.ok).toBe(true);
    expect(ov.guilds).toHaveLength(3);
    expect(ov.guilds[0]).toMatchObject({ guildName: 'Serveur Alpha', botName: 'Nomite A', canManageChannels: true, canManageRoles: true });
    expect(ov.permissionNames).toContain('ViewChannel');
    expect(ov.permissionNames).not.toContain('Administrator');
    expect(ov.limits).toMatchObject({ channelNameMax: 100, channelTopicMax: 1024, slowmodeMax: 21600, roleNameMax: 100, rolePositionMax: 250 });
    expect(ov.audits).toEqual([]);

    const chRes = await fetch(base + '/api/admin/guild/channels?botId=' + BOT_A + '&guildId=' + GUILD_A, { headers: { cookie } });
    expect(chRes.status).toBe(200);
    const chText = await chRes.text();
    expect(chText).not.toContain(ADMIN);
    expect(chText).not.toContain('Bearer ');
    const chJson = JSON.parse(chText) as any;
    expect(chJson.ok).toBe(true);
    expect(chJson.channels).toHaveLength(3);
    expect(chJson.channels.find((c: any) => c.id === CH_TEXT)).toMatchObject({ topic: 'Bienvenue', slowmode: 5, editable: true });
    const chBeta = await fetch(base + '/api/admin/guild/channels?botId=' + BOT_B + '&guildId=' + GUILD_B, { headers: { cookie } });
    expect(chBeta.status).toBe(403);
    expect(await chBeta.json()).toMatchObject({ ok: false, code: 'missing_permission' });
    const chMissing = await fetch(base + '/api/admin/guild/channels?botId=' + BOT_A + '&guildId=' + GUILD_C, { headers: { cookie } });
    expect(chMissing.status).toBe(404);
    await chMissing.text();
    const chUnknown = await fetch(base + '/api/admin/guild/channels?botId=' + BOT_A + '&guildId=999999999999999999', { headers: { cookie } });
    expect(chUnknown.status).toBe(404);
    expect(await chUnknown.json()).toMatchObject({ code: 'target_unavailable' });
    const chInvalid = await fetch(base + '/api/admin/guild/channels?botId=' + BOT_A, { headers: { cookie } });
    expect(chInvalid.status).toBe(400);

    const roRes = await fetch(base + '/api/admin/guild/roles?botId=' + BOT_A + '&guildId=' + GUILD_A, { headers: { cookie } });
    expect(roRes.status).toBe(200);
    const roJson = await roRes.json() as any;
    expect(roJson.roles).toHaveLength(4);
    expect(roJson.roles.find((r: any) => r.id === GUILD_A)).toMatchObject({ everyone: true, editable: false });
    const roGamma = await fetch(base + '/api/admin/guild/roles?botId=' + BOT_C + '&guildId=' + GUILD_C, { headers: { cookie } });
    expect(roGamma.status).toBe(403);
    expect(await roGamma.json()).toMatchObject({ ok: false, code: 'missing_permission' });

    db.auditRows.push({ actorId: 'panel-admin', action: 'admin.guild.role.update', target: R_MEMBER, createdAt: new Date('2026-12-22T16:00:00Z'), details: { guildId: GUILD_A, guildName: 'Serveur Alpha', targetName: 'Membre+', outcome: 'succeeded', changedFields: ['name'] } });
    const withAudit = await (await fetch(base + '/api/admin/guild', { headers: { cookie } })).json() as any;
    expect(withAudit.audits).toHaveLength(1);
    expect(withAudit.audits[0]).toMatchObject({ action: 'admin.guild.role.update', outcome: 'succeeded', guildName: 'Serveur Alpha', targetName: 'Membre+' });
    db.auditRows.length = 0;

    const noConfirm = await postJson(base, '/api/admin/guild/channels/update', { botId: BOT_A, guildId: GUILD_A, channelId: CH_TEXT, name: 'annonces' }, { cookie, 'x-csrf-token': csrf });
    expect(noConfirm.status).toBe(400);
    expect(await noConfirm.json()).toMatchObject({ code: 'confirmation_required' });
    expect(alpha.channelEdit).not.toHaveBeenCalled();
    expect(auditWrites()).toHaveLength(0);

    const dry = await postJson(base, '/api/admin/guild/channels/update', { botId: BOT_A, guildId: GUILD_A, channelId: CH_TEXT, name: 'annonces', topic: 'Sujet maj', slowmode: 15, dryRun: true }, { cookie, 'x-csrf-token': csrf });
    expect(dry.status).toBe(200);
    expect(await dry.json()).toMatchObject({ ok: true, action: 'channel.update', dryRun: true, changed: true, changedFields: ['name', 'topic', 'slowmode'], auditLogged: false });
    expect(alpha.channelEdit).not.toHaveBeenCalled();
    expect(auditWrites()).toHaveLength(0);

    const chanOk = await postJson(base, '/api/admin/guild/channels/update', { botId: BOT_A, guildId: GUILD_A, channelId: CH_TEXT, name: 'annonces', topic: 'Sujet maj', slowmode: 15, confirm: true }, { cookie, 'x-csrf-token': csrf });
    expect(chanOk.status).toBe(200);
    expect(await chanOk.json()).toMatchObject({ ok: true, action: 'channel.update', dryRun: false, changed: true, auditLogged: true, targetId: CH_TEXT });
    expect(alpha.channelEdit).toHaveBeenCalledTimes(1);
    expect(alpha.channelEdit).toHaveBeenCalledWith({ name: 'annonces', topic: 'Sujet maj', rateLimitPerUser: 15 }, expect.any(String));
    expect(auditWrites().some((c) => c.data?.action === 'admin.guild.channel.update' && c.data?.target === CH_TEXT && c.data?.details?.outcome === 'succeeded')).toBe(true);

    const chanRefused = await postJson(base, '/api/admin/guild/channels/update', { botId: BOT_B, guildId: GUILD_B, channelId: CH_TEXT, name: 'refuse', confirm: true }, { cookie, 'x-csrf-token': csrf });
    expect(chanRefused.status).toBe(403);
    expect(await chanRefused.json()).toMatchObject({ ok: false, code: 'missing_permission', auditLogged: true });
    expect(beta.channelEdit).not.toHaveBeenCalled();
    expect(auditWrites().some((c) => c.data?.action === 'admin.guild.channel.update' && c.data?.details?.guildId === GUILD_B && c.data?.details?.outcome === 'refused' && c.data?.details?.code === 'missing_permission')).toBe(true);

    const roleDry = await postJson(base, '/api/admin/guild/roles/create', { botId: BOT_A, guildId: GUILD_A, name: 'Nouveau role', color: '#112233', position: 3, permissions: ['ViewChannel', 'SendMessages'], dryRun: true }, { cookie, 'x-csrf-token': csrf });
    expect(roleDry.status).toBe(200);
    expect(await roleDry.json()).toMatchObject({ ok: true, action: 'role.create', dryRun: true, auditLogged: false });
    expect(alpha.roleCreate).not.toHaveBeenCalled();
    const beforeCreateAudit = auditWrites().filter((c) => c.data?.action === 'admin.guild.role.create').length;
    const roleNoConfirm = await postJson(base, '/api/admin/guild/roles/create', { botId: BOT_A, guildId: GUILD_A, name: 'Nouveau role' }, { cookie, 'x-csrf-token': csrf });
    expect(roleNoConfirm.status).toBe(400);
    expect(await roleNoConfirm.json()).toMatchObject({ code: 'confirmation_required' });
    expect(alpha.roleCreate).not.toHaveBeenCalled();
    const roleCreated = await postJson(base, '/api/admin/guild/roles/create', { botId: BOT_A, guildId: GUILD_A, name: 'Nouveau role', color: '#112233', position: 3, permissions: ['ViewChannel', 'SendMessages'], confirm: true }, { cookie, 'x-csrf-token': csrf });
    expect(roleCreated.status).toBe(200);
    expect(await roleCreated.json()).toMatchObject({ ok: true, action: 'role.create', targetId: R_CREATED, targetName: 'Nouveau role', auditLogged: true, changed: true });
    expect(alpha.roleCreate).toHaveBeenCalledTimes(1);
    expect(alpha.roleCreate.mock.calls[0]![0]).toMatchObject({ name: 'Nouveau role', color: 0x112233, position: 3 });
    expect(auditWrites().filter((c) => c.data?.action === 'admin.guild.role.create' && c.data?.details?.outcome === 'succeeded').length).toBe(beforeCreateAudit + 1);
    expect(auditWrites().some((c) => c.data?.action === 'admin.guild.role.create' && c.data?.target === R_CREATED && c.data?.details?.guildId === GUILD_A)).toBe(true);

    const roleUpdated = await postJson(base, '/api/admin/guild/roles/update', { botId: BOT_A, guildId: GUILD_A, roleId: R_MEMBER, name: 'Membre+', color: '#00ff00', position: 3, permissions: ['ViewChannel'], confirm: true }, { cookie, 'x-csrf-token': csrf });
    expect(roleUpdated.status).toBe(200);
    expect(await roleUpdated.json()).toMatchObject({ ok: true, action: 'role.update', dryRun: false, changed: true, auditLogged: true, targetId: R_MEMBER, changedFields: ['name', 'color', 'position', 'permissions'] });
    expect(alpha.roleEdit).toHaveBeenCalledTimes(1);
    expect(auditWrites().some((c) => c.data?.action === 'admin.guild.role.update' && c.data?.target === R_MEMBER && c.data?.details?.outcome === 'succeeded')).toBe(true);

    const roleBadPerm = await postJson(base, '/api/admin/guild/roles/update', { botId: BOT_A, guildId: GUILD_A, roleId: R_MEMBER, permissions: ['Administrator'], confirm: true }, { cookie, 'x-csrf-token': csrf });
    expect(roleBadPerm.status).toBe(400);
    expect(await roleBadPerm.json()).toMatchObject({ ok: false, code: 'invalid_permission', auditLogged: true });
    expect(alpha.roleEdit).toHaveBeenCalledTimes(1);
    expect(auditWrites().some((c) => c.data?.action === 'admin.guild.role.update' && c.data?.details?.outcome === 'refused' && c.data?.details?.code === 'invalid_permission')).toBe(true);

    const roleHierarchy = await postJson(base, '/api/admin/guild/roles/update', { botId: BOT_A, guildId: GUILD_A, roleId: R_TOP, name: 'Pirate', confirm: true }, { cookie, 'x-csrf-token': csrf });
    expect(roleHierarchy.status).toBe(403);
    expect(await roleHierarchy.json()).toMatchObject({ ok: false, code: 'hierarchy_forbidden' });
    const roleEveryone = await postJson(base, '/api/admin/guild/roles/update', { botId: BOT_A, guildId: GUILD_A, roleId: GUILD_A, name: 'Pirate', confirm: true }, { cookie, 'x-csrf-token': csrf });
    expect(roleEveryone.status).toBe(403);
    expect(await roleEveryone.json()).toMatchObject({ ok: false, code: 'everyone_forbidden' });
    const roleGamma = await postJson(base, '/api/admin/guild/roles/update', { botId: BOT_C, guildId: GUILD_C, roleId: R_MEMBER, name: 'Refuse', confirm: true }, { cookie, 'x-csrf-token': csrf });
    expect(roleGamma.status).toBe(403);
    expect(await roleGamma.json()).toMatchObject({ ok: false, code: 'missing_permission' });
    expect(gamma.roleEdit).not.toHaveBeenCalled();
    const roleInvalidId = await postJson(base, '/api/admin/guild/roles/update', { botId: BOT_A, guildId: GUILD_A, roleId: 'abc', name: 'Invalide', confirm: true }, { cookie, 'x-csrf-token': csrf });
    expect(roleInvalidId.status).toBe(400);
    expect(await roleInvalidId.json()).toMatchObject({ code: 'invalid_input' });

    const serializedAudits = JSON.stringify(db.auditCreates);
    expect(serializedAudits).not.toContain(ADMIN);
    expect(serializedAudits).not.toContain('Bearer ');
  });

  it('conserve slash 435/223/23, 25 migrations et publie 0.3.26', async () => {
    expect(VERSION).toBe('0.3.28');
    expect(VERSION).toBe(CHANGELOG[0]?.version);
    expect(CHANGELOG.some((entry) => entry.version === '0.3.25')).toBe(true);
    expect(CHANGELOG.find((entry) => entry.version === '0.3.26')?.points.join(' ')).toContain('21600');
    expect(CHANGELOG.find((entry) => entry.version === '0.3.27')?.points.join(' ')).toContain('BYOK');
    const note = read('docs/v2-90-salons-roles-admin.md');
    expect(note).toContain('V2-90');
    expect(note).toContain('435 / 223 / 23');
    expect(note).toContain('25 inchangees');
    expect(note).toContain('/api/admin/guild');
    expect(note).toContain('Administrator');
    const rappelPayload = {
      name: 'rappel', description: 'Creer, lister ou annuler un rappel personnel borne.',
      options: [{ type: 3, name: 'action', description: 'Action', required: true, choices: [{ name: 'Creer', value: 'creer' }] }],
    };
    const autresModules = Array.from({ length: 19 }, (_, i) => ({ name: 'module-neutre-' + String(i + 1).padStart(2, '0'), description: 'Commande de module existante' }));
    const plan = planSlashSync({ moduleCommands: [rappelPayload, ...autresModules], botCommands: SLASH_JSON });
    expect(REGISTRY.all()).toHaveLength(415);
    expect(SLASH_JSON).toHaveLength(415);
    expect(plan.counts.available).toBe(435);
    expect(plan.counts.unique).toBe(223);
    expect(plan.counts.skipped).toBe(23);
    const migrations = readdirSync(join(ROOT, 'packages/database/prisma/migrations'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && readFileSync(join(ROOT, 'packages/database/prisma/migrations', entry.name, 'migration.sql'), 'utf8').length > 0).length;
    expect(migrations).toBe(25);
    const direct = await handleGuildAdminRequest({ method: 'GET', path: '/api/other', readBody: async () => ({}) });
    expect(direct).toBeNull();
  });
});
