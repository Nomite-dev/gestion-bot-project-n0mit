/**
 * V2-97 - rapport de passation serveur pour le staff.
 * Lecture seule, bornee et sans secret : permissions critiques du bot,
 * hierarchie des roles, salons de journal et de tickets, extension Blacklist,
 * assistant IA BYOK. Aucun faux succes : une source indisponible donne
 * `unknown`, jamais `ok`.
 */
import { redactSecrets } from '@nomite/core';
import { isAiActive, loadStoredAiConfig, type AiPrismaLike } from './ai-assistant';
import { BLACKLIST_STATE_GUILD_ID, BLACKLIST_STATE_MODULE_ID, loadPrismaBlacklistGuardState } from './blacklist-antiraid';
import { buildHandoverDiagnosticsExport, normalizeHandoverExportFormat, renderHandoverDiagnosticsJson, renderHandoverDiagnosticsMarkdown, type HandoverDiagnosticsProviders, type HandoverDiagnosticsSources } from './diagnostics-export';

export const HANDOVER_TEXT_MAX = 4000;
export const HANDOVER_CHECKS_MAX = 12;
export const HANDOVER_ROLES_MAX = 250;

/** Permissions Discord considerees critiques pour le fonctionnement du bot. */
export const HANDOVER_CRITICAL_PERMISSIONS: ReadonlyArray<{ flag: string; label: string }> = Object.freeze([
  { flag: 'ViewChannel', label: 'Voir les salons' },
  { flag: 'SendMessages', label: 'Envoyer des messages' },
  { flag: 'ReadMessageHistory', label: 'Lire l historique' },
  { flag: 'ManageMessages', label: 'Gerer les messages' },
  { flag: 'EmbedLinks', label: 'Integrer des liens' },
  { flag: 'AttachFiles', label: 'Joindre des fichiers' },
  { flag: 'ManageRoles', label: 'Gerer les roles' },
  { flag: 'ManageChannels', label: 'Gerer les salons' },
  { flag: 'KickMembers', label: 'Expulser des membres' },
  { flag: 'BanMembers', label: 'Bannir des membres' },
  { flag: 'ModerateMembers', label: 'Exclure temporairement' },
]);

export type HandoverState = 'ok' | 'warn' | 'fail' | 'unknown';

export interface HandoverCheck {
  id: string;
  label: string;
  etat: HandoverState;
  detail: string;
  action?: string;
}

export interface ServerDiscordFacts {
  botId: string;
  botName: string;
  guildId: string;
  guildName: string;
  memberCount: number;
  permissions: string[];
  administrator: boolean;
  highestRolePosition: number;
  highestRoleName: string;
  highestRoleId?: string;
  roles: Array<{ id: string; name: string; position: number; managed: boolean; everyone: boolean }>;
  channels: Array<{ id: string; name: string; type: number; parentId: string | null }>;
}

export interface HandoverInputs {
  discord: ServerDiscordFacts;
  logChannelId: string | null;
  ticketChannelId: string | null;
  ticketCategoryId: string | null;
  blacklist: { available: boolean; enabled: boolean; entries: number } | null;
  ai: { enabled: boolean; configured: boolean; provider: string | null; model: string | null; active: boolean } | null;
}

export interface ServerHandoverReport {
  version: 1;
  generatedAt: string;
  ok: boolean;
  partial: boolean;
  bot: { id: string; name: string };
  guild: { id: string; name: string; memberCount: number };
  counts: Record<HandoverState, number>;
  checks: HandoverCheck[];
  text: string;
}

export interface ServerHandoverRuntime {
  serverFactsOf(botId: string, guildId: string): ServerDiscordFacts;
  slashDiagnostic?(): unknown;
  moduleHealthReport?(): unknown;
}

export interface ServerHandoverPrismaLike {
  guildConfig?: { findUnique(args: unknown): Promise<unknown> };
  moduleSettings?: { findUnique(args: unknown): Promise<unknown> };
}

