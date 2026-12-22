/**
 * V2-89 - pilotage admin des bannissements multi-serveurs.
 * Actions bornees, controle permission + hierarchie, audit et repli sans faux succes.
 * Aucun secret n est renvoye ni journalise.
 */
import { PermissionFlagsBits } from 'discord.js';
import { redactSecrets, sanitizeErrorText } from '@nomite/core';

export const BAN_REASON_MAX = 300;
export const BAN_LIST_PAGE_SIZE_DEFAULT = 25;
export const BAN_LIST_PAGE_SIZE_MAX = 50;
export const BAN_LIST_MAX_PAGE = 500;
export const BAN_LIST_MAX_GUILDS = 40;
export const BAN_LIST_SCAN_PER_GUILD = 200;
export const BAN_BROADCAST_MAX_GUILDS = 40;

export type BanErrorCode =
  | 'invalid_input'
  | 'missing_permission'
  | 'hierarchy_forbidden'
  | 'bot_offline'
  | 'guild_not_found'
  | 'target_not_found'
  | 'not_banned'
  | 'already_banned'
  | 'discord_error'
  | 'no_guilds'
  | 'target_unavailable'
  | 'confirmation_required';

export class BanOperationError extends Error {
  constructor(public readonly code: BanErrorCode, message: string, public readonly status: number) {
    super(message);
    this.name = 'BanOperationError';
  }
}

export interface BanGuildRef {
  botId: string;
  botName: string;
  guildId: string;
  guildName: string;
  memberCount: number;
  canBan: boolean;
}

export interface GuildBanItem {
  userId: string;
  username: string;
  globalName: string | null;
  discriminator: string | null;
  reason: string | null;
}

export interface GuildBanListing {
  items: GuildBanItem[];
  truncated: boolean;
}

export interface GuildBanMutation {
  ok: true;
  action: 'ban' | 'unban';
  dryRun: boolean;
  botId: string;
  guildId: string;
  guildName: string;
  userId: string;
  targetTag: string | null;
  reason: string;
}

export interface MultiGuildBanRuntime {
  moderationGuilds(): BanGuildRef[];
  listGuildBans(botId: string, guildId: string, limit: number): Promise<GuildBanListing>;
  banGuildMember(botId: string, guildId: string, userId: string, reason: string, options?: { dryRun?: boolean }): Promise<GuildBanMutation>;
  unbanGuildMember(botId: string, guildId: string, userId: string, reason: string, options?: { dryRun?: boolean }): Promise<GuildBanMutation>;
}

export interface BanAuditPrismaLike {
  auditLog?: {
    create?: (args: { data: Record<string, unknown> }) => Promise<unknown>;
    findMany?: (args: Record<string, unknown>) => Promise<unknown[]>;
  };
}

export function normalizeDiscordUserId(value: unknown): string | null {
  const raw = String(value ?? '').trim();
  return /^[0-9]{15,21}$/.test(raw) ? raw : null;
}

export function maskDiscordId(value: unknown): string {
  const raw = String(value ?? '');
  if (!raw) return '';
  return raw.length > 8 ? raw.slice(0, 3) + '...' + raw.slice(-4) : raw;
}

