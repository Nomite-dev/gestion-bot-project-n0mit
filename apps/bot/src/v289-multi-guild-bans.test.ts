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

import { MULTI_BAN_PANEL_JS } from './multi-ban-panel';
import {
  BanOperationError,
  executeGuildBan,
  executeGuildUnban,
  handleMultiGuildBanAdminRequest,
  listGuildBansForPanel,
  normalizeBanReason,
  type BanGuildRef,
  type MultiGuildBanRuntime,
} from './multi-guild-bans';
import { startServer } from './http';
import { resetCacheRegistryForTests } from './cache-policy';
import { CHANGELOG, VERSION } from './changelog';
import { REGISTRY, SLASH_JSON } from './commands';
import { planSlashSync } from './slash-sync';

const ADMIN = 'admin-token-v289-test';
const GUILD_A = '100000000000000001';
const GUILD_B = '100000000000000002';
const GUILD_C = '100000000000000003';
const BOT_A = '800000000000000001';
const BOT_B = '800000000000000002';
const BOT_C = '800000000000000003';
const OWNER = '900000000000000001';
const USER_1 = '200000000000000001';
const USER_2 = '200000000000000002';
const USER_3 = '200000000000000003';
const USER_DRY = '200000000000000004';
const servers: Server[] = [];

const auditWrites = () => db.auditCreates.filter((c) => c.data && (c.data.action === 'admin.guild.ban' || c.data.action === 'admin.guild.unban'));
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

function fakeGuild(input: {
  id: string;
  name: string;
  canBan?: boolean;
  botPos?: number;
  targetPosition?: number | null;
  ownerId?: string;
  banError?: any;
  unbanError?: any;
  bans?: Array<{ userId: string; username: string; globalName?: string | null; discriminator?: string | null; reason?: string | null }>;
}) {
  const calls = { ban: vi.fn(async () => ({ tag: 'Cible#0001' })), unban: vi.fn(async () => ({ tag: 'Cible#0001' })) };
  if (input.banError) calls.ban.mockRejectedValue(input.banError);
  if (input.unbanError) calls.unban.mockRejectedValue(input.unbanError);
  const bans = input.bans ?? [];
  const bansFetch = vi.fn(async (arg: any) => {
    if (typeof arg === 'string') return bans.some((b) => b.userId === arg) ? { user: { id: arg } } : null;
    return { values: () => bans.map((b) => ({ user: { id: b.userId, username: b.username, globalName: b.globalName ?? null, discriminator: b.discriminator ?? null }, reason: b.reason ?? null })).values() };
  });
  const canBan = input.canBan !== false;
  const targetPosition = input.targetPosition === undefined ? 1 : input.targetPosition;
  const guild: any = {
    id: input.id,
    name: input.name,
    ownerId: input.ownerId ?? OWNER,
    client: { user: { id: '999999999999999999' } },
    members: {
      me: { id: '999999999999999999', permissions: { has: (flag: bigint) => canBan && (flag === PermissionFlagsBits.BanMembers || flag === PermissionFlagsBits.Administrator) }, roles: { highest: { position: input.botPos ?? 5 } } },
      fetch: vi.fn(async (id: string) => targetPosition === null ? null : { id, roles: { highest: { position: targetPosition } } }),
      ban: calls.ban,
      unban: calls.unban,
    },
    bans: { fetch: bansFetch },
  };
  return { guild, calls, bansFetch };
}