export interface ServerHandoverRouteInput {
  method: string;
  path: string;
  query?: URLSearchParams;
  body: Record<string, unknown>;
  session: boolean;
  csrf: boolean;
  runtime: ServerHandoverRuntime;
  prisma: ServerHandoverPrismaLike;
  diagnostics?: HandoverDiagnosticsProviders;
  now?: () => number;
}

export interface ServerHandoverHttpResult {
  status: number;
  body: Record<string, unknown>;
}

export const HANDOVER_PATH = '/api/admin/handover';

function clean(value: unknown, max = 160): string {
  const raw = typeof value === 'string' ? value : value == null ? '' : String(value);
  return redactSecrets(raw.replace(/[\r\n\t]+/g, ' ').trim()).slice(0, max);
}

function asRecord(value: unknown): Record<string, any> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, any>) : null;
}

function parseSettings(value: unknown): Record<string, any> {
  const direct = asRecord(value);
  if (!direct) return {};
  const settings = asRecord(direct.settings);
  return settings ?? direct;
}

function pickChannelId(settings: Record<string, any>, keys: string[]): string | null {
  for (const key of keys) {
    const value = settings[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

/** Construit le rapport de passation a partir de faits deja lus. */
export function buildServerHandoverReport(inputs: HandoverInputs, nowMs: number = Date.now()): ServerHandoverReport {
  const discord = inputs.discord;
  const checks: HandoverCheck[] = [];
  const permissions = new Set((discord.permissions ?? []).map((flag) => String(flag)));
  const administrator = discord.administrator === true || permissions.has('Administrator');
  const missing = HANDOVER_CRITICAL_PERMISSIONS.filter((perm) => !administrator && !permissions.has(perm.flag));

  checks.push({
    id: 'permissions',
    label: 'Permissions critiques du bot',
    etat: missing.length === 0 ? 'ok' : 'fail',
    detail: missing.length === 0
      ? administrator ? 'Administrateur accorde (toutes permissions)' : `${HANDOVER_CRITICAL_PERMISSIONS.length} permissions critiques presentes`
      : `${missing.length} permission(s) manquante(s) : ${missing.map((m) => m.label).join(', ')}`,
    action: missing.length === 0 ? undefined : 'Accorder les permissions manquantes au role du bot',
  });

  const roles = Array.isArray(discord.roles) ? discord.roles.slice(0, HANDOVER_ROLES_MAX) : [];
  const above = roles.filter((role) => !role.everyone && !role.managed && role.position >= discord.highestRolePosition && role.position > 0 && role.id !== discord.highestRoleId);
  checks.push({
    id: 'hierarchie',
    label: 'Hierarchie des roles',
    etat: discord.highestRolePosition > 0 && above.length === 0 ? 'ok' : discord.highestRolePosition > 0 ? 'warn' : 'fail',
    detail: discord.highestRolePosition <= 0
      ? 'Role du bot introuvable ou sans position'
      : above.length === 0
        ? `Role le plus haut : ${clean(discord.highestRoleName) || 'inconnu'} (position ${discord.highestRolePosition})`
        : `${above.length} role(s) au-dessus ou au meme niveau : ${above.slice(0, 5).map((r) => clean(r.name, 40)).join(', ')}`,
    action: above.length === 0 ? undefined : 'Placer le role du bot au-dessus des roles a gerer',
  });

  const channelById = new Map((discord.channels ?? []).map((channel) => [channel.id, channel]));
  const logId = inputs.logChannelId ? clean(inputs.logChannelId, 32) : '';
  const logChannel = logId ? channelById.get(logId) : undefined;
  checks.push({
    id: 'journal',
    label: 'Salon de journal',
    etat: !logId ? 'warn' : logChannel ? 'ok' : 'fail',
    detail: !logId ? 'Aucun salon de journal configure' : logChannel ? `#${clean(logChannel.name, 80)}` : 'Identifiant configure mais salon introuvable',
    action: logChannel ? undefined : 'Choisir un salon de journal valide dans le panneau',
  });

  const ticketId = inputs.ticketChannelId ? clean(inputs.ticketChannelId, 32) : '';
  const ticketCategoryId = inputs.ticketCategoryId ? clean(inputs.ticketCategoryId, 32) : '';
  const ticketChannel = ticketId ? channelById.get(ticketId) : undefined;
  const ticketCategory = ticketCategoryId ? channelById.get(ticketCategoryId) : undefined;
  checks.push({
    id: 'tickets',
    label: 'Salon ou categorie de tickets',
    etat: !ticketId && !ticketCategoryId ? 'warn' : (ticketChannel || ticketCategory) ? 'ok' : 'fail',
    detail: !ticketId && !ticketCategoryId
      ? 'Aucun salon de tickets configure'
      : ticketChannel ? `#${clean(ticketChannel.name, 80)}` : ticketCategory ? `Categorie ${clean(ticketCategory.name, 80)}` : 'Identifiant configure mais cible introuvable',
    action: (ticketChannel || ticketCategory) ? undefined : 'Configurer un salon ou une categorie de tickets',
  });

  if (!inputs.blacklist) {
    checks.push({ id: 'blacklist', label: 'Extension Blacklist', etat: 'unknown', detail: 'Etat indisponible (lecture base impossible)', action: 'Relancer le diagnostic' });
  } else if (!inputs.blacklist.enabled) {
    checks.push({ id: 'blacklist', label: 'Extension Blacklist', etat: 'warn', detail: 'Desactivee (opt-in)', action: 'Activer la Blacklist si le serveur en a besoin' });
  } else {
    checks.push({ id: 'blacklist', label: 'Extension Blacklist', etat: 'ok', detail: `Active, ${inputs.blacklist.entries} entree(s)` });
  }

  if (!inputs.ai) {
    checks.push({ id: 'ia', label: 'Assistant IA (BYOK)', etat: 'unknown', detail: 'Etat indisponible (lecture base impossible)', action: 'Relancer le diagnostic' });
  } else if (!inputs.ai.enabled) {
    checks.push({ id: 'ia', label: 'Assistant IA (BYOK)', etat: 'warn', detail: 'Desactivee (opt-in)', action: 'Activer l assistant et saisir une cle si voulu' });
  } else if (!inputs.ai.configured) {
    checks.push({ id: 'ia', label: 'Assistant IA (BYOK)', etat: 'fail', detail: 'Activee mais cle BYOK absente', action: 'Saisir une cle fournisseur dans l onglet IA' });
  } else {
    checks.push({
      id: 'ia',
      label: 'Assistant IA (BYOK)',
      etat: 'ok',
      detail: `${clean(inputs.ai.provider) || 'fournisseur'} / ${clean(inputs.ai.model) || 'modele'}${inputs.ai.active ? '' : ' (cle presente, runtime inactif)'}`,
    });
  }

  const counts: Record<HandoverState, number> = { ok: 0, warn: 0, fail: 0, unknown: 0 };
  for (const check of checks.slice(0, HANDOVER_CHECKS_MAX)) counts[check.etat] += 1;
  const ok = counts.fail === 0 && counts.unknown === 0;
  const partial = counts.unknown > 0;
  const generatedAt = new Date(nowMs).toISOString();
  const header = [
    `Rapport de passation - ${clean(discord.guildName) || 'serveur'} (${clean(discord.guildId, 32)})`,
    `Bot ${clean(discord.botName) || 'inconnu'} - ${Number(discord.memberCount) || 0} membre(s)`,
    `Genere le ${generatedAt}`,
    `Verdict : ${ok ? 'OK' : partial ? 'PARTIEL - source indisponible' : 'A CORRIGER'}`,
  ];
  const body = checks.map((check) => `[${check.etat.toUpperCase()}] ${check.label} : ${check.detail}` + (check.action ? ` -> ${check.action}` : ''));
  const actions = checks.filter((c) => c.action).map((c) => `- ${c.action}`);
  if (actions.length) body.push('Actions recommandees :', ...actions);
  const text = boundedText([...header, '', ...body].join('\n'), HANDOVER_TEXT_MAX);

  return {
    version: 1,
    generatedAt,
    ok,
    partial,
    bot: { id: clean(discord.botId, 32), name: clean(discord.botName) },
    guild: { id: clean(discord.guildId, 32), name: clean(discord.guildName), memberCount: Number(discord.memberCount) || 0 },
    counts,
    checks,
    text,
  };
}

/** Tronque proprement un texte pour l export de passation. */
export function boundedText(value: string, max: number = HANDOVER_TEXT_MAX): string {
  const text = String(value ?? '');
  if (text.length <= max) return text;
  const suffix = '\n[rapport tronque]';
  return text.slice(0, Math.max(0, max - suffix.length)) + suffix;
}

async function safeGuildConfig(prisma: ServerHandoverPrismaLike, botId: string, guildId: string): Promise<Record<string, any> | null> {
  if (!prisma.guildConfig?.findUnique) return null;
  try {
    const row = await prisma.guildConfig.findUnique({ where: { botId_guildId: { botId, guildId } } });
    return asRecord(row);
  } catch { return null; }
}

async function safeSettings(prisma: ServerHandoverPrismaLike, guildId: string, moduleId: string): Promise<Record<string, any> | null> {
  if (!prisma.moduleSettings?.findUnique) return null;
  try {
    const row = await prisma.moduleSettings.findUnique({ where: { guildId_moduleId: { guildId, moduleId } } });
    return row ? parseSettings(row) : null;
  } catch { return null; }
}

async function safeBlacklist(prisma: ServerHandoverPrismaLike, botId: string, guildId: string): Promise<HandoverInputs['blacklist']> {
  try {
    const state = await loadPrismaBlacklistGuardState(prisma as never, botId, guildId);
    return { available: true, enabled: state.enabled === true, entries: Array.isArray(state.entries) ? state.entries.length : 0 };
  } catch { return null; }
}

async function safeAi(prisma: ServerHandoverPrismaLike, botId: string, guildId: string): Promise<HandoverInputs['ai']> {
  try {
    const config = await loadStoredAiConfig(prisma as unknown as AiPrismaLike, botId, guildId);
    return {
      enabled: config.enabled === true,
      configured: Boolean(config.apiKeyEncrypted),
      provider: config.provider ?? null,
      model: config.model ?? null,
      active: isAiActive(config),
    };
  } catch { return null; }
}

/** Lit les sources puis produit le rapport. Toute source en echec reste `unknown`. */
export async function collectServerHandover(params: {
  runtime: ServerHandoverRuntime;
  prisma: ServerHandoverPrismaLike;
  botId: string;
  guildId: string;
  now?: () => number;
}): Promise<ServerHandoverReport> {
  const { runtime, prisma, botId, guildId } = params;
  const discord = runtime.serverFactsOf(botId, guildId);
  const [config, tickets, blacklist, ai] = await Promise.all([
    safeGuildConfig(prisma, botId, guildId),
    safeSettings(prisma, guildId, `${botId}:tickets`),
    safeBlacklist(prisma, botId, guildId),
    safeAi(prisma, botId, guildId),
  ]);
  const logChannelId = config && typeof config.logChannelId === 'string' ? config.logChannelId : null;
  const ticketChannelId = tickets ? pickChannelId(tickets, ['channelId', 'panelChannelId', 'ticketChannelId']) : null;
  const ticketCategoryId = tickets ? pickChannelId(tickets, ['categoryId', 'ticketCategoryId']) : null;
  return buildServerHandoverReport({ discord, logChannelId, ticketChannelId, ticketCategoryId, blacklist, ai }, (params.now ?? Date.now)());
}

async function safeDiagnosticRead(read: (() => unknown | Promise<unknown>) | undefined): Promise<unknown> {
  if (!read) return undefined;
  try { return await read(); } catch { return undefined; }
}

async function collectExportDiagnostics(input: ServerHandoverRouteInput, scope: { botId: string; guildId: string }): Promise<HandoverDiagnosticsSources> {
  const slashReader = input.diagnostics?.slash ?? (input.runtime.slashDiagnostic ? () => input.runtime.slashDiagnostic!() : undefined);
  const modulesReader = input.diagnostics?.modules ?? (input.runtime.moduleHealthReport ? () => input.runtime.moduleHealthReport!() : undefined);
  const apiKeysReader = input.diagnostics?.apiKeys ? () => input.diagnostics!.apiKeys!(scope) : undefined;
  const extensionsReader = input.diagnostics?.extensions ? () => input.diagnostics!.extensions!(scope) : undefined;
  const [slash, modules, apiKeys, extensions] = await Promise.all([
    safeDiagnosticRead(slashReader),
    safeDiagnosticRead(modulesReader),
    safeDiagnosticRead(apiKeysReader),
    safeDiagnosticRead(extensionsReader),
  ]);
  return { slash, modules, apiKeys, extensions };
}

function readIds(body: Record<string, unknown>): { botId: string; guildId: string } | null {
  const botId = typeof body.botId === 'string' ? body.botId.trim() : '';
  const guildId = typeof body.guildId === 'string' ? body.guildId.trim() : '';
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(botId) || !/^\d{5,32}$/.test(guildId)) return null;
  return { botId, guildId };
}

/** Route admin en lecture seule : session + CSRF obligatoires, aucun secret renvoye. */
export async function handleServerHandoverRequest(input: ServerHandoverRouteInput): Promise<ServerHandoverHttpResult | null> {
  if (!input.path.startsWith(HANDOVER_PATH)) return null;
  if (!input.session) return { status: 403, body: { ok: false, error: 'session requise', code: 'session_required' } };
  if (input.method !== 'POST') return { status: 405, body: { ok: false, error: 'methode non autorisee', code: 'method_not_allowed' } };
  if (!input.csrf) return { status: 403, body: { ok: false, error: 'jeton CSRF invalide ou absent', code: 'csrf_invalid' } };
  const ids = readIds(input.body ?? {});
  if (!ids) return { status: 400, body: { ok: false, error: 'botId ou guildId invalide', code: 'invalid_input' } };

  const action = input.path.slice(HANDOVER_PATH.length);
  if (action !== '/report' && action !== '/export') return { status: 404, body: { ok: false, error: 'route inconnue', code: 'not_found' } };

  try {
    const report = await collectServerHandover({ runtime: input.runtime, prisma: input.prisma, botId: ids.botId, guildId: ids.guildId, now: input.now });
    if (action === '/export') {
      const format = normalizeHandoverExportFormat(input.body?.format ?? input.query?.get('format'));
      const baseName = 'passation-' + report.guild.id + '-' + report.generatedAt.slice(0, 10);
      if (format === 'json' || format === 'markdown') {
        const diagnostics = await collectExportDiagnostics(input, ids);
        const bundle = buildHandoverDiagnosticsExport(report, diagnostics, (input.now ?? Date.now)());
        if (format === 'json') {
          return { status: 200, body: { ok: true, format: 'json', mime: 'application/json', filename: baseName + '.json', text: renderHandoverDiagnosticsJson(bundle) } };
        }
        return { status: 200, body: { ok: true, format: 'markdown', mime: 'text/markdown', filename: baseName + '.md', text: renderHandoverDiagnosticsMarkdown(bundle) } };
      }
      return { status: 200, body: { ok: true, format: 'txt', mime: 'text/plain', filename: baseName + '.txt', text: report.text } };
    }
    return { status: 200, body: { ok: true, report } };
  } catch {
    return { status: 503, body: { ok: false, error: 'diagnostic indisponible pour ce serveur', code: 'diagnostic_unavailable' } };
  }
}