export function normalizeBanReason(value: unknown, fallback = 'Sanction administrateur via panneau'): string {
  const raw = typeof value === 'string' ? value : '';
  const clean = raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  const safe = redactSecrets(clean || fallback).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  return safe.slice(0, BAN_REASON_MAX);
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

async function requireBanPermission(guild: any): Promise<any> {
  const me = await resolveBotMember(guild);
  if (!me) throw new BanOperationError('bot_offline', 'Membre du bot introuvable sur ce serveur', 409);
  if (!permissionGranted(me.permissions, PermissionFlagsBits.BanMembers)) {
    throw new BanOperationError('missing_permission', 'Permission Bannir les membres requise pour ce bot', 403);
  }
  return me;
}

function mapDiscordError(err: unknown, fallback: string): BanOperationError {
  if (err instanceof BanOperationError) return err;
  const raw = err as any;
  const code = Number(raw?.code ?? raw?.rawError?.code ?? 0);
  const text = String(raw?.message ?? raw ?? '');
  if (code === 10026 || /unknown ban/i.test(text)) return new BanOperationError('not_banned', 'Cette cible n est pas bannie sur ce serveur', 404);
  if (code === 50013 || /missing permissions/i.test(text)) return new BanOperationError('missing_permission', 'Permissions Discord insuffisantes pour cette action', 403);
  if (code === 50001 || /missing access/i.test(text)) return new BanOperationError('missing_permission', 'Acces Discord insuffisant pour ce serveur', 403);
  if (code === 10013 || /unknown user/i.test(text)) return new BanOperationError('target_not_found', 'Utilisateur Discord introuvable', 404);
  if (code === 10004 || /unknown guild/i.test(text)) return new BanOperationError('guild_not_found', 'Serveur introuvable', 404);
  return new BanOperationError('discord_error', sanitizeErrorText(err) || fallback, 502);
}

async function assertHierarchy(guild: any, me: any, userId: string): Promise<void> {
  if (guild?.ownerId && userId === guild.ownerId) {
    throw new BanOperationError('hierarchy_forbidden', 'Le proprietaire du serveur ne peut pas etre banni', 403);
  }
  if (guild?.client?.user?.id && userId === guild.client.user.id) {
    throw new BanOperationError('hierarchy_forbidden', 'Le bot ne peut pas se bannir lui-meme', 403);
  }
  if (me?.id && userId === me.id) {
    throw new BanOperationError('hierarchy_forbidden', 'Le bot ne peut pas se bannir lui-meme', 403);
  }
  let target: any = null;
  if (typeof guild?.members?.fetch === 'function') target = await guild.members.fetch(userId).catch(() => null);
  if (!target) return;
  if (target.id === guild.ownerId) {
    throw new BanOperationError('hierarchy_forbidden', 'Le proprietaire du serveur ne peut pas etre banni', 403);
  }
  if (target.id === me?.id || (guild?.client?.user?.id && target.id === guild.client.user.id)) {
    throw new BanOperationError('hierarchy_forbidden', 'Le bot ne peut pas se bannir lui-meme', 403);
  }
  const botPos = Number(me?.roles?.highest?.position ?? 0);
  const targetPos = Number(target?.roles?.highest?.position ?? 0);
  if (targetPos > botPos || (targetPos === botPos && targetPos > 0)) {
    throw new BanOperationError('hierarchy_forbidden', 'La cible a un role superieur ou egal au bot', 403);
  }
}

export async function listGuildBansForPanel(guild: any, limit: number = BAN_LIST_SCAN_PER_GUILD): Promise<GuildBanListing> {
  await requireBanPermission(guild);
  if (typeof guild?.bans?.fetch !== 'function') {
    throw new BanOperationError('discord_error', 'Lecture des bannissements indisponible sur ce serveur', 502);
  }
  const cap = Math.max(1, Math.min(999, Math.floor(Number(limit) || BAN_LIST_SCAN_PER_GUILD)));
  let fetched: any;
  try {
    fetched = await guild.bans.fetch({ limit: cap + 1 });
  } catch (err) {
    throw mapDiscordError(err, 'Impossible de lire les bannissements Discord');
  }
  const raw: any[] = fetched && typeof fetched.values === 'function' ? [...fetched.values()] : Array.isArray(fetched) ? fetched : [];
  const truncated = raw.length > cap;
  const items = raw.slice(0, cap).map((entry: any) => {
    const user = entry?.user ?? entry;
    const userId = String(user?.id ?? entry?.userId ?? '');
    return {
      userId,
      username: String(user?.username ?? user?.tag ?? 'membre'),
      globalName: typeof user?.globalName === 'string' ? user.globalName : null,
      discriminator: typeof user?.discriminator === 'string' ? user.discriminator : null,
      reason: entry?.reason ? redactSecrets(String(entry.reason)).slice(0, BAN_REASON_MAX) : null,
    };
  }).filter((item: GuildBanItem) => Boolean(item.userId));
  return { items, truncated };
}

export async function executeGuildBan(guild: any, userId: string, reason: string, options: { dryRun?: boolean } = {}): Promise<{ ok: true; action: 'ban'; dryRun: boolean; targetTag: string | null; reason: string }> {
  const me = await requireBanPermission(guild);
  await assertHierarchy(guild, me, userId);
  const safeReason = normalizeBanReason(reason, 'Bannissement via panneau admin');
  if (options.dryRun === true) return { ok: true, action: 'ban', dryRun: true, targetTag: null, reason: safeReason };
  if (typeof guild?.members?.ban !== 'function') {
    throw new BanOperationError('discord_error', 'Bannissement indisponible sur ce serveur', 502);
  }
  try {
    const result = await guild.members.ban(userId, { reason: safeReason });
    const tag = typeof result?.tag === 'string' ? result.tag : typeof result?.user?.tag === 'string' ? result.user.tag : null;
    return { ok: true, action: 'ban', dryRun: false, targetTag: tag, reason: safeReason };
  } catch (err) {
    throw mapDiscordError(err, 'Bannissement refuse par Discord');
  }
}

export async function executeGuildUnban(guild: any, userId: string, reason: string, options: { dryRun?: boolean } = {}): Promise<{ ok: true; action: 'unban'; dryRun: boolean; targetTag: string | null; reason: string }> {
  await requireBanPermission(guild);
  const safeReason = normalizeBanReason(reason, 'Debannissement via panneau admin');
  if (options.dryRun === true) {
    if (typeof guild?.bans?.fetch !== 'function') {
      throw new BanOperationError('discord_error', 'Lecture des bannissements indisponible sur ce serveur', 502);
    }
    try {
      const existing = await guild.bans.fetch(userId);
      if (!existing) throw new BanOperationError('not_banned', 'Cette cible n est pas bannie sur ce serveur', 404);
    } catch (err) {
      throw mapDiscordError(err, 'Verification du bannissement impossible');
    }
    return { ok: true, action: 'unban', dryRun: true, targetTag: null, reason: safeReason };
  }
  if (typeof guild?.members?.unban !== 'function') {
    throw new BanOperationError('discord_error', 'Debannissement indisponible sur ce serveur', 502);
  }
  try {
    const result = await guild.members.unban(userId, safeReason);
    const tag = typeof result?.tag === 'string' ? result.tag : typeof result?.user?.tag === 'string' ? result.user.tag : null;
    return { ok: true, action: 'unban', dryRun: false, targetTag: tag, reason: safeReason };
  } catch (err) {
    throw mapDiscordError(err, 'Debannissement refuse par Discord');
  }
}

function parsePositiveInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(String(value ?? '').trim());
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

function cleanFilter(value: unknown, max = 80): string {
  const raw = typeof value === 'string' ? value : '';
  return redactSecrets(raw).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function dedupeGuildRefs(list: BanGuildRef[]): BanGuildRef[] {
  const map = new Map<string, BanGuildRef>();
  for (const item of list) {
    if (!item || !item.guildId || !item.botId) continue;
    const key = item.guildId;
    if (!map.has(key)) map.set(key, item);
  }
  return [...map.values()].sort((a, b) => a.guildName.localeCompare(b.guildName) || a.guildId.localeCompare(b.guildId));
}

function safeGuildRefs(list: BanGuildRef[]): BanGuildRef[] {
  return dedupeGuildRefs(list).map((g) => ({
    botId: cleanFilter(g.botId, 64),
    botName: cleanFilter(g.botName, 100),
    guildId: cleanFilter(g.guildId, 32),
    guildName: cleanFilter(g.guildName, 120),
    memberCount: Math.max(0, Math.floor(Number(g.memberCount) || 0)),
    canBan: g.canBan === true,
  }));
}

function recentAudits(prisma?: BanAuditPrismaLike): Promise<Array<Record<string, unknown>>> {
  const model = prisma?.auditLog;
  if (!model || typeof model.findMany !== 'function') return Promise.resolve([]);
  return model.findMany({
    where: { action: { in: ['admin.guild.ban', 'admin.guild.unban'] } },
    orderBy: { createdAt: 'desc' },
    take: 20,
  }).then((rows) => (Array.isArray(rows) ? rows : []).map((row: any) => {
    const details = row?.details && typeof row.details === 'object' && !Array.isArray(row.details) ? row.details : {};
    const createdAt = row?.createdAt instanceof Date ? row.createdAt.toISOString() : String(row?.createdAt ?? '');
    return {
      at: createdAt,
      actorId: cleanFilter(row?.actorId ?? 'panel-admin', 80),
      action: cleanFilter(row?.action ?? '', 80),
      targetMasked: maskDiscordId(row?.target),
      guildId: cleanFilter(details.guildId ?? '', 32),
      guildName: cleanFilter(details.guildName ?? '', 120),
      outcome: cleanFilter(details.outcome ?? 'unknown', 30),
      code: details.code ? cleanFilter(details.code, 60) : null,
      reason: details.reason ? cleanFilter(details.reason, BAN_REASON_MAX) : null,
    };
  })).catch(() => []);
}

async function writeAudit(
  prisma: BanAuditPrismaLike | undefined,
  actor: string,
  action: 'ban' | 'unban',
  entry: { userId: string; botId: string; guildId: string; guildName: string; reason: string; outcome: string; code?: string | null; error?: string | null },
): Promise<boolean> {
  const model = prisma?.auditLog;
  if (!model || typeof model.create !== 'function') return false;
  try {
    await model.create({
      data: {
        actorId: cleanFilter(actor, 80) || 'panel-admin',
        action: action === 'ban' ? 'admin.guild.ban' : 'admin.guild.unban',
        target: entry.userId,
        details: redactSecrets({
          botId: cleanFilter(entry.botId, 64),
          guildId: cleanFilter(entry.guildId, 32),
          guildName: cleanFilter(entry.guildName, 120),
          outcome: entry.outcome,
          code: entry.code ?? null,
          error: entry.error ? cleanFilter(entry.error, 300) : null,
          reason: cleanFilter(entry.reason, BAN_REASON_MAX),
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

export interface MultiGuildBanAdminContext {
  method: string;
  path: string;
  query?: URLSearchParams;
  readBody: () => Promise<Record<string, unknown>>;
  runtime?: MultiGuildBanRuntime;
  prisma?: BanAuditPrismaLike;
  actor?: string;
}

function safeResponse(body: Record<string, unknown>): Record<string, unknown> {
  return redactSecrets(body);
}

export async function handleMultiGuildBanAdminRequest(ctx: MultiGuildBanAdminContext): Promise<{ status: number; body: Record<string, unknown> } | null> {
  if (!ctx.path.startsWith('/api/admin/bans')) return null;
  const runtime = ctx.runtime;
  if (!runtime) return { status: 503, body: { ok: false, error: 'bannissements multi-serveurs indisponibles' } };
  const method = ctx.method.toUpperCase();
  if (ctx.path === '/api/admin/bans' && method === 'GET') {
    try {
      const query = ctx.query;
      const page = parsePositiveInt(query?.get('page'), 1, 1, BAN_LIST_MAX_PAGE);
      const pageSize = parsePositiveInt(query?.get('pageSize'), BAN_LIST_PAGE_SIZE_DEFAULT, 1, BAN_LIST_PAGE_SIZE_MAX);
      const q = cleanFilter(query?.get('q') ?? '', 80).toLowerCase();
      const guildFilter = cleanFilter(query?.get('guildId') ?? '', 32);
      const botFilter = cleanFilter(query?.get('botId') ?? '', 64);
      const allGuilds = safeGuildRefs(runtime.moderationGuilds());
      const scoped = allGuilds.filter((g) => (!guildFilter || g.guildId === guildFilter) && (!botFilter || g.botId === botFilter));
      const scannedGuilds = scoped.slice(0, BAN_LIST_MAX_GUILDS);
      const items: Array<Record<string, unknown>> = [];
      const skipped: Array<Record<string, unknown>> = [];
      const truncatedGuilds: string[] = [];
      for (const target of scannedGuilds) {
        try {
          const listing = await runtime.listGuildBans(target.botId, target.guildId, BAN_LIST_SCAN_PER_GUILD);
          if (listing.truncated) truncatedGuilds.push(target.guildId);
          for (const ban of listing.items) {
            const haystack = [ban.username, ban.globalName ?? '', ban.discriminator ?? '', ban.userId, ban.reason ?? '', target.guildName, target.guildId].join(' ').toLowerCase();
            if (q && !haystack.includes(q)) continue;
            items.push({
              userId: ban.userId,
              username: redactSecrets(ban.username),
              globalName: ban.globalName ? redactSecrets(ban.globalName) : null,
              discriminator: ban.discriminator,
              reason: ban.reason ? redactSecrets(ban.reason) : null,
              botId: target.botId,
              botName: target.botName,
              guildId: target.guildId,
              guildName: target.guildName,
            });
          }
        } catch (err) {
          const code = err instanceof BanOperationError ? err.code : 'discord_error';
          skipped.push({
            botId: target.botId,
            botName: target.botName,
            guildId: target.guildId,
            guildName: target.guildName,
            code,
            error: sanitizeErrorText(err) || 'lecture impossible',
          });
        }
      }
      items.sort((a, b) => String(a.guildName).localeCompare(String(b.guildName)) || String(a.username).localeCompare(String(b.username)) || String(a.userId).localeCompare(String(b.userId)));
      const total = items.length;
      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      const start = (page - 1) * pageSize;
      const pageItems = items.slice(start, start + pageSize);
      return {
        status: 200,
        body: safeResponse({
          ok: true,
          page,
          pageSize,
          total,
          totalPages,
          count: pageItems.length,
          items: pageItems,
          guilds: allGuilds,
          partial: skipped.length > 0,
          skipped,
          truncated: truncatedGuilds.length > 0,
          truncatedGuilds,
          scopeTruncated: scoped.length > scannedGuilds.length,
          audits: await recentAudits(ctx.prisma),
          at: new Date().toISOString(),
        }),
      };
    } catch (err) {
      return { status: 503, body: { ok: false, error: sanitizeErrorText(err) || 'bannissements indisponibles', code: 'unavailable' } };
    }
  }
  if ((ctx.path === '/api/admin/bans/ban' || ctx.path === '/api/admin/bans/unban') && method !== 'POST') {
    return { status: 405, body: { ok: false, error: 'methode non autorisee' } };
  }
  if (ctx.path !== '/api/admin/bans/ban' && ctx.path !== '/api/admin/bans/unban') {
    return { status: 404, body: { ok: false, error: 'route bannissements inconnue' } };
  }
  const action: 'ban' | 'unban' = ctx.path.endsWith('/unban') ? 'unban' : 'ban';
  try {
    const body = await ctx.readBody().catch(() => ({} as Record<string, unknown>));
    const userId = normalizeDiscordUserId(body.userId);
    if (!userId) return { status: 400, body: { ok: false, error: 'identifiant Discord utilisateur invalide (15 a 21 chiffres)', code: 'invalid_input' } };
    const dryRun = body.dryRun === true;
    if (!dryRun && body.confirm !== true) {
      return { status: 400, body: { ok: false, error: 'confirmation explicite requise pour une action destructive', code: 'confirmation_required' } };
    }
    const reason = normalizeBanReason(body.reason, action === 'ban' ? 'Bannissement via panneau admin' : 'Debannissement via panneau admin');
    const allGuilds = safeGuildRefs(runtime.moderationGuilds());
    let targets: BanGuildRef[] = [];
    let scopeTruncated = false;
    if (body.allGuilds === true) {
      targets = allGuilds.slice(0, BAN_BROADCAST_MAX_GUILDS);
      scopeTruncated = allGuilds.length > targets.length;
    } else {
      const botId = cleanFilter(body.botId, 64);
      const guildId = cleanFilter(body.guildId, 32);
      if (!botId || !guildId) {
        return { status: 400, body: { ok: false, error: 'botId et guildId obligatoires, ou allGuilds=true', code: 'invalid_input' } };
      }
      const found = allGuilds.find((g) => g.botId === botId && g.guildId === guildId);
      if (!found) return { status: 404, body: { ok: false, error: 'bot ou serveur introuvable parmi les serveurs connectes', code: 'target_unavailable' } };
      targets = [found];
    }
    if (!targets.length) return { status: 409, body: { ok: false, error: 'aucun serveur avec un bot connecte', code: 'no_guilds' } };
    const results: Array<Record<string, unknown>> = [];
    for (const target of targets) {
      try {
        const mutation = action === 'ban'
          ? await runtime.banGuildMember(target.botId, target.guildId, userId, reason, { dryRun })
          : await runtime.unbanGuildMember(target.botId, target.guildId, userId, reason, { dryRun });
        let audited = false;
        if (!dryRun) {
          audited = await writeAudit(ctx.prisma, ctx.actor ?? 'panel-admin', action, {
            userId, botId: target.botId, guildId: target.guildId, guildName: target.guildName, reason: mutation.reason, outcome: 'succeeded',
          });
        }
        results.push({
          ok: true,
          audited,
          action,
          dryRun: mutation.dryRun === true,
          botId: target.botId,
          botName: target.botName,
          guildId: target.guildId,
          guildName: target.guildName,
          userId,
          targetIdMasked: maskDiscordId(userId),
          targetTag: mutation.targetTag,
          reason: mutation.reason,
        });
      } catch (err) {
        const code = err instanceof BanOperationError ? err.code : 'discord_error';
        const httpStatus = err instanceof BanOperationError ? err.status : 502;
        const message = sanitizeErrorText(err) || 'action refusee';
        let audited = false;
        if (!dryRun) {
          audited = await writeAudit(ctx.prisma, ctx.actor ?? 'panel-admin', action, {
            userId, botId: target.botId, guildId: target.guildId, guildName: target.guildName, reason, outcome: code === 'missing_permission' || code === 'hierarchy_forbidden' ? 'refused' : 'failed', code, error: message,
          });
        }
        results.push({
          ok: false,
          audited,
          httpStatus,
          action,
          dryRun,
          botId: target.botId,
          botName: target.botName,
          guildId: target.guildId,
          guildName: target.guildName,
          userId,
          targetIdMasked: maskDiscordId(userId),
          code,
          error: message,
        });
      }
    }
    const succeeded = results.filter((r) => r.ok === true).length;
    const failed = results.length - succeeded;
    const allOk = failed === 0;
    const single = targets.length === 1;
    const payload = safeResponse({
      ok: allOk,
      partial: !single && succeeded > 0 && failed > 0,
      action,
      dryRun,
      succeeded,
      failed,
      total: results.length,
      scopeTruncated,
      auditLogged: dryRun ? false : results.every((r) => r.audited === true),
      results,
    });
    if (single) {
      const only = results[0]!;
      if (only.ok === true) return { status: 200, body: payload };
      return { status: Number(only.httpStatus) || 409, body: { ...payload, error: String(only.error ?? 'action refusee'), code: only.code } };
    }
    return { status: allOk ? 200 : 207, body: payload };
  } catch (err) {
    return { status: 503, body: { ok: false, error: sanitizeErrorText(err) || 'bannissements indisponibles', code: 'unavailable' } };
  }
}