function makeRuntime() {
  const alpha = fakeGuild({
    id: GUILD_A, name: 'Serveur Alpha', targetPosition: null,
    bans: [
      { userId: USER_1, username: 'RaidAlpha', globalName: 'Raid Alpha', reason: 'spam repetitif' },
      { userId: USER_2, username: 'Alice', discriminator: '0042', reason: 'raid organise' },
    ],
  });
  const beta = fakeGuild({ id: GUILD_B, name: 'Serveur Beta', canBan: false, bans: [{ userId: USER_2, username: 'Alice', reason: 'raid' }] });
  const gamma = fakeGuild({ id: GUILD_C, name: 'Serveur Gamma', targetPosition: 5, unbanError: Object.assign(new Error('Unknown Ban'), { code: 10026 }), bans: [{ userId: USER_3, username: 'RaidGamma', reason: 'bot spam' }] });
  const map: Record<string, typeof alpha> = { [GUILD_A]: alpha, [GUILD_B]: beta, [GUILD_C]: gamma };
  const refs: BanGuildRef[] = [
    { botId: BOT_C, botName: 'Nomite C', guildId: GUILD_C, guildName: 'Serveur Gamma', memberCount: 30, canBan: true },
    { botId: BOT_A, botName: 'Nomite A', guildId: GUILD_A, guildName: 'Serveur Alpha', memberCount: 100, canBan: true },
    { botId: BOT_B, botName: 'Nomite B', guildId: GUILD_B, guildName: 'Serveur Beta', memberCount: 50, canBan: false },
  ];
  const runtime: MultiGuildBanRuntime = {
    moderationGuilds: () => refs,
    listGuildBans: async (botId, guildId, limit) => {
      void botId;
      const entry = map[guildId];
      if (!entry) throw new BanOperationError('guild_not_found', 'serveur introuvable', 404);
      return listGuildBansForPanel(entry.guild, limit);
    },
    banGuildMember: async (botId, guildId, userId, reason, options = {}) => {
      const entry = map[guildId]!;
      const out = await executeGuildBan(entry.guild, userId, reason, options);
      return { ...out, botId, guildId, guildName: entry.guild.name, userId };
    },
    unbanGuildMember: async (botId, guildId, userId, reason, options = {}) => {
      const entry = map[guildId]!;
      const out = await executeGuildUnban(entry.guild, userId, reason, options);
      return { ...out, botId, guildId, guildName: entry.guild.name, userId };
    },
  };
  return { runtime, alpha, beta, gamma };
}

async function launch(runtime: MultiGuildBanRuntime): Promise<string> {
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
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.89.0.1' },
    body: JSON.stringify({ token: ADMIN }),
  });
  expect(res.status).toBe(200);
  const raw = res.headers.get('set-cookie') ?? '';
  const parts = raw.split(/,\s*(?=nt(?:_csrf)?=)/);
  const sid = parts.find((p) => p.startsWith('nt='))!.split(';')[0]!.slice(3);
  const csrf = parts.find((p) => p.startsWith('nt_csrf='))!.split(';')[0]!.slice(8);
  return { cookie: 'nt=' + sid + '; nt_csrf=' + csrf, csrf };
}

function postJson(base: string, path: string, body: unknown, headers: Record<string, string> = {}) {
  return fetch(base + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

describe('V2-89 - bannissements multi-serveurs admin', () => {
  it('expose la vue Bannissements, la confirmation, le dry-run et l audit sans secret', () => {
    for (const term of [
      'Bannissements multi-serveurs', 'href="#bans"', '/api/admin/bans', '/api/admin/bans/ban', '/api/admin/bans/unban',
      'mbBan', 'mbUnban', 'mbUnbanRow', 'confirm(', 'confirm:true', 'Dry-run', 'Journal d audit recent',
      'maxlength="300"', 'pageSize=25', 'mbLoad', 'maskText', 'Debannir', 'Bannir',
    ]) expect(MULTI_BAN_PANEL_JS, term).toContain(term);
    expect(MULTI_BAN_PANEL_JS).not.toContain(ADMIN);
    expect(MULTI_BAN_PANEL_JS).not.toContain('localStorage');
    expect(MULTI_BAN_PANEL_JS).toContain('/api/admin/bans');
  });

  it('borne le motif, controle permission et hierarchie, et refuse sans faux succes', async () => {
    const reason = normalizeBanReason('  Bearer secret-token-value  ' + 'x'.repeat(500));
    expect(reason.length).toBeLessThanOrEqual(300);
    expect(reason).toContain('Bearer [REDACTED]');
    expect(reason).not.toContain('secret-token-value');

    const ok = fakeGuild({ id: GUILD_A, name: 'Serveur Alpha', targetPosition: null });
    const result = await executeGuildBan(ok.guild, USER_1, 'motif verifie');
    expect(result).toMatchObject({ action: 'ban', dryRun: false, targetTag: 'Cible#0001' });
    expect(ok.calls.ban).toHaveBeenCalledWith(USER_1, { reason: 'motif verifie' });
    const bounded = await executeGuildBan(ok.guild, USER_1, 'x'.repeat(500));
    expect(bounded.action).toBe('ban');
    expect((ok.calls.ban.mock.calls[1] as any[])[1].reason.length).toBe(300);

    const noPerm = fakeGuild({ id: GUILD_B, name: 'Serveur Beta', canBan: false });
    await expect(executeGuildBan(noPerm.guild, USER_1, 'test')).rejects.toMatchObject({ code: 'missing_permission', status: 403 });
    expect(noPerm.calls.ban).not.toHaveBeenCalled();

    const hierarchy = fakeGuild({ id: GUILD_C, name: 'Serveur Gamma', botPos: 5, targetPosition: 5 });
    await expect(executeGuildBan(hierarchy.guild, USER_1, 'test')).rejects.toMatchObject({ code: 'hierarchy_forbidden', status: 403 });
    expect(hierarchy.calls.ban).not.toHaveBeenCalled();

    const owner = fakeGuild({ id: GUILD_C, name: 'Serveur Gamma', ownerId: USER_1, targetPosition: null });
    await expect(executeGuildBan(owner.guild, USER_1, 'test')).rejects.toMatchObject({ code: 'hierarchy_forbidden', status: 403 });
    expect(owner.calls.ban).not.toHaveBeenCalled();

    const unban = await executeGuildUnban(ok.guild, USER_1, 'appel accepte');
    expect(unban).toMatchObject({ action: 'unban', dryRun: false });
    expect(ok.calls.unban).toHaveBeenCalledWith(USER_1, 'appel accepte');
    const dryGuild = fakeGuild({ id: GUILD_A, name: 'Serveur Alpha', targetPosition: null, bans: [{ userId: USER_1, username: 'RaidAlpha', reason: 'spam' }] });
    const dry = await executeGuildUnban(dryGuild.guild, USER_1, 'appel', { dryRun: true });
    expect(dry).toMatchObject({ action: 'unban', dryRun: true });
    expect(dryGuild.calls.unban).not.toHaveBeenCalled();

    const missing = fakeGuild({ id: GUILD_A, name: 'Serveur Alpha', targetPosition: null, unbanError: Object.assign(new Error('Unknown Ban'), { code: 10026 }) });
    await expect(executeGuildUnban(missing.guild, USER_3, 'test')).rejects.toMatchObject({ code: 'not_banned', status: 404 });
    expect(missing.calls.unban).toHaveBeenCalledTimes(1);

    const listing = await listGuildBansForPanel(ok.guild, 1);
    expect(listing.truncated).toBe(false);
    expect(listing.items).toEqual([]);
    const noPermList = fakeGuild({ id: GUILD_B, name: 'Serveur Beta', canBan: false });
    await expect(listGuildBansForPanel(noPermList.guild, 10)).rejects.toMatchObject({ code: 'missing_permission', status: 403 });
  });

  it('refuse sans session/CSRF puis pagine, filtre, bannit, debannit et audite chaque resultat', async () => {
    const { runtime, alpha, beta, gamma } = makeRuntime();
    const base = await launch(runtime);

    const appjs = await fetch(base + '/app.js');
    expect(appjs.status).toBe(200);
    const appText = await appjs.text();
    expect(appText).toContain('mbBan');
    expect(appText).toContain('/api/admin/bans');
    expect(appText).toContain('href="#bans"');
    expect(appText).toContain('/api/blacklist/state');
    expect(appText).not.toContain(ADMIN);

    const noAuthGet = await fetch(base + '/api/admin/bans');
    expect(noAuthGet.status).toBe(401);
    await noAuthGet.text();
    const noAuthPost = await postJson(base, '/api/admin/bans/ban', { userId: USER_1, botId: BOT_A, guildId: GUILD_A, confirm: true });
    expect(noAuthPost.status).toBe(401);
    await noAuthPost.text();
    const headerOnly = await postJson(base, '/api/admin/bans/ban', { userId: USER_1, botId: BOT_A, guildId: GUILD_A, confirm: true }, { 'x-admin-token': ADMIN });
    expect(headerOnly.status).toBe(403);
    expect(await headerOnly.json()).toMatchObject({ error: 'session administrateur requise pour cette action' });
    const badLogin = await postJson(base, '/api/login', { token: 'mauvais-token' }, { 'x-forwarded-for': '10.89.0.2' });
    expect(badLogin.status).toBe(401);
    await badLogin.text();

    const { cookie, csrf } = await login(base);
    const noCsrf = await postJson(base, '/api/admin/bans/ban', { userId: USER_1, botId: BOT_A, guildId: GUILD_A, confirm: true }, { cookie });
    expect(noCsrf.status).toBe(403);
    await noCsrf.text();
    const badCsrf = await postJson(base, '/api/admin/bans/ban', { userId: USER_1, botId: BOT_A, guildId: GUILD_A, confirm: true }, { cookie, 'x-csrf-token': 'mauvais-csrf' });
    expect(badCsrf.status).toBe(403);
    await badCsrf.text();

    const listRes = await fetch(base + '/api/admin/bans?page=1&pageSize=2&q=raid', { headers: { cookie } });
    expect(listRes.status).toBe(200);
    const listText = await listRes.text();
    expect(listText).not.toContain(ADMIN);
    expect(listText).not.toContain('Bearer ');
    const list = JSON.parse(listText) as any;
    expect(list.ok).toBe(true);
    expect(list.total).toBe(3);
    expect(list.totalPages).toBe(2);
    expect(list.count).toBe(2);
    expect(list.partial).toBe(true);
    expect(list.skipped).toHaveLength(1);
    expect(list.skipped[0]).toMatchObject({ guildName: 'Serveur Beta', code: 'missing_permission' });
    expect(list.items.every((i: any) => String(i.username).toLowerCase().includes('raid') || String(i.reason).toLowerCase().includes('raid'))).toBe(true);
    const page2Res = await fetch(base + '/api/admin/bans?page=2&pageSize=2&q=raid', { headers: { cookie } });
    const page2 = await page2Res.json() as any;
    expect(page2.page).toBe(2);
    expect(page2.count).toBe(1);
    const filtered = await (await fetch(base + '/api/admin/bans?page=1&pageSize=25&guildId=' + GUILD_A, { headers: { cookie } })).json() as any;
    expect(filtered.total).toBe(2);
    expect(filtered.items.every((i: any) => i.guildId === GUILD_A)).toBe(true);

    db.auditRows.push({ actorId: 'panel-admin', action: 'admin.guild.ban', target: USER_1, createdAt: new Date('2026-12-22T12:00:00Z'), details: { guildName: 'Serveur Alpha', guildId: GUILD_A, outcome: 'succeeded', reason: 'motif verifie' } });
    const withAudit = await (await fetch(base + '/api/admin/bans', { headers: { cookie } })).json() as any;
    expect(withAudit.audits).toHaveLength(1);
    expect(withAudit.audits[0]).toMatchObject({ action: 'admin.guild.ban', outcome: 'succeeded', guildName: 'Serveur Alpha' });
    db.auditRows.length = 0;

    const noConfirm = await postJson(base, '/api/admin/bans/ban', { userId: USER_1, botId: BOT_A, guildId: GUILD_A, reason: 'test' }, { cookie, 'x-csrf-token': csrf });
    expect(noConfirm.status).toBe(400);
    expect(await noConfirm.json()).toMatchObject({ code: 'confirmation_required' });
    expect(alpha.calls.ban).not.toHaveBeenCalled();

    const beforeDry = alpha.calls.ban.mock.calls.length;
    const dry = await postJson(base, '/api/admin/bans/ban', { userId: USER_DRY, botId: BOT_A, guildId: GUILD_A, reason: 'simulation', dryRun: true }, { cookie, 'x-csrf-token': csrf });
    expect(dry.status).toBe(200);
    expect(await dry.json()).toMatchObject({ ok: true, dryRun: true, succeeded: 1, failed: 0, auditLogged: false });
    expect(alpha.calls.ban.mock.calls.length).toBe(beforeDry);
    expect(auditWrites()).toHaveLength(0);

    const banOk = await postJson(base, '/api/admin/bans/ban', { userId: USER_1, botId: BOT_A, guildId: GUILD_A, reason: 'x'.repeat(400), confirm: true }, { cookie, 'x-csrf-token': csrf });
    expect(banOk.status).toBe(200);
    const banJson = await banOk.json() as any;
    expect(banJson).toMatchObject({ ok: true, partial: false, succeeded: 1, failed: 0, auditLogged: true });
    expect(banJson.results[0]).toMatchObject({ ok: true, guildId: GUILD_A, audited: true });
    expect(banJson.results[0].reason.length).toBe(300);
    expect(alpha.calls.ban).toHaveBeenCalledTimes(beforeDry + 1);
    expect((alpha.calls.ban.mock.calls.at(-1) as any[])[1].reason.length).toBe(300);
    expect(auditWrites().some((c) => c.data?.action === 'admin.guild.ban' && c.data?.target === USER_1 && c.data?.details?.outcome === 'succeeded')).toBe(true);

    const banNoPerm = await postJson(base, '/api/admin/bans/ban', { userId: USER_1, botId: BOT_B, guildId: GUILD_B, reason: 'test', confirm: true }, { cookie, 'x-csrf-token': csrf });
    expect(banNoPerm.status).toBe(403);
    expect(await banNoPerm.json()).toMatchObject({ ok: false, code: 'missing_permission' });
    expect(beta.calls.ban).not.toHaveBeenCalled();
    expect(auditWrites().some((c) => c.data?.action === 'admin.guild.ban' && c.data?.details?.guildId === GUILD_B && c.data?.details?.outcome === 'refused' && c.data?.details?.code === 'missing_permission')).toBe(true);

    const banHierarchy = await postJson(base, '/api/admin/bans/ban', { userId: USER_2, botId: BOT_C, guildId: GUILD_C, reason: 'test', confirm: true }, { cookie, 'x-csrf-token': csrf });
    expect(banHierarchy.status).toBe(403);
    expect(await banHierarchy.json()).toMatchObject({ ok: false, code: 'hierarchy_forbidden' });
    expect(gamma.calls.ban).not.toHaveBeenCalled();
    expect(auditWrites().some((c) => c.data?.details?.guildId === GUILD_C && c.data?.details?.outcome === 'refused' && c.data?.details?.code === 'hierarchy_forbidden')).toBe(true);

    const unbanOk = await postJson(base, '/api/admin/bans/unban', { userId: USER_1, botId: BOT_A, guildId: GUILD_A, reason: 'appel accepte', confirm: true }, { cookie, 'x-csrf-token': csrf });
    expect(unbanOk.status).toBe(200);
    expect(await unbanOk.json()).toMatchObject({ ok: true, succeeded: 1, failed: 0, auditLogged: true });
    expect(alpha.calls.unban).toHaveBeenCalledWith(USER_1, 'appel accepte');
    expect(auditWrites().some((c) => c.data?.action === 'admin.guild.unban' && c.data?.details?.outcome === 'succeeded')).toBe(true);

    const unbanMissing = await postJson(base, '/api/admin/bans/unban', { userId: USER_3, botId: BOT_C, guildId: GUILD_C, reason: 'test', confirm: true }, { cookie, 'x-csrf-token': csrf });
    expect(unbanMissing.status).toBe(404);
    expect(await unbanMissing.json()).toMatchObject({ ok: false, code: 'not_banned' });
    expect(auditWrites().some((c) => c.data?.action === 'admin.guild.unban' && c.data?.details?.guildId === GUILD_C && c.data?.details?.outcome === 'failed' && c.data?.details?.code === 'not_banned')).toBe(true);

    const beforeBroadcast = alpha.calls.ban.mock.calls.length;
    const partial = await postJson(base, '/api/admin/bans/ban', { userId: USER_DRY, allGuilds: true, reason: 'vague multi-serveurs', confirm: true }, { cookie, 'x-csrf-token': csrf });
    expect(partial.status).toBe(207);
    const partialJson = await partial.json() as any;
    expect(partialJson).toMatchObject({ ok: false, partial: true, succeeded: 1, failed: 2, total: 3 });
    expect(partialJson.results.filter((r: any) => r.ok === true)).toHaveLength(1);
    expect(partialJson.results.filter((r: any) => r.ok === false).map((r: any) => r.code).sort()).toEqual(['hierarchy_forbidden', 'missing_permission']);
    expect(alpha.calls.ban.mock.calls.length).toBe(beforeBroadcast + 1);
    expect(auditWrites().some((c) => c.data?.details?.reason === 'vague multi-serveurs' && c.data?.details?.outcome === 'succeeded')).toBe(true);

    const invalidId = await postJson(base, '/api/admin/bans/ban', { userId: 'abc', botId: BOT_A, guildId: GUILD_A, confirm: true }, { cookie, 'x-csrf-token': csrf });
    expect(invalidId.status).toBe(400);
    expect(await invalidId.json()).toMatchObject({ code: 'invalid_input' });
  });

  it('conserve slash 435/223/23, 25 migrations et publie 0.3.25', async () => {
    expect(VERSION).toBe('0.3.28');
    expect(VERSION).toBe(CHANGELOG[0]?.version);
    expect(CHANGELOG.some((entry) => entry.version === '0.3.24')).toBe(true);
    expect(CHANGELOG.find((entry) => entry.version === '0.3.25')?.points.join(' ')).toContain('300');
    const note = read('docs/v2-89-bans-multi-serveurs.md');
    expect(note).toContain('V2-89');
    expect(note).toContain('435 / 223 / 23');
    expect(note).toContain('25 inchangees');
    expect(note).toContain('/api/admin/bans');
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
    const direct = await handleMultiGuildBanAdminRequest({ method: 'GET', path: '/api/other', readBody: async () => ({}) });
    expect(direct).toBeNull();
  });
});
