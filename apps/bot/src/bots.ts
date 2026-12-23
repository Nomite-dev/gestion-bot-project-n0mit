import { ActionRowBuilder, ButtonBuilder, ButtonStyle, Client, EmbedBuilder, Events, MessageFlags, GatewayIntentBits, ModalBuilder, PermissionFlagsBits, TextInputBuilder, TextInputStyle, UserSelectMenuBuilder, type Guild, type GuildMember, type InteractionEditReplyOptions, type InteractionReplyOptions, type Message } from 'discord.js';
import { BLACKLIST_EXTENSION_ID, allLogChannels, applyConfigPreview, buildPilotageAuditReport, evaluateLicence, isLogLoopMessage, licenceAllows, normalizeLogRoutes, PilotageAuditTrail, previewConfigChange, resolveLogChannel, type ConfigPreview, type LicenceSnapshot, type LogRouteCategory, type LogRoutes, type Logger, type ModuleManifest } from '@nomite/core';
import { z } from 'zod';
import { prisma } from '@nomite/database';
import { COMMANDS, EXTENSION_RUNTIME, REGISTRY, SLASH_JSON, findCommand, toEmbed, type Ctx } from './commands';
import { commandCardPayload } from './command-cards';
import { payloadWithComponentsV2Ephemeral } from './components-v2-compat';
import { sendSpecWithV2Fallback } from './components-v2-response';
import { buildPartnersPanelV2Text, withFamilyV2Text } from './families-v2';
import { sendExtensionsPanelWithV2Fallback } from './extensions-panel-v2';
import { boundedNotice, checkPrefixInput, saveGuildPrefix, storageFailureEmbed } from './command-quality';
import { buildPartnersUnavailableEmbed } from './command-quality-lot3';
import { attemptDiscordAction, failureEmbed, successEmbed } from './action-feedback';
import { discoverModules } from './discover';
import { ModuleManager, type FaultReport } from './manager';
import { mergeModuleHealthReports, type ModuleHealthReport } from './module-health';
import { BoundedCache, cacheHealthReport } from './cache-policy';
import { AlertThrottle, deliverModuleAlert } from './module-alerts';
import { buildIntentNoticeModel, intentJournalWarning, mergeNotifiedIntents, newlyMissingPrivilegedIntents, summarizePrivilegedIntents } from './intent-notices';
import { SettingsStore } from './settings';
import { buildHelp, searchHelp, type HelpContext } from './help';
import { buildHelpV2Payload, sendHelpWithV2Fallback } from './help-v2';
import { ackReplyThenEdit, ackUpdateThenEdit } from './interaction-ack';
import { CATEGORIES } from './registry';
import { buildConfig, type ConfigState } from './config-ui';
import { buildSetupWizard, isSetupStep, setupStepRubric } from './setup-wizard';
import { sweepExpiredTempRoles } from './moderation-expiry';
import { onJoin, sweep, isPending, clearPending, loadPending, setupEmbed, waitingEmbed, SETUP_EXEMPT } from './onboarding';
import { VERSION } from './changelog';
import { syncApplicationEmojis } from './app-emojis';
import { planSlashSync } from './slash-sync';
import { flattenSlashOptions, resolveGroupedSlashCommand } from './slash-groups';
import { documentedSlashDiagnostic, summarizeSlashPlan, type SlashDiagnostic } from './slash-report';
import { CONTEXT_MENU_JSON } from './context-menus';
import { handleContextMenuInteraction } from './context-menu-runtime';
import { handleAutocompleteInteraction } from './autocomplete';
import { isBotDisabledForInvalidToken, isInvalidDiscordTokenError } from './boot-errors';
import { InvalidTokenGuard } from './token-guard';
import { planRoleToggle, roleMenuRoles } from './role-menu';
import { maskLicenceKey } from './licence-admin';
import { purgeGuildData, runRetentionSweep, type GdprStore } from './gdpr';
import { RETENTION_INTERVAL_MS } from './data-retention';
import { buildShardPlan, isShardCoordinator, ShardedStateMap, ShardIsolationGuard, type ShardPlan } from './sharding';
import { buildOwnerReminder } from './owner-reminder';
import { buildServerHealthSummary } from './server-summary';
import { embedCharterColor, embedCharterTitle } from './embed-charter';
import { routePrefixMessage } from './prefix-router';
import { BlacklistBotGuard, loadPrismaBlacklistGuardState, type BlacklistPrismaLike } from './blacklist-antiraid';
import { BanOperationError, executeGuildBan, executeGuildUnban, listGuildBansForPanel, type BanGuildRef, type GuildBanListing, type GuildBanMutation } from './multi-guild-bans';
import { GuildAdminError, GUILD_CHANNEL_LIST_MAX, GUILD_ROLE_LIST_MAX, executeChannelUpdate, executeRoleCreate, executeRoleUpdate, listGuildChannelsForPanel, listGuildRolesForPanel, type GuildAdminGuildRef, type GuildAdminMutation, type GuildChannelListing, type GuildRoleListing } from './guild-admin';
import type { ServerDiscordFacts } from './server-handover';
import { AI_MENTION_MEMORY, AI_OPEN_TRIAGES, AI_PROPOSALS, AI_PROVIDERS, AI_USAGE_BUDGET, AiRequestLimiter, FALLBACK_MENTION_TEXT, buildMentionMessages, callAiProvider, isAiActive, loadStoredAiConfig, revealAiKey, triageTicketWithAi, type AiExecutionOutcome, type AiGuildRef, type AiPrismaLike, type AiProposedAction, type AiTriageResult } from './ai-assistant';
import {
  buildLicenceBlockPanel,
  buildLicenceNoticePanel,
  buildLicenceRevealPanel,
  buildModPanel,
  buildRoleMenuPanel,
  buildStructuredPanel,
  isStructuredPanelCommand,
  modActionRow,
} from './admin-panels';
import {
  NEUTRAL_PARTNER_PREVIEW,
  buildCachedPartnerEditModal,
  buildPartnerRequestModal,
  buildPartnersLinksPanel,
  dispatchPartnersCommand,
  parsePartnerFicheForm,
  performPartnerActivation,
  performPartnerFicheUpdate,
  performPartnerLinkAction,
  performPartnerResync,
  previewPartnerOwnPub,
  performPartnerRequest,
  recallPartnerCode,
  rememberPartnerProfile,
  type PartnersPanelRuntime,
} from './partners-command';
import { createPartnerInviteProvider, type PartnerInviteGuildLike } from './partners-invite';
import { ackPartnerPanelUpdate, isPartnerChannelSelectInteraction, isPartnerStringSelectInteraction } from './partners-interactions';
import { routeHelpInteraction } from './help-router';
import { EXTENSIONS_REFRESH_ID, EXTENSIONS_API_ID, EXTENSIONS_API_TEST_PREFIX, canManageExtensions, parseExtensionToggleId } from './extensions-panel';
import { botApiCheckResult, botApiStatusText, buildBotApiStatusEmbed, collectBotApiStatus } from './bot-api-status';
import { recordApiTest } from './api-key-admin';
import {
  createDiscordPartnerTransport,
  defaultPartnerChannelSettings,
  loadPartnerChannelSettings,
  processPartnerEvent,
  updatePartnerChannelSettings,
} from './partners-channels';
import { replyPartnerNoticeOnce } from './partners-notices';
import type { PartnerEvent } from '../../../packages/victor-hugo-partners/src/index';

interface RunningBot {
  id: string;
  name: string;
  client: Client;
  startedAt: number;
  prefixEnabled: boolean;
  /** Intent « Server Members » accordé : arrivées, départs, accueil et anti-raid. */
  membersEnabled: boolean;
  licence: string;
  /** Etat de licence evalue au demarrage : ACTIVE, SUSPENDED, EXPIRED, GRACE_PERIOD, VALIDATION_UNAVAILABLE, REVOKED. */
  licenceState: LicenceSnapshot;
  plan: string;
  modules?: ModuleManager;
}

const LICENCE_EXEMPT = new Set(['licence', 'aide', 'help', 'prefixe', 'config', 'setup']);

const moduleStore = new SettingsStore({ name: 'settings.bots' });

let giveawayTimer: ReturnType<typeof setInterval> | null = null;
let retentionTimer: ReturnType<typeof setInterval> | null = null;
const prefixCache = new BoundedCache<string>({ name: 'bots.prefix', ttlMs: 60_000, maxEntries: 5000 });
const prefixPreviewSchema = z.object({ prefix: z.string().min(1).max(3) });
const prefixPreviews = new BoundedCache<{ botId: string; guildId: string; userId: string; expiresAt: number; preview: ConfigPreview<{ prefix: string }> }>({ name: 'bots.prefixPreviews', ttlMs: 120_000, maxEntries: 500 });
const aiLimiter = new AiRequestLimiter();
const automodCache = new BoundedCache<{ automod: boolean; at: number }>({ name: 'bots.automod', ttlMs: 60_000, maxEntries: 5000 });
const moduleCache = new BoundedCache<{ on: boolean; at: number }>({ name: 'bots.modules', ttlMs: 60_000, maxEntries: 5000 });
const ownerCache = new BoundedCache<{ id: string | null; at: number }>({ name: 'bots.owner', ttlMs: 15_000, maxEntries: 2000 });
/** Propriétaire attribué au bot depuis le panneau (portée sentinelle, hors serveur). */
async function botOwner(botId: string): Promise<string | null> {
  const hit = ownerCache.get(botId);
  if (hit && Date.now() - hit.at < 15_000) return hit.id;
  const row = await prisma.moduleSettings.findUnique({ where: { guildId_moduleId: { guildId: '__owner__', moduleId: botId } } }).catch(() => null);
  const v = row ? ((row.settings ?? {}) as any) : null;
  const id = v && typeof v.discordId === 'string' && v.discordId ? v.discordId : null;
  ownerCache.set(botId, { id, at: Date.now() });
  return id;
}
export function clearBotOwnerCache(botId?: string) { if (botId) ownerCache.delete(botId); else ownerCache.clear(); }

const logRoutesCache = new BoundedCache<{ routes: LogRoutes; at: number }>({ name: 'bots.logRoutes', ttlMs: 60_000, maxEntries: 5000 });
async function logRoutesFor(botId: string, guildId: string): Promise<LogRoutes> {
  const key = botId + ':' + guildId;
  const hit = logRoutesCache.get(key);
  if (hit && Date.now() - hit.at < 60000) return hit.routes;
  try {
    const row = await (prisma as any).moduleSettings.findUnique({ where: { guildId_moduleId: { guildId, moduleId: botId + ':logs' } } });
    const routes = normalizeLogRoutes(((row?.settings ?? {}) as Record<string, unknown>).channels);
    logRoutesCache.set(key, { routes, at: Date.now() });
    return routes;
  } catch {
    return {};
  }
}
async function logDestinationFor(botId: string, guildId: string, legacyChannelId: string | null | undefined, category: LogRouteCategory | null): Promise<string | null> {
  return resolveLogChannel({ routes: await logRoutesFor(botId, guildId), legacyChannelId: legacyChannelId ?? null }, category);
}

const MODULES = ['accueil', 'journal', 'niveaux', 'tickets'] as const;
type ModuleName = (typeof MODULES)[number];
export const BUILTIN_MODULES: readonly string[] = MODULES;

export interface AutomodRules {
  invites: boolean;
  links: boolean;
  mentions: number;
  words: string[];
  exemptRoles: string[];
  dryRun: boolean;
}

const DEFAULT_AUTOMOD: AutomodRules = { invites: true, links: false, mentions: 6, words: [], exemptRoles: [], dryRun: false };
const ruleCache = new BoundedCache<{ rules: AutomodRules; at: number }>({ name: 'bots.automodRules', ttlMs: 60_000, maxEntries: 5000 });

function normalizeRules(raw: unknown): AutomodRules {
  const r = (raw ?? {}) as Partial<AutomodRules>;
  return {
    invites: r.invites !== false,
    links: r.links === true,
    mentions: typeof r.mentions === 'number' ? Math.max(0, Math.min(25, r.mentions)) : DEFAULT_AUTOMOD.mentions,
    words: Array.isArray(r.words) ? r.words.filter((w) => typeof w === 'string').slice(0, 200) : [],
    exemptRoles: Array.isArray(r.exemptRoles) ? r.exemptRoles.filter((x) => typeof x === 'string').slice(0, 20) : [],
    dryRun: r.dryRun === true,
  };
}

async function automodRules(botId: string, guildId: string): Promise<AutomodRules> {
  const key = botId + ':' + guildId;
  const hit = ruleCache.get(key);
  if (hit && Date.now() - hit.at < 60000) return hit.rules;
  try {
    const row = await (prisma as any).moduleSettings.findUnique({ where: { guildId_moduleId: { guildId, moduleId: botId + ':automod' } } });
    const rules = normalizeRules(row?.settings);
    ruleCache.set(key, { rules, at: Date.now() });
    return rules;
  } catch {
    return DEFAULT_AUTOMOD;
  }
}

async function saveAutomodRules(botId: string, guildId: string, rules: AutomodRules): Promise<void> {
  await (prisma as any).moduleSettings.upsert({
    where: { guildId_moduleId: { guildId, moduleId: botId + ':automod' } },
    update: { settings: rules as any },
    create: { guildId, moduleId: botId + ':automod', enabled: true, settings: rules as any },
  });
  ruleCache.set(botId + ':' + guildId, { rules, at: Date.now() });
}

const ticketCache = new BoundedCache<{ categoryId: string | null; at: number }>({ name: 'bots.tickets', ttlMs: 15_000, maxEntries: 5000 });

/** Réglages du module tickets, stockés dans ModuleSettings pour éviter une migration. */
async function ticketSettings(botId: string, guildId: string): Promise<{ categoryId: string | null }> {
  const key = botId + ':' + guildId;
  const hit = ticketCache.get(key);
  if (hit && Date.now() - hit.at < 15000) return { categoryId: hit.categoryId };
  const row = await (prisma as any).moduleSettings
    .findUnique({ where: { guildId_moduleId: { guildId, moduleId: botId + ':tickets' } } })
    .catch(() => null);
  const raw = (row?.settings ?? {}) as Record<string, unknown>;
  const categoryId = typeof raw.categoryId === 'string' && raw.categoryId ? raw.categoryId : null;
  ticketCache.set(key, { categoryId, at: Date.now() });
  return { categoryId };
}

export interface LevelsConfig { min: number; max: number }
const DEFAULT_LEVELS: LevelsConfig = { min: 5, max: 15 };
const levelsCache = new BoundedCache<{ cfg: LevelsConfig; at: number }>({ name: 'bots.levels', ttlMs: 60_000, maxEntries: 5000 });

function normalizeLevels(raw: unknown): LevelsConfig {
  const r = (raw ?? {}) as Partial<LevelsConfig>;
  const min = typeof r.min === 'number' ? Math.max(1, Math.min(100, r.min)) : DEFAULT_LEVELS.min;
  const max = typeof r.max === 'number' ? Math.max(min, Math.min(100, r.max)) : Math.max(min, DEFAULT_LEVELS.max);
  return { min, max };
}

async function levelsConfig(botId: string, guildId: string): Promise<LevelsConfig> {
  const key = botId + ':' + guildId;
  const hit = levelsCache.get(key);
  if (hit && Date.now() - hit.at < 60000) return hit.cfg;
  try {
    const row = await (prisma as any).moduleSettings.findUnique({ where: { guildId_moduleId: { guildId, moduleId: botId + ':levels' } } });
    const cfg = normalizeLevels(row?.settings);
    levelsCache.set(key, { cfg, at: Date.now() });
    return cfg;
  } catch {
    return DEFAULT_LEVELS;
  }
}

async function saveLevelsConfig(botId: string, guildId: string, cfg: LevelsConfig): Promise<void> {
  const clean = normalizeLevels(cfg);
  await (prisma as any).moduleSettings.upsert({
    where: { guildId_moduleId: { guildId, moduleId: botId + ':levels' } },
    update: { settings: clean as any },
    create: { guildId, moduleId: botId + ':levels', enabled: true, settings: clean as any },
  });
  levelsCache.set(botId + ':' + guildId, { cfg: clean, at: Date.now() });
}

export type JournalKind = 'messages' | 'members' | 'salons' | 'moderation';

export interface JournalFlags {
  messages: boolean;
  members: boolean;
  salons: boolean;
  moderation: boolean;
}

const DEFAULT_JOURNAL: JournalFlags = { messages: true, members: true, salons: true, moderation: true };
const journalCache = new BoundedCache<{ flags: JournalFlags; at: number }>({ name: 'bots.journal', ttlMs: 60_000, maxEntries: 5000 });

function normalizeJournal(raw: unknown): JournalFlags {
  const r = (raw ?? {}) as Partial<JournalFlags>;
  return {
    messages: r.messages !== false,
    members: r.members !== false,
    salons: r.salons !== false,
    moderation: r.moderation !== false,
  };
}

async function journalFlags(botId: string, guildId: string): Promise<JournalFlags> {
  const key = botId + ':' + guildId;
  const hit = journalCache.get(key);
  if (hit && Date.now() - hit.at < 60000) return hit.flags;
  try {
    const row = await (prisma as any).moduleSettings.findUnique({ where: { guildId_moduleId: { guildId, moduleId: botId + ':journalfl' } } });
    const flags = normalizeJournal(row?.settings);
    journalCache.set(key, { flags, at: Date.now() });
    return flags;
  } catch {
    return DEFAULT_JOURNAL;
  }
}

async function saveJournalFlags(botId: string, guildId: string, flags: JournalFlags): Promise<void> {
  await (prisma as any).moduleSettings.upsert({
    where: { guildId_moduleId: { guildId, moduleId: botId + ':journalfl' } },
    update: { settings: flags as any },
    create: { guildId, moduleId: botId + ':journalfl', enabled: true, settings: flags as any },
  });
  journalCache.set(botId + ':' + guildId, { flags, at: Date.now() });
}

export async function journalOn(botId: string, guildId: string, kind: JournalKind): Promise<boolean> {
  const flags = await journalFlags(botId, guildId);
  return flags[kind];
}

export interface AntiraidState {
  enabled: boolean;
  joinsPerMinute: number;
}

const DEFAULT_ANTIRAID: AntiraidState = { enabled: false, joinsPerMinute: 8 };
const antiraidCache = new BoundedCache<{ state: AntiraidState; at: number }>({ name: 'bots.antiraid', ttlMs: 60_000, maxEntries: 5000 });
const joinTracker = new Map<string, number[]>();

async function antiraidState(botId: string, guildId: string): Promise<AntiraidState> {
  const key = botId + ':' + guildId;
  const hit = antiraidCache.get(key);
  if (hit && Date.now() - hit.at < 60000) return hit.state;
  try {
    const row = await (prisma as any).moduleSettings.findUnique({ where: { guildId_moduleId: { guildId, moduleId: botId + ':antiraid' } } });
    const s = (row?.settings ?? {}) as Partial<AntiraidState>;
    const state: AntiraidState = {
      enabled: s.enabled === true,
      joinsPerMinute: typeof s.joinsPerMinute === 'number' ? Math.max(3, Math.min(50, s.joinsPerMinute)) : DEFAULT_ANTIRAID.joinsPerMinute,
    };
    antiraidCache.set(key, { state, at: Date.now() });
    return state;
  } catch {
    return DEFAULT_ANTIRAID;
  }
}

async function saveAntiraid(botId: string, guildId: string, state: AntiraidState): Promise<void> {
  const where = { guildId_moduleId: { guildId, moduleId: botId + ':antiraid' } };
  // On fusionne : le module antiraid stocke d'autres réglages (action, rôle, liste de confiance...).
  const row = await (prisma as any).moduleSettings.findUnique({ where }).catch(() => null);
  const merged = { ...((row?.settings ?? {}) as Record<string, unknown>), ...state };
  await (prisma as any).moduleSettings.upsert({
    where,
    update: { settings: merged as any },
    create: { guildId, moduleId: botId + ':antiraid', enabled: true, settings: merged as any },
  });
  antiraidCache.set(botId + ':' + guildId, { state, at: Date.now() });
}

async function moduleOn(botId: string, guildId: string, name: string): Promise<boolean> {
  const key = botId + ':' + guildId + ':' + name;
  const hit = moduleCache.get(key);
  if (hit && Date.now() - hit.at < 60000) return hit.on;
  try {
    const row = await (prisma as any).moduleSettings.findUnique({ where: { guildId_moduleId: { guildId, moduleId: botId + ':' + name } } });
    const on = row ? Boolean(row.enabled) : true;
    moduleCache.set(key, { on, at: Date.now() });
    return on;
  } catch {
    return true;
  }
}

async function prefixFor(botId: string, guildId: string, fallback: string) {
  const key = botId + ':' + guildId;
  const hit = prefixCache.get(key);
  if (hit) return hit;
  try {
    const row = await prisma.guildConfig.findUnique({ where: { botId_guildId: { botId, guildId } } });
    const p = row?.prefix ?? fallback;
    prefixCache.set(key, p);
    return p;
  } catch {
    return fallback;
  }
}

/** Un client Discord par bot enregistre, avec ses commandes prefixe et slash. */
export class BotRunner {
  private running = new Map<string, RunningBot>();
  private cut = new Map<string, Set<string>>();
  private partnersRuntime: PartnersPanelRuntime | null = null;
  private readonly moduleAlertThrottle = new AlertThrottle(5 * 60_000);
  private readonly invalidTokenGuard = new InvalidTokenGuard();
  private readonly shardPlan: ShardPlan;
  private readonly shardGuard: ShardIsolationGuard;
  private readonly spamCache: ShardedStateMap<number[]>;
  private readonly pilotageAudit = new PilotageAuditTrail({ maxEntries: 200 });
  private readonly blacklistGuard = new BlacklistBotGuard(({ botId, guildId }) => loadPrismaBlacklistGuardState(prisma as unknown as BlacklistPrismaLike, botId, guildId), { register: false });

  constructor(private logger: Logger, options: { shardGuard?: ShardIsolationGuard; shardPlan?: ShardPlan } = {}) {
    this.shardPlan = options.shardPlan ?? buildShardPlan();
    this.shardGuard = options.shardGuard ?? new ShardIsolationGuard(this.shardPlan);
    this.spamCache = new ShardedStateMap<number[]>(this.shardPlan, 'automod-spam', 5000);
  }

  /** Branche le runtime partenariats pour le panneau interactif ?partenariat. */
  setPartnersRuntime(runtime: PartnersPanelRuntime | null) {
    this.partnersRuntime = runtime;
  }

  /** Reçoit les événements Partenariats et les distribue aux salons persistés du serveur. */
  async handlePartnerEvent(event: PartnerEvent): Promise<void> {
    try {
      const guildId = String(event.guild_id ?? '').trim();
      if (!guildId) return;
      const ownership = this.shardGuard.ownership(guildId);
      if (!ownership.owned) {
        this.logger.info('Evenement Partenariats ignore (shard etranger)', { guildId, shardId: ownership.shardId, reason: ownership.reason });
        return;
      }
      for (const bot of this.running.values()) {
        const guild = bot.client.guilds.cache.get(guildId);
        if (!guild) continue;
        await processPartnerEvent(event, { transport: createDiscordPartnerTransport(guild), guard: this.shardGuard });
        return;
      }
    } catch (err) {
      this.logger.warn('Evenement Partenariats ignore', { error: String(err) });
    }
  }

  list() {
    return [...this.running.values()].map((b) => ({
      id: b.id,
      name: b.name,
      tag: b.client.user?.tag ?? null,
      guilds: b.client.guilds.cache.size,
      guildList: [...b.client.guilds.cache.values()].map((g) => g.name),
      ready: b.client.isReady(),
      startedAt: b.startedAt,
      prefixEnabled: b.prefixEnabled,
      membersEnabled: b.membersEnabled,
      pingMs: Math.round(b.client.ws.ping),
      licence: maskLicenceKey(b.licence),
      licenceState: b.licenceState,
      plan: b.plan,
    }));
  }

  /** Modules réellement chargés par les gestionnaires des bots en ligne (lu par /health). */
  loadedModules(): Array<{ id: string; version: string; cut: boolean }> {
    const out: Array<{ id: string; version: string; cut: boolean }> = [];
    const seen = new Set<string>();
    for (const b of this.running.values()) {
      for (const m of b.modules?.list() ?? []) {
        if (seen.has(m.id)) continue;
        seen.add(m.id);
        out.push({ id: m.id, version: m.version, cut: m.cut });
      }
    }
    return out;
  }

  /** Diagnostic borne des commandes slash ignorees (V2-101), lu par /health et /api/diagnostics. */
  slashDiagnostic(): SlashDiagnostic {
    for (const b of this.running.values()) {
      const moduleCommands = b.modules?.commandsJson();
      if (moduleCommands && moduleCommands.length) {
        return summarizeSlashPlan(planSlashSync({ moduleCommands, botCommands: SLASH_JSON }));
      }
    }
    return documentedSlashDiagnostic();
  }

  /** Rapport de sante borne des modules charges par les gestionnaires des bots en ligne. */
  moduleHealthReport(now: number = Date.now()): ModuleHealthReport {
    const reports: ModuleHealthReport[] = [];
    for (const b of this.running.values()) if (b.modules) reports.push(b.modules.healthReport(now));
    return mergeModuleHealthReports(reports);
  }

  /** Dernieres actions client privilegiees tracees en memoire, bornees et masquees. */
  pilotageAuditSnapshot(limit: number = 20) {
    return this.pilotageAudit.list(limit);
  }

  /** Resume sans identifiant des actions client tracees, expose dans le rapport de pilotage. */
  pilotageAuditSummary() {
    return this.pilotageAudit.summary();
  }

  private recordClientCommand(
    botId: string,
    actorId: string,
    guildId: string | null,
    cmd: { name: string; category?: string; owner?: boolean; permission?: unknown },
    outcome: 'succeeded' | 'denied' | 'failed',
    source: 'prefix' | 'slash',
    detail?: string,
  ) {
    const privileged = Boolean(cmd.owner || cmd.permission || cmd.category === 'Administration' || cmd.category === 'Owner' || cmd.category === 'Moderation');
    if (!privileged) return;
    try {
      const action = 'client.command.' + cmd.name;
      this.pilotageAudit.record({ actorId, action, target: guildId, guildId, source: 'command', outcome, detail });
      void prisma.auditLog.create({
        data: {
          actorId,
          action,
          target: guildId,
          details: { botId, guildId, command: cmd.name, outcome, source } as never,
        },
      }).catch(() => {});
    } catch { /* audit best effort, jamais bloquant */ }
  }

  isRunning(id: string) {
    return this.running.has(id);
  }

  private async loadModules(botId: string) {
    try {
      const rows = await prisma.botModule.findMany({ where: { botId } });
      const off = new Set<string>();
      for (const r of rows) if (!r.enabled) off.add(r.name);
      this.cut.set(botId, off);
    } catch {
      this.cut.set(botId, new Set());
    }
  }

  /** Met a jour le plan et l'etat de licence en memoire sans redemarrer le bot. */
  refreshLicence(id: string, row: { licenceKey?: string | null; plan?: string | null; licenceStatus?: string | null; licenceValidUntil?: Date | null; licenceGraceUntil?: Date | null; licenceReason?: string | null; licenceRevokedAt?: Date | null }) {
    const bot = this.running.get(id);
    if (!bot) return false;
    if (row.licenceKey !== undefined) bot.licence = row.licenceKey ?? '';
    if (row.plan) bot.plan = row.plan;
    bot.licenceState = evaluateLicence({
      status: row.licenceStatus, validUntil: row.licenceValidUntil, graceUntil: row.licenceGraceUntil,
      revokedAt: row.licenceRevokedAt, reason: row.licenceReason,
    });
    return true;
  }

  /** Envoie la cle complete uniquement en message prive au proprietaire attribue. */
  async sendLicenceDm(botId: string) {
    const bot = this.running.get(botId);
    if (!bot) throw new Error('bot hors ligne : demarre-le pour envoyer la cle en MP');
    const ownerId = await botOwner(botId);
    if (!ownerId) throw new Error('aucun proprietaire attribue : attribue le proprietaire dans le panneau');
    if (!bot.licence) throw new Error('aucune cle de licence liee a ce bot');
    const user = await bot.client.users.fetch(ownerId).catch(() => null);
    if (!user) throw new Error('proprietaire introuvable sur Discord');
    await user.send({ embeds: [toEmbed({
      title: 'Licence de ' + bot.name,
      description: 'Cle complete : \u0060' + bot.licence + '\u0060',
      fields: [
        { name: 'Plan', value: bot.plan, inline: true },
        { name: 'Etat', value: bot.licenceState.state, inline: true },
      ],
      footer: 'Message prive - ne partage pas cette cle',
    })] });
    return { sent: true, owner: ownerId };
  }

  async moduleOn(botId: string, name: string): Promise<boolean> {
    let off = this.cut.get(botId);
    if (!off) { await this.loadModules(botId); off = this.cut.get(botId); }
    return !(off && off.has(name));
  }

  async setModule(botId: string, name: string, enabled: boolean) {
    await prisma.botModule.upsert({
      where: { botId_name: { botId, name } },
      update: { enabled },
      create: { botId, name, enabled },
    });
    const off = this.cut.get(botId) ?? new Set<string>();
    if (enabled) off.delete(name); else off.add(name);
    this.cut.set(botId, off);
    return { name, enabled };
  }

  /** Modules charges par les bots en ligne : alimente le champ modules de /health. */
  async moduleHealth(): Promise<Array<{ id: string; version: string; cut: boolean }>> {
    const running = [...this.running.values()];
    if (!running.length) return [];
    let version = '0.1.0';
    try {
      const rows = await prisma.bot.findMany({ where: { id: { in: running.map((b) => b.id) } } });
      const first = rows[0];
      if (first?.version) version = first.version;
    } catch { /* base indisponible : on garde la version par defaut */ }
    return MODULES.map((name) => ({
      id: name,
      version,
      cut: running.some((b) => Boolean(this.cut.get(b.id)?.has(name))),
    }));
  }

  /** Verification reelle des salons et roles enregistres, serveur par serveur. */
  async diagnostics(botId: string) {
    const bot = this.running.get(botId);
    if (!bot) throw new Error('bot hors ligne');
    const guilds = [...bot.client.guilds.cache.values()];
    const checks: Array<{ guild: string; guildId: string; zone: string; etat: 'ok' | 'absent' | 'casse'; detail: string }> = [];
    for (const guild of guilds) {
      const cfg = await prisma.guildConfig.findUnique({ where: { botId_guildId: { botId, guildId: guild.id } } }).catch(() => null);
      const channel = (id: string | null | undefined) => (id ? guild.channels.cache.get(id) ?? null : null);
      const accueil = channel(cfg?.welcomeChannelId);
      checks.push({
        guild: guild.name, guildId: guild.id, zone: 'salon accueil',
        etat: !cfg?.welcomeChannelId ? 'absent' : accueil ? 'ok' : 'casse',
        detail: !cfg?.welcomeChannelId ? 'aucun salon enregistre' : accueil ? '#' + accueil.name : 'salon ' + cfg.welcomeChannelId + ' introuvable dans Discord',
      });
      const logs = channel(cfg?.logChannelId);
      checks.push({
        guild: guild.name, guildId: guild.id, zone: 'salon journal',
        etat: !cfg?.logChannelId ? 'absent' : logs ? 'ok' : 'casse',
        detail: !cfg?.logChannelId ? 'aucun salon enregistre' : logs ? '#' + logs.name : 'salon ' + cfg.logChannelId + ' introuvable dans Discord',
      });
      const reglement = await prisma.moduleSettings.findUnique({ where: { guildId_moduleId: { guildId: guild.id, moduleId: botId + ':reglement' } } }).catch(() => null);
      const rset = (reglement?.settings ?? {}) as Record<string, unknown>;
      if (!reglement) {
        checks.push({ guild: guild.name, guildId: guild.id, zone: 'reglement', etat: 'absent', detail: 'module sans configuration enregistree' });
      } else {
        const rch = channel(typeof rset.channelId === 'string' ? rset.channelId : null);
        const rrole = typeof rset.roleId === 'string' ? guild.roles.cache.get(rset.roleId) ?? null : null;
        checks.push({ guild: guild.name, guildId: guild.id, zone: 'reglement salon', etat: rch ? 'ok' : 'casse', detail: rch ? '#' + rch.name : 'salon introuvable' });
        checks.push({ guild: guild.name, guildId: guild.id, zone: 'reglement role', etat: rrole ? 'ok' : 'casse', detail: rrole ? rrole.name : 'role introuvable' });
      }
      const rrs = await prisma.reactionRole.findMany({ where: { botId, guildId: guild.id } }).catch(() => []);
      if (!rrs.length) {
        checks.push({ guild: guild.name, guildId: guild.id, zone: 'roles a reaction', etat: 'absent', detail: 'aucun role a reaction configure' });
      }
      for (const rr of rrs) {
        const role = guild.roles.cache.get(rr.roleId);
        const ch = guild.channels.cache.get(rr.channelId);
        checks.push({
          guild: guild.name, guildId: guild.id, zone: 'role a reaction ' + rr.emoji,
          etat: role && ch ? 'ok' : 'casse',
          detail: (role ? 'role ' + role.name : 'role ' + rr.roleId + ' introuvable') + ' / ' + (ch ? 'salon ' + ch.name : 'salon introuvable'),
        });
      }
    }
    return { bot: bot.name, guilds: guilds.length, checks };
  }

  /** Envoie un message de test dans le salon de journal pour prouver que la chaine fonctionne. */
  async journalTest(botId: string, guildId: string) {
    const bot = this.running.get(botId);
    if (!bot) throw new Error('bot hors ligne');
    const guild = bot.client.guilds.cache.get(guildId);
    if (!guild) throw new Error('serveur introuvable');
    const cfg = await prisma.guildConfig.findUnique({ where: { botId_guildId: { botId, guildId } } }).catch(() => null);
    if (!cfg?.logChannelId) throw new Error('aucun salon de journal configure');
    const ch = guild.channels.cache.get(cfg.logChannelId);
    if (!ch || !ch.isTextBased()) throw new Error('salon ' + cfg.logChannelId + ' introuvable ou non textuel');
    const sent = await ch.send({ embeds: [toEmbed({ title: 'Test du journal', description: 'Verification envoyee depuis le panneau le ' + new Date().toISOString(), footer: 'n0mit GestionBot -Ext' })] });
    await prisma.botEvent.create({ data: { botId, kind: 'ok', message: 'test du journal reussi dans ' + guild.name } }).catch(() => {});
    return { guild: guild.name, channel: ch.name, channelId: ch.id, messageId: sent.id };
  }

  async remind(botId: string, guildId: string) {
    const bot = this.running.get(botId);
    if (!bot) throw new Error('demarre le bot avant de demander un rappel');
    const guild = bot.client.guilds.cache.get(guildId);
    if (!guild) throw new Error('serveur introuvable pour ce bot');
    const cfg = await prisma.guildConfig.findUnique({ where: { botId_guildId: { botId, guildId } } }).catch(() => null);
    const owner = await guild.fetchOwner();
    const publicUrl = process.env.PUBLIC_URL || 'https://nomite-bot-aeus.onrender.com';
    const reminder = buildOwnerReminder({
      botName: bot.name, guildName: guild.name, prefix: cfg?.prefix ?? '!', onboarded: Boolean(cfg?.onboarded),
      welcomeChannelId: cfg?.welcomeChannelId, logChannelId: cfg?.logChannelId,
      licenceMasked: maskLicenceKey(bot.licence), plan: bot.plan, licenceState: bot.licenceState,
      dashboardUrl: publicUrl + '/bot/' + bot.id,
    });
    await owner.send({ embeds: [toEmbed(reminder)] });
    return { sent: true, guild: guild.name, missing: reminder.missing, ready: reminder.ready };
  }

  channelsOf(botId: string, guildId: string) {
    const bot = this.running.get(botId);
    if (!bot) throw new Error('bot hors ligne');
    const guild = bot.client.guilds.cache.get(guildId);
    if (!guild) throw new Error('serveur introuvable');
    return guild.channels.cache
      .filter((c) => c.type === 0 || c.type === 5)
      .sort((a, b) => a.position - b.position)
      .map((c) => ({ id: c.id, name: c.name }));
  }

  rolesOf(botId: string, guildId: string) {
    const bot = this.running.get(botId);
    if (!bot) throw new Error('bot hors ligne');
    const guild = bot.client.guilds.cache.get(guildId);
    if (!guild) throw new Error('serveur introuvable');
    return guild.roles.cache
      .filter((r) => r.name !== '@everyone')
      .sort((a, b) => b.position - a.position)
      .map((r) => ({ id: r.id, name: r.name, members: r.members.size, color: r.hexColor }));
  }

  async announce(botId: string, guildId: string, channelId: string, text: string) {
    const bot = this.running.get(botId);
    if (!bot) throw new Error('bot hors ligne');
    const guild = bot.client.guilds.cache.get(guildId);
    if (!guild) throw new Error('serveur introuvable');
    const ch = guild.channels.cache.get(channelId);
    if (!ch || !ch.isTextBased() || !('send' in ch)) throw new Error('salon introuvable ou non textuel');
    const clean = String(text ?? '').trim().slice(0, 1900);
    if (!clean) throw new Error('message vide');
    await (ch as any).send({ embeds: [toEmbed({ title: 'Annonce', description: clean, footer: guild.name })] });
    void prisma.botEvent.create({ data: { botId, kind: 'admin', message: 'annonce publiee dans #' + ch.name } }).catch(() => {});
    return { channel: '#' + ch.name };
  }

  async setRole(botId: string, guildId: string, userId: string, roleId: string, action: 'add' | 'remove') {
    const bot = this.running.get(botId);
    if (!bot) throw new Error('bot hors ligne');
    const guild = bot.client.guilds.cache.get(guildId);
    if (!guild) throw new Error('serveur introuvable');
    const me = guild.members.me;
    if (!me) throw new Error('membre du bot introuvable');
    const role = guild.roles.cache.get(roleId) ?? (await guild.roles.fetch(roleId).catch(() => null));
    if (!role) throw new Error('role introuvable');
    if (role.position >= me.roles.highest.position) throw new Error('ce role est au-dessus du bot');
    const member = await guild.members.fetch(userId).catch(() => null);
    if (!member) throw new Error('membre introuvable');
    if (action === 'remove') await member.roles.remove(role);
    else await member.roles.add(role);
    void prisma.botEvent.create({ data: { botId, kind: 'admin', message: (action === 'remove' ? 'role retire : ' : 'role ajoute : ') + role.name + ' a ' + member.user.tag } }).catch(() => {});
    return { member: member.user.tag, role: role.name, action };
  }

  async leaveGuild(botId: string, guildId: string) {
    const bot = this.running.get(botId);
    if (!bot) throw new Error('bot hors ligne');
    const guild = bot.client.guilds.cache.get(guildId);
    if (!guild) throw new Error('serveur introuvable');
    const name = guild.name;
    await guild.leave();
    await prisma.guildConfig.delete({ where: { botId_guildId: { botId, guildId } } }).catch(() => {});
    return { left: true, name };
  }

  clearPrefix(botId: string, guildId: string) {
    prefixCache.delete(botId + ':' + guildId);
  }

  guildsOf(id: string): Array<{ id: string; name: string; members: number }> {
    const b = this.running.get(id);
    if (!b) return [];
    return b.client.guilds.cache.map((g) => ({ id: g.id, name: g.name, members: g.memberCount }));
  }

  /** V2-89 - serveurs moderables, un representant par serveur (bot avec permission prioritaire). */
  moderationGuilds(): BanGuildRef[] {
    const byGuild = new Map<string, BanGuildRef[]>();
    for (const b of this.running.values()) {
      if (!b.client.isReady()) continue;
      for (const g of b.client.guilds.cache.values()) {
        const me = g.members.me;
        let canBan = false;
        try {
          canBan = Boolean(me && (me.permissions.has(PermissionFlagsBits.BanMembers) || me.permissions.has(PermissionFlagsBits.Administrator)));
        } catch { canBan = false; }
        const ref: BanGuildRef = { botId: b.id, botName: b.name, guildId: g.id, guildName: g.name, memberCount: g.memberCount, canBan };
        const arr = byGuild.get(g.id) ?? [];
        arr.push(ref);
        byGuild.set(g.id, arr);
      }
    }
    const out: BanGuildRef[] = [];
    for (const arr of byGuild.values()) out.push(arr.find((x) => x.canBan) ?? arr[0]!);
    return out.sort((a, b) => a.guildName.localeCompare(b.guildName) || a.guildId.localeCompare(b.guildId));
  }

  private guildForBan(botId: string, guildId: string) {
    const bot = this.running.get(botId);
    if (!bot) throw new BanOperationError('bot_offline', 'bot hors ligne', 409);
    const guild = bot.client.guilds.cache.get(guildId);
    if (!guild) throw new BanOperationError('guild_not_found', 'serveur introuvable pour ce bot', 404);
    return { bot, guild };
  }

  /** V2-89 - liste bornee des bannis Discord d un serveur, controlee par permission. */
  async listGuildBans(botId: string, guildId: string, limit: number): Promise<GuildBanListing> {
    const { guild } = this.guildForBan(botId, guildId);
    return listGuildBansForPanel(guild, limit);
  }

  /** V2-89 - bannissement borne avec permission, hierarchie, dry-run et journal bot. */
  async banGuildMember(botId: string, guildId: string, userId: string, reason: string, options: { dryRun?: boolean } = {}): Promise<GuildBanMutation> {
    const { guild } = this.guildForBan(botId, guildId);
    const out = await executeGuildBan(guild, userId, reason, options);
    if (options.dryRun !== true) void prisma.botEvent.create({ data: { botId, kind: 'admin', message: 'bannissement administrateur via panneau' } }).catch(() => {});
    return { ...out, botId, guildId, guildName: guild.name, userId };
  }

  /** V2-89 - debannissement borne avec permission, gestion not_banned, dry-run et journal bot. */
  async unbanGuildMember(botId: string, guildId: string, userId: string, reason: string, options: { dryRun?: boolean } = {}): Promise<GuildBanMutation> {
    const { guild } = this.guildForBan(botId, guildId);
    const out = await executeGuildUnban(guild, userId, reason, options);
    if (options.dryRun !== true) void prisma.botEvent.create({ data: { botId, kind: 'admin', message: 'debannissement administrateur via panneau' } }).catch(() => {});
    return { ...out, botId, guildId, guildName: guild.name, userId };
  }

  /** V2-90 - serveurs gerables (salons et roles), un representant par serveur. */
  guildAdminGuilds(): GuildAdminGuildRef[] {
    const byGuild = new Map<string, GuildAdminGuildRef[]>();
    for (const b of this.running.values()) {
      if (!b.client.isReady()) continue;
      for (const g of b.client.guilds.cache.values()) {
        const me = g.members.me;
        let canManageChannels = false;
        let canManageRoles = false;
        try {
          canManageChannels = Boolean(me && (me.permissions.has(PermissionFlagsBits.ManageChannels) || me.permissions.has(PermissionFlagsBits.Administrator)));
          canManageRoles = Boolean(me && (me.permissions.has(PermissionFlagsBits.ManageRoles) || me.permissions.has(PermissionFlagsBits.Administrator)));
        } catch { canManageChannels = false; canManageRoles = false; }
        const ref: GuildAdminGuildRef = { botId: b.id, botName: b.name, guildId: g.id, guildName: g.name, memberCount: g.memberCount, canManageChannels, canManageRoles };
        const arr = byGuild.get(g.id) ?? [];
        arr.push(ref);
        byGuild.set(g.id, arr);
      }
    }
    const out: GuildAdminGuildRef[] = [];
    for (const arr of byGuild.values()) out.push(arr.find((x) => x.canManageChannels && x.canManageRoles) ?? arr.find((x) => x.canManageChannels || x.canManageRoles) ?? arr[0]!);
    return out.sort((a, b) => a.guildName.localeCompare(b.guildName) || a.guildId.localeCompare(b.guildId));
  }

  /** V2-97 - faits Discord bornes pour le rapport de passation, sans secret. */
  serverFactsOf(botId: string, guildId: string): ServerDiscordFacts {
    const { bot, guild } = this.guildForAdmin(botId, guildId);
    const me = guild.members.me;
    if (!me) throw new GuildAdminError('bot_offline', 'Membre du bot introuvable sur ce serveur', 409);
    let permissions: string[] = [];
    let administrator = false;
    try {
      permissions = typeof me.permissions?.toArray === 'function' ? me.permissions.toArray() : [];
      administrator = Boolean(me.permissions?.has?.(PermissionFlagsBits.Administrator));
    } catch { permissions = []; administrator = false; }
    const highest = me.roles?.highest;
    const roles: ServerDiscordFacts['roles'] = [];
    try {
      for (const r of guild.roles.cache.values()) {
        roles.push({ id: String(r.id), name: String(r.name ?? 'role'), position: Number(r.position ?? 0) || 0, managed: r.managed === true, everyone: r.id === guild.id });
      }
    } catch { /* cache indisponible : liste vide */ }
    const channels: ServerDiscordFacts['channels'] = [];
    try {
      for (const c of guild.channels.cache.values()) {
        const type = Number(c.type ?? 0);
        if (type !== 0 && type !== 4 && type !== 5) continue;
        channels.push({ id: String(c.id), name: String(c.name ?? 'salon'), type, parentId: c.parentId ? String(c.parentId) : null });
      }
    } catch { /* cache indisponible : liste vide */ }
    return {
      botId,
      botName: String(bot.name ?? botId),
      guildId: String(guild.id),
      guildName: String(guild.name ?? guildId),
      memberCount: Number(guild.memberCount ?? 0) || 0,
      permissions,
      administrator,
      highestRolePosition: Number(highest?.position ?? 0) || 0,
      highestRoleName: String(highest?.name ?? ''),
      highestRoleId: highest?.id ? String(highest.id) : undefined,
      roles,
      channels,
    };
  }

  private guildForAdmin(botId: string, guildId: string) {
    const bot = this.running.get(botId);
    if (!bot) throw new GuildAdminError('bot_offline', 'bot hors ligne', 409);
    const guild = bot.client.guilds.cache.get(guildId);
    if (!guild) throw new GuildAdminError('guild_not_found', 'serveur introuvable pour ce bot', 404);
    return { bot, guild };
  }

  /** V2-90 - liste bornee des salons d un serveur, controlee par permission. */
  async listGuildChannels(botId: string, guildId: string): Promise<GuildChannelListing> {
    const { guild } = this.guildForAdmin(botId, guildId);
    return listGuildChannelsForPanel(guild, GUILD_CHANNEL_LIST_MAX);
  }

  /** V2-90 - liste bornee des roles d un serveur, controlee par permission et hierarchie. */
  async listGuildRoles(botId: string, guildId: string): Promise<GuildRoleListing> {
    const { guild } = this.guildForAdmin(botId, guildId);
    return listGuildRolesForPanel(guild, GUILD_ROLE_LIST_MAX);
  }

  /** V2-90 - modification bornee d un salon avec dry-run et journal bot. */
  async updateGuildChannel(botId: string, guildId: string, channelId: string, input: Record<string, unknown>, options: { dryRun?: boolean } = {}): Promise<GuildAdminMutation> {
    const { guild } = this.guildForAdmin(botId, guildId);
    const out = await executeChannelUpdate(guild, channelId, input, { dryRun: options.dryRun, botId, guildId, guildName: guild.name });
    if (options.dryRun !== true) void prisma.botEvent.create({ data: { botId, kind: 'admin', message: 'salon modifie administrateur via panneau' } }).catch(() => {});
    return out;
  }

  /** V2-90 - creation bornee d un role avec dry-run et journal bot. */
  async createGuildRole(botId: string, guildId: string, input: Record<string, unknown>, options: { dryRun?: boolean } = {}): Promise<GuildAdminMutation> {
    const { guild } = this.guildForAdmin(botId, guildId);
    const out = await executeRoleCreate(guild, input, { dryRun: options.dryRun, botId, guildId, guildName: guild.name });
    if (options.dryRun !== true) void prisma.botEvent.create({ data: { botId, kind: 'admin', message: 'role cree administrateur via panneau' } }).catch(() => {});
    return out;
  }

  /** V2-90 - modification bornee d un role avec dry-run et journal bot. */
  async updateGuildRole(botId: string, guildId: string, roleId: string, input: Record<string, unknown>, options: { dryRun?: boolean } = {}): Promise<GuildAdminMutation> {
    const { guild } = this.guildForAdmin(botId, guildId);
    const out = await executeRoleUpdate(guild, roleId, input, { dryRun: options.dryRun, botId, guildId, guildName: guild.name });
    if (options.dryRun !== true) void prisma.botEvent.create({ data: { botId, kind: 'admin', message: 'role modifie administrateur via panneau' } }).catch(() => {});
    return out;
  }

  /** V2-91 - reponse IA opt-in aux mentions du bot, bornee et sans secret. */
  private async handleAiMention(bot: RunningBot, msg: Message): Promise<void> {
    if (!msg.guild) return;
    const config = await loadStoredAiConfig(prisma as unknown as AiPrismaLike, bot.id, msg.guild.id);
    if (!isAiActive(config)) return;
    const limiterKey = bot.id + ':' + msg.guild.id + ':' + msg.author.id;
    if (!aiLimiter.consume(limiterKey, config).ok) return;
    const key = revealAiKey(config, process.env.BOT_ENCRYPTION_KEY);
    if (!key) return;
    const botId = bot.client.user?.id ?? '';
    const question = String(msg.content ?? '').replace(new RegExp('<@!?' + botId + '>', 'g'), '').trim();
    if (!question) return;
    const memoryKey = AI_MENTION_MEMORY.key(bot.id, msg.guild.id, msg.channelId);
    const history = AI_MENTION_MEMORY.history(memoryKey);
    const res = await callAiProvider({ config, apiKey: key, messages: buildMentionMessages(config, { guildName: msg.guild.name, channelName: (msg.channel as any).name ?? 'salon', authorName: msg.author.username, question }, history), usage: { botId: bot.id, guildId: msg.guild.id } }).catch(() => null);
    if (res && res.ok) {
      const text = res.text.replace(/@(everyone|here)/gi, '[$1]').slice(0, 1200).trim();
      if (text) {
        AI_MENTION_MEMORY.remember(memoryKey, 'user', question);
        AI_MENTION_MEMORY.remember(memoryKey, 'assistant', text);
        await msg.reply({ content: text, allowedMentions: { parse: [] } }).catch(() => {});
      }
      return;
    }
    if (res && !res.ok && res.code === 'quota_exceeded') return;
    await msg.reply({ content: FALLBACK_MENTION_TEXT, allowedMentions: { parse: [] } }).catch(() => {});
  }

  /** V2-91 - liste bornee des serveurs disponibles pour la configuration IA. */
  aiGuilds(): AiGuildRef[] {
    const out: AiGuildRef[] = [];
    for (const bot of this.running.values()) {
      for (const guild of bot.client.guilds.cache.values()) {
        out.push({ botId: bot.id, botName: bot.name, guildId: guild.id, guildName: guild.name, memberCount: guild.memberCount });
      }
    }
    return out.sort((a, b) => (a.guildName ?? '').localeCompare(b.guildName ?? '') || a.guildId.localeCompare(b.guildId));
  }

  /** V2-91 - triage IA d un ticket pour le staff, avec proposition non executee. */
  async aiTriageTicket(botId: string, guildId: string, ticketId: string): Promise<AiTriageResult> {
    const config = await loadStoredAiConfig(prisma as unknown as AiPrismaLike, botId, guildId);
    const ticket = await (prisma as any).ticket.findFirst({ where: { id: ticketId, botId, guildId }, include: { events: { orderBy: { createdAt: 'asc' }, take: 30 } } }).catch(() => null);
    if (!ticket) return { ok: false, ticketId, triage: { summary: 'Ticket introuvable.', category: 'autre', priority: 'normale', needsStaff: true, suggestedReply: null, proposedAction: null }, error: { code: 'ticket_not_found', message: 'ticket introuvable' } };
    const events = Array.isArray(ticket.events) ? ticket.events : [];
    const messages = events.map((e: any) => ({ author: String(e.actorId ?? e.type ?? 'systeme'), content: String(e.payload && typeof e.payload === 'object' ? (e.payload.content ?? e.payload.text ?? e.type) : e.type ?? '') }));
    if (messages.length === 0) messages.push({ author: String(ticket.userId ?? 'auteur'), content: String(ticket.subject ?? 'ticket') });
    const key = revealAiKey(config, process.env.BOT_ENCRYPTION_KEY);
    if (!isAiActive(config) || !key) {
      return { ok: false, ticketId, subject: ticket.subject, channelId: ticket.channelId, messageCount: messages.length, triage: { summary: 'IA non configuree.', category: 'autre', priority: 'normale', needsStaff: true, suggestedReply: null, proposedAction: null }, error: { code: 'not_configured', message: 'IA non configuree' } };
    }
    const res = await triageTicketWithAi({ config, apiKey: key, ticket: { id: ticket.id, subject: ticket.subject ?? '', status: ticket.status ?? 'open', messages }, usage: { botId, guildId } });
    let proposalId: string | null = null;
    if (res.triage.proposedAction) {
      const proposed = AI_PROPOSALS.propose({ botId, guildId, ticketId: ticket.id, action: res.triage.proposedAction, actor: { userId: 'staff-panel', canManageChannels: true } });
      if (proposed.ok) proposalId = proposed.entry.id;
    }
    return { ok: res.ok, ticketId: ticket.id, subject: ticket.subject, channelId: ticket.channelId, messageCount: messages.length, triage: res.triage, error: res.error, proposalId };
  }

  /** V2-92 - execute une proposition deja approuvee, dans un perimetre borne et avec re-controle des permissions cible. */
  async aiExecuteProposal(input: { botId: string; guildId: string; ticketId: string | null; action: AiProposedAction; actor: { userId: string; canManageChannels: boolean; supportRoleId?: string | null; roleIds?: string[] } }): Promise<AiExecutionOutcome> {
    try {
      const bot = this.running.get(input.botId);
      if (!bot) return { ok: false, code: 'bot_offline', message: 'bot hors ligne' };
      const guild = bot.client.guilds.cache.get(input.guildId);
      if (!guild) return { ok: false, code: 'guild_not_found', message: 'serveur introuvable pour ce bot' };
      if (!input.ticketId) return { ok: false, code: 'ticket_not_found', message: 'ticket introuvable' };
      const ticket = await (prisma as any).ticket.findFirst({ where: { id: input.ticketId, botId: input.botId, guildId: input.guildId } }).catch(() => null);
      if (!ticket) return { ok: false, code: 'ticket_not_found', message: 'ticket introuvable' };
      const channel = guild.channels.cache.get(String(ticket.channelId ?? ''));
      if (!channel || typeof (channel as any).isTextBased !== 'function' || !(channel as any).isTextBased()) {
        return { ok: false, code: 'target_unavailable', message: 'salon de ticket indisponible' };
      }
      const me = guild.members.me ?? (bot.client.user ? guild.members.cache.get(bot.client.user.id) : null);
      if (me && typeof (channel as any).permissionsFor === 'function') {
        const perms = (channel as any).permissionsFor(me);
        if (!perms || typeof perms.has !== 'function' || !perms.has(PermissionFlagsBits.SendMessages)) {
          return { ok: false, code: 'missing_target_permission', message: 'permission d envoi requise dans le salon cible' };
        }
      }
      const text = String(input.action && input.action.kind === 'ticket_reply' ? input.action.text ?? '' : '').trim().slice(0, 800);
      if (!text) return { ok: false, code: 'action_not_allowed', message: 'action hors perimetre autorise' };
      await (channel as any).send({ content: text, allowedMentions: { parse: [] } });
      return { ok: true, ticketId: ticket.id };
    } catch {
      return { ok: false, code: 'execution_failed', message: 'envoi impossible' };
    }
  }

  /** V2-91 - etat IA borne pour /health, sans cle ni secret. */
  aiHealthSnapshot(): Record<string, unknown> {
    const mem = AI_MENTION_MEMORY.stats();
    return { enabledByDefault: false, providers: [...AI_PROVIDERS], pendingProposals: AI_PROPOSALS.list({ status: 'pending' }).length, openTriages: AI_OPEN_TRIAGES.size(), executionAudits: AI_PROPOSALS.executions({}).length, usageTracked: AI_USAGE_BUDGET.list().length, memory: { entries: mem.entries, maxEntries: mem.maxEntries, ttlMs: mem.ttlMs } };
  }

  private buildClient(flags: { content: boolean; members: boolean }) {
    // GuildModeration (bannissements) et GuildVoiceStates (vocal) ne demandent aucune activation dans le portail.
    const intents = [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildModeration, GatewayIntentBits.GuildVoiceStates];
    if (flags.content) intents.push(GatewayIntentBits.MessageContent);
    // Sans cet intent, Discord n'envoie jamais les arrivées/départs : accueil, autorôle et anti-raid restent muets.
    if (flags.members) intents.push(GatewayIntentBits.GuildMembers);
    return new Client({ intents });
  }

  private async partnersPayload(guild: Guild, member: GuildMember | null, args: string[]) {
    const settings = await loadPartnerChannelSettings(guild.id).catch(() => defaultPartnerChannelSettings());
    return dispatchPartnersCommand(this.partnersRuntime, {
      guildId: guild.id,
      guildName: guild.name,
      guildMemberCount: guild.memberCount,
      args,
      memberCanManage: Boolean(member?.permissions.has(PermissionFlagsBits.ManageGuild)),
      settings,
      inviteProvider: createPartnerInviteProvider(guild as unknown as PartnerInviteGuildLike, {
        preferredChannelIds: [settings.salon_annonces, settings.salon_staff],
      }),
    });
  }

  private moduleManifests: ModuleManifest[] = [];
  private manifestsLoaded = false;

  /** Découvre les modules une seule fois pour tous les bots du processus. */
  private async ensureManifests() {
    if (this.manifestsLoaded) return;
    this.manifestsLoaded = true;
    try {
      this.moduleManifests = await discoverModules(process.env.MODULES_DIR || './modules', this.logger);
    } catch (err) {
      this.logger.error('Decouverte des modules impossible', { error: String(err) });
    }
  }

  /** Envoie une alerte de module vers le webhook optionnel et/ou le proprietaire du bot. */
  private async handleModuleFault(bot: RunningBot, report: FaultReport): Promise<void> {
    const delivery = await deliverModuleAlert({
      alert: { botId: bot.id, botName: bot.name, moduleId: report.moduleId, disabled: report.disabled, error: report.error },
      webhookUrl: process.env.MODULE_ALERT_WEBHOOK_URL,
      throttle: this.moduleAlertThrottle,
      sendOwnerDm: async (message) => {
        const ownerId = await botOwner(bot.id);
        if (!ownerId) return false;
        const user = await bot.client.users.fetch(ownerId);
        await user.send(message);
        return true;
      },
    });
    if (delivery.sent) {
      this.logger.info('Alerte de module envoyee', { module: report.moduleId, disabled: report.disabled, webhook: delivery.webhook, ownerDm: delivery.ownerDm });
    }
  }

  private attach(bot: RunningBot) {
    const { client } = bot;
    const self = this;

    // Modules : un gestionnaire par bot. Une erreur de module est isolee et ne touche pas le reste.
    const modules = new ModuleManager(client, moduleStore, self.logger, (report) => {
      void self.handleModuleFault(bot, report).catch(() => {});
    }, {
      botId: bot.id,
      plan: () => bot.plan,
      reserved: (name) => REGISTRY.get(name) !== undefined, // noms ET alias : un alias de commande préfixe doit rester libre de collision
    });
    modules.register(self.moduleManifests);
    modules.bindEvents();
    client.on(Events.InteractionCreate, (i) => { void modules.handleInteraction(i); });
    bot.modules = modules;

    const onReady = async (c: Client<true>) => {
      self.logger.info('Bot pret', { id: bot.id, tag: c.user.tag });
      for (const gid of c.guilds.cache.keys()) {
        await prisma.guildConfig.upsert({
          where: { botId_guildId: { botId: bot.id, guildId: gid } },
          update: {},
          create: { botId: bot.id, guildId: gid, prefix: '!' },
        }).catch(() => {});
      }
      try {
        const plan = planSlashSync({ moduleCommands: modules.commandsJson(), botCommands: SLASH_JSON });
        await c.application.commands.set([...plan.global, ...CONTEXT_MENU_JSON] as never);
        for (const guild of c.guilds.cache.values()) {
          await guild.commands.set(plan.perGuild as never).catch(() => {});
        }
        self.logger.info('Commandes slash enregistrees', {
          id: bot.id, disponibles: plan.counts.available, uniques: plan.counts.unique,
          global: plan.counts.global, parServeur: plan.counts.perGuild, ignorees: plan.counts.skipped,
        });
        if (plan.skipped.length) {
          self.logger.warn('Commandes slash au-dela de la limite Discord (accessibles en prefixe et dans l aide)', {
            id: bot.id, ignorees: plan.counts.skipped, noms: plan.skipped.map((s) => s.name).join(', '),
          });
        }
      } catch (err) {
        self.logger.warn('Enregistrement des commandes slash impossible', { error: String(err) });
      }
      void syncApplicationEmojis({ application: c.application, logger: self.logger, scope: bot.id }).catch(() => {});
    };
    if (client.isReady() && client.user) void onReady(client as Client<true>);
    else client.once(Events.ClientReady, onReady);

    const sweepTempRoles = async () => {
      try {
        const result = await sweepExpiredTempRoles({ botId: bot.id, guilds: client.guilds as any, guard: self.shardGuard });
        if (result.removed || result.deferred || result.failed) {
          self.logger.info('Rôles temporaires échus traités', { id: bot.id, ...result });
        }
      } catch (err) { self.logger.warn('Balayage des rôles temporaires impossible', { id: bot.id, error: String(err) }); }
    };
    void sweepTempRoles();
    setInterval(() => { void sweepTempRoles(); }, 120000);

    if (!giveawayTimer) {
      giveawayTimer = setInterval(() => { void this.endGiveaways().catch(() => {}); }, 60000);
      void this.endGiveaways().catch(() => {});
    }

    if (!retentionTimer && isShardCoordinator(self.shardPlan)) {
      const store = prisma as unknown as GdprStore;
      retentionTimer = setInterval(() => { void runRetentionSweep(store).catch(() => {}); }, RETENTION_INTERVAL_MS);
      void runRetentionSweep(store).catch(() => {});
    }

    const publicUrl = process.env.PUBLIC_URL || 'https://nomite-bot-aeus.onrender.com';

    client.on(Events.GuildDelete, async (guild) => {
      try { await purgeGuildData(prisma as unknown as GdprStore, { botId: bot.id, guildId: guild.id }); } catch { /* purge reprise au prochain passage */ }
    });

    client.on(Events.GuildCreate, async (guild: Guild) => {
      if (!self.shardGuard.shouldHandleGuild(guild.id)) return;
      try {
        await onJoin(bot.id, bot.name, guild, publicUrl);
      } catch { /* base indisponible : le balayage reprendra */ }
      try {
        const plan = planSlashSync({ moduleCommands: bot.modules?.commandsJson() ?? [], botCommands: SLASH_JSON });
        await guild.commands.set(plan.perGuild as never);
      } catch { /* slash de serveur indisponibles */ }
    });

    // Onboarding : relance toutes les 5 minutes tant que le prefixe n est pas defini,
    // puis une seule fois par version de configuration pour les nouvelles etapes.
    setInterval(() => {
      void (async () => {
        for (const guild of client.guilds.cache.values()) {
          if (!self.shardGuard.shouldHandleGuild(guild.id)) continue;
          await sweep(bot.id, bot.name, guild, publicUrl).catch(() => {});
        }
      })();
    }, 300000);

    client.on(Events.GuildMemberAdd, async (member) => {
      // Detection de raid : geree par le module « antiraid » (modules/antiraid).
      if (!self.shardGuard.shouldHandleGuild(member.guild.id)) return;
      await EXTENSION_RUNTIME.loadGuild(bot.id, member.guild.id).catch(() => {});
      try {
        const blacklistActive = EXTENSION_RUNTIME.isActive(BLACKLIST_EXTENSION_ID, { botId: bot.id, guildId: member.guild.id });
        if (blacklistActive) {
          const blacklistCheck = await self.blacklistGuard.check({
            botId: bot.id,
            guildId: member.guild.id,
            targetId: member.id,
            isStaff: member.guild.ownerId === member.id || member.permissions.has(PermissionFlagsBits.ManageGuild),
          });
          if (blacklistCheck.blocked) {
            await member.kick('Blacklist anti-raid').catch(() => {});
            self.logger.warn('Membre bloque par blacklist anti-raid', { botId: bot.id, guildId: member.guild.id, entryId: blacklistCheck.entryId ?? null, targetMasked: '****' + member.id.slice(-4) });
            return;
          }
        }
        const cfg = await prisma.guildConfig.findUnique({ where: { botId_guildId: { botId: bot.id, guildId: member.guild.id } } });
        if (!cfg) return;
        if (cfg.autoRoleId) await member.roles.add(cfg.autoRoleId, 'Autorole').catch(() => {});
        if (cfg.welcomeChannelId && (await moduleOn(bot.id, member.guild.id, 'accueil'))) {
          const ch = member.guild.channels.cache.get(cfg.welcomeChannelId);
          if (ch && ch.isTextBased()) {
            await ch.send({ embeds: [toEmbed({
              title: 'Bienvenue ' + member.user.username,
              description: (cfg.welcomeText || 'Tu es le membre numero ' + member.guild.memberCount + ' de ' + member.guild.name + '.')
                .replace('{membre}', '<@' + member.id + '>')
                .replace('{serveur}', member.guild.name),
              footer: 'n0mit GestionBot -Ext',
            })] }).catch(() => {});
          }
        }
        const memberLogChannel = await logDestinationFor(bot.id, member.guild.id, cfg.logChannelId, 'members');
        if (memberLogChannel && (await journalOn(bot.id, member.guild.id, 'members'))) {
          const ch = member.guild.channels.cache.get(memberLogChannel);
          if (ch && ch.isTextBased()) {
            await ch.send({ embeds: [toEmbed({ title: 'Arrivee', description: member.user.tag + ' a rejoint le serveur.', footer: 'Journal' })] }).catch(() => {});
          }
        }
      } catch { /* ignore */ }
    });

    const journal = async (guild: Guild, title: string, description: string, kind: JournalKind = 'salons') => {
      if (!(await moduleOn(bot.id, guild.id, 'journal'))) return;
      if (!(await journalOn(bot.id, guild.id, kind))) return;
      const cfg = await prisma.guildConfig.findUnique({ where: { botId_guildId: { botId: bot.id, guildId: guild.id } } }).catch(() => null);
      const category: LogRouteCategory | null = kind === 'messages' || kind === 'members' || kind === 'moderation' ? kind : null;
      const destination = await logDestinationFor(bot.id, guild.id, cfg?.logChannelId, category);
      const ch = destination ? guild.channels.cache.get(destination) : null;
      if (ch && ch.isTextBased()) await ch.send({ embeds: [toEmbed({ title, description })] }).catch(() => {});
    };

    client.on(Events.ChannelCreate, (ch) => {
      if (!ch.guild) return;
      void journal(ch.guild, 'Salon cree', '<#' + ch.id + '> (' + ch.name + ')');
    });
    client.on(Events.ChannelDelete, (ch) => {
      if (!('guild' in ch) || !ch.guild) return;
      void journal(ch.guild, 'Salon supprime', ch.name);
    });
    client.on(Events.GuildRoleCreate, (role) => {
      void journal(role.guild, 'Role cree', role.name);
    });
    client.on(Events.GuildRoleDelete, (role) => {
      void journal(role.guild, 'Role supprime', role.name);
    });

    client.on(Events.GuildMemberRemove, async (member) => {
      try {
        const cfg = await prisma.guildConfig.findUnique({ where: { botId_guildId: { botId: bot.id, guildId: member.guild.id } } });
        const destination = await logDestinationFor(bot.id, member.guild.id, cfg?.logChannelId, 'members');
        if (!destination) return;
        if (!(await moduleOn(bot.id, member.guild.id, 'journal'))) return;
        if (!(await journalOn(bot.id, member.guild.id, 'members'))) return;
        const ch = member.guild.channels.cache.get(destination);
        if (ch && ch.isTextBased()) await ch.send({ embeds: [toEmbed({ title: 'Depart', description: member.user.tag + ' a quitte le serveur.', footer: 'Journal' })] }).catch(() => {});
      } catch { /* ignore */ }
    });

    const applyReactionRole = async (reaction: any, userId: string, add: boolean) => {
      try {
        if (reaction.partial) await reaction.fetch().catch(() => {});
        const guild = reaction.message.guild;
        if (!guild) return;
        const emoji = reaction.emoji.id || reaction.emoji.name;
        const row = await prisma.reactionRole.findFirst({ where: { botId: bot.id, messageId: reaction.message.id, emoji: String(emoji) } }).catch(() => null);
        if (!row) return;
        const member = await guild.members.fetch(userId).catch(() => null);
        if (!member) return;
        if (add) await member.roles.add(row.roleId, 'Role a reaction').catch(() => {});
        else await member.roles.remove(row.roleId, 'Role a reaction').catch(() => {});
      } catch { /* ignore */ }
    };
    client.on(Events.MessageReactionAdd, (reaction, user) => {
      if (user.bot) return;
      void applyReactionRole(reaction, user.id, true);
    });
    client.on(Events.MessageReactionRemove, (reaction, user) => {
      if (user.bot) return;
      void applyReactionRole(reaction, user.id, false);
    });

    client.on(Events.MessageDelete, async (msg) => {
      try {
        if (!msg.guild || msg.author?.bot) return;
        const cfg = await prisma.guildConfig.findUnique({ where: { botId_guildId: { botId: bot.id, guildId: msg.guild.id } } });
        const routes = await logRoutesFor(bot.id, msg.guild.id);
        const routing = { routes, legacyChannelId: cfg?.logChannelId ?? null };
        if (isLogLoopMessage({ authorId: msg.author?.id, botId: client.user?.id, system: msg.system, hasContent: Boolean(msg.content), hasEmbed: Boolean(msg.embeds?.length), channelId: msg.channelId, logChannelIds: allLogChannels(routing) })) return;
        const destination = resolveLogChannel(routing, 'messages');
        if (!destination) return;
        if (!(await journalOn(bot.id, msg.guild.id, 'messages'))) return;
        const ch = msg.guild.channels.cache.get(destination);
        if (ch && ch.isTextBased()) {
          await ch.send({ embeds: [toEmbed({ title: 'Message supprime', description: (msg.author ? msg.author.tag : 'auteur inconnu') + ' dans <#' + msg.channelId + '> : ' + (msg.content ? msg.content.slice(0, 300) : 'contenu non disponible'), footer: 'Journal' })] }).catch(() => {});
        }
      } catch { /* ignore */ }
    });

    client.on(Events.MessageUpdate, async (_old, msg) => {
      try {
        if (!msg.guild || msg.author?.bot || !msg.content) return;
        const cfg = await prisma.guildConfig.findUnique({ where: { botId_guildId: { botId: bot.id, guildId: msg.guild.id } } });
        const routes = await logRoutesFor(bot.id, msg.guild.id);
        const routing = { routes, legacyChannelId: cfg?.logChannelId ?? null };
        if (isLogLoopMessage({ authorId: msg.author?.id, botId: client.user?.id, system: msg.system, hasContent: Boolean(msg.content), hasEmbed: Boolean(msg.embeds?.length), channelId: msg.channelId, logChannelIds: allLogChannels(routing) })) return;
        const destination = resolveLogChannel(routing, 'messages');
        if (!destination) return;
        if (!(await journalOn(bot.id, msg.guild.id, 'messages'))) return;
        const ch = msg.guild.channels.cache.get(destination);
        if (ch && ch.isTextBased()) await ch.send({ embeds: [toEmbed({ title: 'Message modifie', description: (msg.author ? msg.author.tag : '') + ' dans <#' + msg.channelId + '> : ' + msg.content.slice(0, 300), footer: 'Journal' })] }).catch(() => {});
      } catch { /* ignore */ }
    });

    client.on(Events.MessageCreate, async (msg: Message) => {
      if (msg.guild && !self.shardGuard.shouldHandleGuild(msg.guild.id)) return;
      if (msg.guild && !msg.author.bot && !msg.member?.permissions.has(PermissionFlagsBits.ManageMessages)) {
        const key = msg.guild.id + ':' + bot.id;
        let cfgA = automodCache.get(key);
        if (!cfgA || Date.now() - cfgA.at > 60000) {
          const row = await prisma.guildConfig.findUnique({ where: { botId_guildId: { botId: bot.id, guildId: msg.guild.id } } }).catch(() => null);
          cfgA = { automod: Boolean(row?.automod), at: Date.now() };
          automodCache.set(key, cfgA);
        }
        if (cfgA.automod) {
          const rules = await automodRules(bot.id, msg.guild.id);
          const exempt = rules.exemptRoles.some((id) => msg.member?.roles.cache.has(id));
          const content = msg.content.toLowerCase();
          const invite = rules.invites && /(discord\.(gg|com\/invite)|discordapp\.com\/invite)\//i.test(msg.content);
          const link = rules.links && /https?:\/\//i.test(msg.content);
          const badWord = rules.words.length > 0 && rules.words.some((w) => w && content.includes(w.toLowerCase()));
          const mentions = msg.mentions.users.size + msg.mentions.roles.size;
          const tooMany = rules.mentions > 0 && mentions > rules.mentions;
          const now = Date.now();
          const hits = (self.spamCache.get(msg.guild.id, msg.author.id) ?? []).filter((t) => now - t < 5000);
          hits.push(now);
          self.spamCache.set(msg.guild.id, hits.slice(-64), msg.author.id);
          const spam = hits.length >= 6;
          const reason = invite ? 'Les invitations Discord ne sont pas autorisees ici.'
            : link ? 'Les liens ne sont pas autorises ici.'
            : badWord ? 'Ce message contient un mot interdit.'
            : tooMany ? 'Trop de mentions dans un seul message.'
            : spam ? 'Merci de ralentir, tu ecris trop vite.' : '';
          if (!exempt && reason) {
            if (rules.dryRun) {
              void (prisma as any).botEvent.create({ data: { botId: bot.id, kind: 'automod-simulation', message: '[SIMULATION] ' + reason + ' (' + msg.author.tag + ')' } }).catch(() => {});
              return;
            }
            await msg.delete().catch(() => {});
            const warn = await (msg.channel as any).send({ embeds: [toEmbed({ title: 'Message supprime', description: reason })] }).catch(() => null);
            if (warn) setTimeout(() => { void warn.delete().catch(() => {}); }, 4000);
            void (prisma as any).botEvent.create({ data: { botId: bot.id, kind: 'automod', message: reason + ' (' + msg.author.tag + ')' } }).catch(() => {});
            return;
          }
        }
      }
      if (msg.guild && !msg.author.bot && (await moduleOn(bot.id, msg.guild.id, 'niveaux'))) {
        const lv = await levelsConfig(bot.id, msg.guild.id);
        const gain = lv.min + Math.floor(Math.random() * (lv.max - lv.min + 1));
        const key = { botId_guildId_userId: { botId: bot.id, guildId: msg.guild.id, userId: msg.author.id } };
        void prisma.level.upsert({
          where: key,
          update: { xp: { increment: gain }, messages: { increment: 1 } },
          create: { botId: bot.id, guildId: msg.guild.id, userId: msg.author.id, xp: gain, messages: 1 },
        }).catch(() => {});
      }
      if (msg.guild && !msg.author.bot && msg.mentions.users.has(bot.client.user?.id ?? '')) {
        await self.handleAiMention(bot, msg).catch(() => {});
      }
      if (!bot.prefixEnabled || msg.author.bot || !msg.guild) return;
      const prefix = await prefixFor(bot.id, msg.guild.id, '!');
      if (!msg.content.startsWith(prefix)) return;
      const routed = routePrefixMessage(msg.content, prefix);
      if (!routed) return;
      const name = routed.name;
      const args = routed.args;
      const cmd = findCommand(name);
      if (name === 'api') {
        const apiOwner = await botOwner(bot.id);
        if (!canManageExtensions(msg.member?.permissions ?? null, msg.author.id, msg.guild.ownerId, apiOwner)) {
          await msg.reply({ embeds: [toEmbed({ title: 'Permission manquante', description: 'Etat des API reserve au proprietaire ou a un manager (Gerer le serveur).' })] }).catch(() => {});
          return;
        }
        await EXTENSION_RUNTIME.loadGuild(bot.id, msg.guild.id);
        const status = await collectBotApiStatus(EXTENSION_RUNTIME, prisma as any, { botId: bot.id, guildId: msg.guild.id });
        const apiSpec = buildBotApiStatusEmbed(status);
        await sendSpecWithV2Fallback(
          (payload) => msg.reply(payload),
          apiSpec,
          { embeds: [toEmbed({ title: apiSpec.title, description: apiSpec.description })] },
          {
            category: 'outils',
            onFallback: (info) => self.logger.warn('Repli Components V2 vers embed', { cmd: 'api', reason: info.reason }),
          },
        ).catch(() => {});
        return;
      }
      if (!cmd) return;
      if (!licenceAllows(bot.licenceState) && !LICENCE_EXEMPT.has(cmd.name)) {
        await msg.reply(buildLicenceBlockPanel(bot.licenceState)).catch(() => {});
        return;
      }
      if (cmd.name === 'licence' && /^(prive|privé|mp|dm|reveal|complet|complete)$/i.test((args[0] ?? '').trim())) {
        const licenceOwner = await botOwner(bot.id);
        const canReveal = licenceOwner ? msg.author.id === licenceOwner : msg.author.id === msg.guild.ownerId;
        if (!canReveal) {
          await msg.reply(buildLicenceNoticePanel('Licence', 'Seul le propriétaire du bot (ou du serveur à défaut) peut demander la clé complète en message privé.')).catch(() => {});
          return;
        }
        try {
          await msg.author.send(buildLicenceRevealPanel(bot.name, bot.licence, bot.plan, bot.licenceState.state));
          await msg.reply(buildLicenceNoticePanel('Licence', 'Clé complète envoyée en message privé.')).catch(() => {});
        } catch {
          await msg.reply(buildLicenceNoticePanel('Licence', 'Impossible de t’envoyer un message privé : active les MP pour ce serveur puis réessaie.')).catch(() => {});
        }
        return;
      }
      if (cmd.name === 'licence' && bot.licenceState.state !== 'ACTIVE') {
        await msg.reply(buildLicenceBlockPanel(bot.licenceState)).catch(() => {});
        return;
      }
      if (!(await self.moduleOn(bot.id, cmd.category))) return;
      const authorOwner = await botOwner(bot.id);
      if (isPending(bot.id, msg.guild.id) && !SETUP_EXEMPT.has(cmd.name)) {
        const isOwner = msg.author.id === msg.guild.ownerId || msg.author.id === authorOwner;
        await msg.reply({ embeds: [isOwner ? setupEmbed(bot.name, msg.guild.name, publicUrl) : waitingEmbed(prefix)] }).catch(() => {});
        return;
      }
      if (cmd.permission && !msg.member?.permissions.has(cmd.permission) && msg.author.id !== authorOwner) {
        self.recordClientCommand(bot.id, msg.author.id, msg.guild?.id ?? null, cmd, 'denied', 'prefix', 'permission manquante');
        await msg.reply({ embeds: [toEmbed({ title: 'Permission manquante', description: 'Tu n as pas la permission pour ' + cmd.name + '.' })] }).catch(() => {});
        return;
      }
      await EXTENSION_RUNTIME.loadGuild(bot.id, msg.guild.id);
      const extensionScope = { botId: bot.id, guildId: msg.guild.id };
      const extOwner = EXTENSION_RUNTIME.ownerOf(cmd.name);
      if (extOwner && !EXTENSION_RUNTIME.isActive(extOwner, extensionScope)) {
        await msg.reply({ embeds: [toEmbed({ title: 'Extension désactivée', description: 'Cette extension est désactivée ou momentanément isolée par le manager.' })] }).catch(() => {});
        return;
      }
      const ctx = self.context(bot, msg.guild, msg.member, args, prefix, msg.channelId);
      if (cmd.name === 'extensions') {
        if (!canManageExtensions(msg.member?.permissions ?? null, msg.author.id, msg.guild.ownerId, authorOwner)) {
          await msg.reply({ embeds: [toEmbed({ title: 'Permission manquante', description: 'Réservé au propriétaire du bot, au propriétaire du serveur ou à un manager (Gérer le serveur).' })] }).catch(() => {});
          return;
        }
        await sendExtensionsPanelWithV2Fallback((payload) => msg.reply(payload), EXTENSION_RUNTIME, { plan: bot.plan, prefix, scope: extensionScope }, {
          onFallback: (info) => self.logger.warn('Repli Components V2 vers embed', { cmd: 'extensions', reason: info.reason }),
        }).catch(() => {});
        return;
      }
      if (cmd.name === 'setup' && msg.guild) {
        const payload = await self.setupPayload(bot, msg.guild, 'apercu').catch(() => null);
        if (payload) await msg.reply(payload).catch(() => {});
        else await msg.reply({ embeds: [toEmbed(storageFailureEmbed('Configuration indisponible', 'Le guide de configuration n a pas pu etre ouvert. Reessaie dans un instant.'))] }).catch(() => {});
        return;
      }
      if (cmd.name === 'config') {
        const payload = await self.cfgPayload(bot, msg.guild).catch(() => null);
        if (payload) await msg.reply(payload).catch(() => {});
        else await msg.reply({ embeds: [toEmbed(storageFailureEmbed('Configuration indisponible', 'Le panneau de configuration n a pas pu etre ouvert. Reessaie dans un instant.'))] }).catch(() => {});
        return;
      }
      if (cmd.name === 'modpanel') {
        await msg.reply(self.modPanelPayload()).catch(() => {});
        return;
      }
      if (cmd.name === 'rolemenu' && msg.guild) {
        const menu = self.roleMenuPayload(msg.guild);
        if (menu) await (msg.channel as any).send(menu).catch(() => {});
        return;
      }
      if (cmd.name === 'aide' || cmd.name === 'help') {
        const helpCtx = await self.helpContext(bot, msg.guild, msg.member ?? null).catch(() => null);
        if (!helpCtx) {
          await msg.reply({ embeds: [toEmbed(storageFailureEmbed('Aide indisponible', 'Le centre d aide n a pas pu etre prepare. Reessaie dans un instant.'))] }).catch(() => {});
          return;
        }
        await sendHelpWithV2Fallback((payload) => msg.reply(payload), helpCtx, args[0], Number(args[1] ?? 0), {
          onFallback: (info) => self.logger.warn('Repli Components V2 vers embed', { cmd: cmd.name, reason: info.reason }),
        }).catch(() => {});
        return;
      }
      if (cmd.name === 'partenariat') {
        const payload = await self.partnersPayload(msg.guild, msg.member ?? null, args).catch(() => null);
        if (payload) {
          await sendSpecWithV2Fallback((reply) => msg.reply(reply), { title: 'Partenariats', domain: 'general', v2Text: buildPartnersPanelV2Text(payload) }, payload, {
            category: 'Partenariats',
            v2Rows: payload.components as unknown as ReadonlyArray<ActionRowBuilder<ButtonBuilder>>,
            onFallback: (info) => self.logger.warn('Repli Components V2 vers embed', { cmd: cmd.name, reason: info.reason }),
          }).catch(() => {});
        } else await msg.reply({ embeds: [toEmbed(buildPartnersUnavailableEmbed())] }).catch(() => {});
        return;
      }
      const t = await self.targetFromArgs(ctx, args);
      try {
        const spec = withFamilyV2Text(cmd.name, await cmd.run(ctx, t));
        if (cmd.name === 'prefixe') {
          const checked = checkPrefixInput(args[0] ?? '');
          if (checked.ok && msg.member?.permissions.has(cmd.permission ?? 0n)) {
            const p = checked.value;
            if (isPending(bot.id, msg.guild.id) && msg.guild.ownerId !== msg.author.id && msg.author.id !== authorOwner) {
              await msg.reply('Seul le propriétaire du bot ou du serveur peut terminer la configuration. Demande-lui de taper ' + prefix + 'prefixe ' + p).catch(() => {});
              return;
            }
            const saved = await saveGuildPrefix(bot.id, msg.guild.id, p);
            if (!saved.ok) {
              self.logger.warn('Prefixe non enregistre', { bot: bot.id, guild: msg.guild.id });
              await msg.reply({ embeds: [toEmbed(storageFailureEmbed('Préfixe non enregistré', 'La configuration du serveur n a pas pu être enregistrée. Réessaie dans un instant.'))] }).catch(() => {});
              return;
            }
            prefixCache.set(bot.id + ':' + msg.guild.id, p);
            clearPending(bot.id, msg.guild.id);
          }
        }
        void prisma.botEvent.create({ data: { kind: 'cmd', message: cmd.name } }).catch(() => {});
        self.recordClientCommand(bot.id, msg.author.id, msg.guild?.id ?? null, cmd, 'succeeded', 'prefix', cmd.category);
        if (isStructuredPanelCommand(cmd.name) && !spec.v2Text) {
          await msg.reply(buildStructuredPanel(cmd.name, spec, { prefix, panelUrl: publicUrl + '/bot/' + bot.id }));
        } else if (isStructuredPanelCommand(cmd.name)) {
          const panel = buildStructuredPanel(cmd.name, spec, { prefix, panelUrl: publicUrl + '/bot/' + bot.id });
          await sendSpecWithV2Fallback((payload) => msg.reply(payload), spec, panel, {
            category: cmd.category,
            v2Rows: panel.components as unknown as ReadonlyArray<ActionRowBuilder<ButtonBuilder>>,
            onFallback: (info) => self.logger.warn('Repli Components V2 vers embed', { cmd: cmd.name, reason: info.reason }),
          });
        } else {
          const legacy = { embeds: [commandCardPayload(spec, cmd.category).embeds[0]!] };
          await sendSpecWithV2Fallback((payload) => msg.reply(payload), spec, legacy, {
            category: cmd.category,
            onFallback: (info) => self.logger.warn('Repli Components V2 vers embed', { cmd: cmd.name, reason: info.reason }),
          });
        }
      } catch (err) {
        self.recordClientCommand(bot.id, msg.author.id, msg.guild?.id ?? null, cmd, 'failed', 'prefix', cmd.category);
        self.logger.error('Commande en echec', { cmd: cmd.name, error: String(err) });
        await msg.reply('Erreur pendant l execution de ' + prefix + cmd.name + '.').catch(() => {});
      }
    });

    client.on(Events.InteractionCreate, async (i) => {
      const helpRouter = {
        buildFor: async (inter: any, category?: string, page?: number) => {
          const guild = inter?.guild;
          if (!guild) return null;
          const helpCtx = await self.helpContext(bot, guild, (inter.member as GuildMember | null) ?? null);
          return buildHelpV2Payload(helpCtx, category, page ?? 0) as any;
        },
        fallbackFor: (inter: any, category?: string, page?: number) => {
          const guild = inter?.guild;
          if (!guild) return Promise.resolve(null);
          return self.helpPayload(bot, guild, (inter.member as GuildMember | null) ?? null, category, page ?? 0);
        },
        searchFor: async (inter: any, query: string) => {
          const guild = inter?.guild;
          if (!guild) return null;
          const prefix = await prefixFor(bot.id, guild.id, '!');
          const enabled = new Set(CATEGORIES.map((c) => c.name));
          await EXTENSION_RUNTIME.loadGuild(bot.id, guild.id);
          const out = searchHelp({ prefix, plan: bot.plan, licence: maskLicenceKey(bot.licence), member: (inter.member as GuildMember | null) ?? null, enabledCategories: enabled, extensionScope: { botId: bot.id, guildId: guild.id } }, query);
          return { embeds: out.embeds, components: [] };
        },
        onError: (step: string, error: unknown) => self.logger.warn('Interaction aide en echec', { step, error: String(error) }),
      };
      if (typeof (i as any).isAutocomplete === 'function' && (i as any).isAutocomplete()) {
        await handleAutocompleteInteraction(i, { botId: bot.id, knownModules: self.moduleManifests.map((m) => m.id) }).catch(() => {});
        return;
      }
      if (await routeHelpInteraction(helpRouter, i)) return;
      if (i.isButton() && (i.customId === EXTENSIONS_REFRESH_ID || i.customId.startsWith('ext:toggle:') || i.customId === EXTENSIONS_API_ID || i.customId.startsWith(EXTENSIONS_API_TEST_PREFIX)) && i.guild) {
        const extensionOwnerId = await botOwner(bot.id);
        if (!canManageExtensions(i.memberPermissions ?? null, i.user.id, i.guild.ownerId, extensionOwnerId)) {
          await i.reply({ content: 'Réservé au propriétaire ou à un manager (Gérer le serveur).', flags: MessageFlags.Ephemeral }).catch(() => {});
          return;
        }
        if (i.customId === EXTENSIONS_API_ID || i.customId.startsWith(EXTENSIONS_API_TEST_PREFIX)) {
          await EXTENSION_RUNTIME.loadGuild(bot.id, i.guild.id);
          const status = await collectBotApiStatus(EXTENSION_RUNTIME, prisma as any, { botId: bot.id, guildId: i.guild.id });
          const check: 'ai' | 'blacklist' | null = i.customId === EXTENSIONS_API_ID ? null : (i.customId.slice(EXTENSIONS_API_TEST_PREFIX.length) === 'blacklist' ? 'blacklist' : 'ai');
          if (check) {
            const outcome = botApiCheckResult(status, check);
            await recordApiTest(prisma as any, bot.id, i.guild.id, check, { ok: outcome.ok, summary: outcome.text }).catch(() => {});
            await i.reply({ content: outcome.text, flags: MessageFlags.Ephemeral }).catch(() => {});
            return;
          }
          await sendSpecWithV2Fallback(
            (payload) => i.reply(payloadWithComponentsV2Ephemeral(payload) as unknown as InteractionReplyOptions),
            buildBotApiStatusEmbed(status),
            { content: botApiStatusText(status), flags: MessageFlags.Ephemeral } as unknown as Parameters<typeof sendSpecWithV2Fallback>[2],
            {
              category: 'outils',
              onFallback: (info) => self.logger.warn('Repli Components V2 vers embed', { cmd: 'api', reason: info.reason }),
            },
          ).catch(() => {});
          return;
        }
        await i.deferUpdate().catch(() => {});
        await EXTENSION_RUNTIME.loadGuild(bot.id, i.guild.id);
        const extensionScope = { botId: bot.id, guildId: i.guild.id };
        let extensionNotice = 'Panneau des extensions actualisé.';
        const extensionId = parseExtensionToggleId(i.customId);
        if (extensionId) {
          const current = EXTENSION_RUNTIME.snapshot(extensionScope).find((entry) => entry.id === extensionId);
          if (!current) extensionNotice = 'Extension introuvable.';
          else {
            const toggled = EXTENSION_RUNTIME.setEnabled(extensionId, !current.active, extensionScope);
            if (toggled.ok) await EXTENSION_RUNTIME.flush();
            extensionNotice = toggled.message;
          }
        }
        const extensionPrefix = await prefixFor(bot.id, i.guild.id, '!');
        await sendExtensionsPanelWithV2Fallback((payload) => i.editReply(payload as unknown as InteractionEditReplyOptions), EXTENSION_RUNTIME, { plan: bot.plan, prefix: extensionPrefix, scope: extensionScope }, {
          onFallback: (info) => self.logger.warn('Repli Components V2 vers embed', { cmd: 'extensions', reason: info.reason }),
        }).catch(() => {});
        await i.followUp({ content: extensionNotice, flags: MessageFlags.Ephemeral }).catch(() => {});
        return;
      }
      if (isPartnerChannelSelectInteraction(i) && i.guild) {
        const guild = i.guild;
        const member = (i.member as GuildMember | null) ?? null;
        if (!member?.permissions.has(PermissionFlagsBits.ManageGuild)) {
          await replyPartnerNoticeOnce(i, 'Permission Gérer le serveur requise.');
          return;
        }
        const selected = i.values[0] ?? '';
        await ackPartnerPanelUpdate(
          i,
          async () => {
            if (i.customId === 'partenariat:salon:annonces') await updatePartnerChannelSettings(guild.id, { salon_annonces: selected || null });
            else await updatePartnerChannelSettings(guild.id, { salon_staff: selected || null });
            return self.partnersPayload(guild, member, []);
          },
          { errorNotice: 'Réglages Partenariats non enregistrés. Réessaie.' },
        );
        return;
      }
      if (isPartnerStringSelectInteraction(i) && i.guild) {
        const guild = i.guild;
        const member = (i.member as GuildMember | null) ?? null;
        if (!member?.permissions.has(PermissionFlagsBits.ManageGuild)) {
          await replyPartnerNoticeOnce(i, 'Permission Gérer le serveur requise.');
          return;
        }
        const selected = i.values[0] ?? '';
        await ackPartnerPanelUpdate(
          i,
          async () => {
            const mention = selected === 'here' || selected === 'everyone' ? selected : 'none';
            await updatePartnerChannelSettings(guild.id, { mention });
            return self.partnersPayload(guild, member, []);
          },
          { errorNotice: 'Réglages Partenariats non enregistrés. Réessaie.' },
        );
        return;
      }
      if (i.isButton() && i.customId === 'cfg:btn:ticketpanel' && i.guild && i.channel && 'send' in i.channel) {
        await i.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
        const panel = {
          embeds: [new EmbedBuilder().setColor(embedCharterColor('tickets')).setTitle(embedCharterTitle('tickets', 'Assistance')).setDescription('Besoin d aide ? Ouvre un ticket prive.\nUn membre du staff te repondra dans le salon cree.')],
          components: [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId('ticket:open').setLabel('Ouvrir un ticket').setEmoji('🎫').setStyle(ButtonStyle.Primary))],
        };
        await (i.channel as any).send(panel).catch(() => {});
        await i.editReply({ content: 'Panneau de tickets publie.' }).catch(() => {});
        return;
      }
      if (i.isButton() && i.customId === 'ticket:open' && i.guild) {
        const modal = new ModalBuilder().setCustomId('ticket:modal').setTitle('Ouvrir un ticket');
        modal.addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder().setCustomId('sujet').setLabel('Sujet de ta demande').setStyle(TextInputStyle.Paragraph).setMaxLength(500).setRequired(true),
          ),
        );
        await i.showModal(modal).catch(() => {});
        return;
      }
      if (i.isModalSubmit() && i.customId === 'ticket:modal' && i.guild && i.member) {
        const sujet = i.fields.getTextInputValue('sujet').trim().slice(0, 200) || 'Support';
        const member = i.member as GuildMember;
        await i.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
        if (!(await moduleOn(bot.id, i.guild.id, 'tickets'))) {
          await i.editReply({ content: 'Les tickets sont fermes sur ce serveur.' }).catch(() => {});
          return;
        }
        const deja = await (prisma as any).ticket.findFirst({ where: { botId: bot.id, guildId: i.guild.id, userId: member.id, status: 'open' } }).catch(() => null);
        if (deja) {
          await i.editReply({ content: 'Tu as deja un ticket ouvert : <#' + deja.channelId + '>' }).catch(() => {});
          return;
        }
        const staff = i.guild.roles.cache.filter((r) => r.permissions.has(PermissionFlagsBits.ManageChannels) && !r.managed).map((r) => ({ id: r.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] }));
        const tcfg = await ticketSettings(bot.id, i.guild.id);
        const channel = await i.guild.channels.create({
          name: 'ticket-' + member.user.username.slice(0, 20),
          parent: tcfg.categoryId ?? undefined,
          permissionOverwrites: [
            { id: i.guild.id, deny: [PermissionFlagsBits.ViewChannel] },
            { id: member.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] },
            ...staff,
          ],
        }).catch(() => null);
        if (!channel) {
          await i.editReply({ content: 'Creation du salon impossible, verifie mes permissions.' }).catch(() => {});
          return;
        }
        await (prisma as any).ticket.create({ data: { botId: bot.id, guildId: i.guild.id, channelId: channel.id, userId: member.id, subject: sujet } }).catch(() => {});
        await (channel as any).send({
          content: '<@' + member.id + '>',
          embeds: [new EmbedBuilder().setColor(embedCharterColor('tickets')).setTitle(embedCharterTitle('tickets', 'Ticket ouvert')).setDescription(sujet).setFooter({ text: 'Ferme avec /close ou le bouton ci-dessous' })],
          components: [
            new ActionRowBuilder<ButtonBuilder>().addComponents(
              new ButtonBuilder().setCustomId('ticket:close').setLabel('Fermer').setStyle(ButtonStyle.Danger),
              new ButtonBuilder().setCustomId('ticket:claim').setLabel('Prendre en charge').setStyle(ButtonStyle.Secondary),
            ),
            new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(
              new UserSelectMenuBuilder().setCustomId('ticket:add').setPlaceholder('Ajouter un membre au ticket').setMinValues(1).setMaxValues(1),
            ),
            new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(
              new UserSelectMenuBuilder().setCustomId('ticket:remove').setPlaceholder('Retirer un membre du ticket').setMinValues(1).setMaxValues(1),
            ),
          ],
        }).catch(() => {});
        await i.editReply({ content: 'Ticket ouvert : <#' + channel.id + '>' }).catch(() => {});
        return;
      }
      if (i.isUserSelectMenu() && (i.customId === 'ticket:add' || i.customId === 'ticket:remove') && i.guild && i.member) {
        const staff = (i.member as GuildMember).permissions.has(PermissionFlagsBits.ManageChannels);
        if (!staff) {
          await i.reply({ content: 'Seul le staff peut gerer les membres du ticket.', flags: MessageFlags.Ephemeral }).catch(() => {});
          return;
        }
        const target = i.values[0];
        const ch = i.channel;
        await i.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
        if (target && ch && 'permissionOverwrites' in ch) {
          const allow = i.customId === 'ticket:add';
          await (ch as any).permissionOverwrites.edit(target, {
            ViewChannel: allow,
            SendMessages: allow,
            ReadMessageHistory: allow,
          }).catch(() => {});
          await i.editReply({ content: allow ? 'Membre ajoute au ticket.' : 'Membre retire du ticket.' }).catch(() => {});
        } else {
          await i.editReply({ content: 'Salon du ticket introuvable.' }).catch(() => {});
        }
        return;
      }
      if (i.isButton() && i.customId === 'ticket:claim' && i.guild && i.member) {
        await i.reply({ content: 'Ticket pris en charge par <@' + (i.member as any).id + '>.' }).catch(() => {});
        return;
      }
      if (i.isButton() && i.customId === 'ticket:close' && i.guild && i.member) {
        const member = i.member as GuildMember;
        const staff = member.permissions.has(PermissionFlagsBits.ManageChannels);
        await i.deferReply(staff ? {} : { flags: MessageFlags.Ephemeral }).catch(() => {});
        const rowAttempt = await attemptDiscordAction(() => (prisma as any).ticket.findFirst({ where: { botId: bot.id, channelId: i.channelId, status: 'open' } }));
        if (!rowAttempt.ok) {
          await i.editReply({ embeds: [toEmbed(storageFailureEmbed('Fermeture impossible', 'Le ticket n a pas pu etre verifie. Reessaie dans un instant.'))] }).catch(() => {});
          return;
        }
        const row = rowAttempt.value as { id: string; userId?: string } | null;
        if (!row) {
          await i.editReply({ embeds: [toEmbed(boundedNotice('Pas un ticket', 'Ce salon ne correspond a aucun ticket ouvert.'))] }).catch(() => {});
          return;
        }
        if (!staff && row.userId !== member.id) {
          await i.editReply({ content: 'Seul l auteur du ticket ou le staff peut le fermer.' }).catch(() => {});
          return;
        }
        const updated = await attemptDiscordAction(() => (prisma as any).ticket.update({ where: { id: row.id }, data: { status: 'closed' } }));
        if (!updated.ok) {
          await i.editReply({ embeds: [toEmbed(storageFailureEmbed('Fermeture impossible', 'Le statut du ticket n a pas pu etre enregistre. Reessaie dans un instant.'))] }).catch(() => {});
          return;
        }
        const ch = i.channel;
        let renamed = false;
        if (ch && 'setName' in ch) {
          const renamedAttempt = await attemptDiscordAction(() => (ch as any).setName('ferme-' + (ch as any).name.replace(/^ferme-/, '').slice(0, 80)));
          renamed = renamedAttempt.ok;
        }
        await i.editReply({ embeds: [toEmbed(successEmbed('Ticket ferme', renamed ? 'Le salon sera conserve 24 heures puis archive.' : 'Le ticket est ferme ; le salon n a pas pu etre renomme.', [
          { name: 'Statut', value: 'Ferme', inline: true },
          { name: 'Salon', value: '<#' + i.channelId + '>', inline: true },
        ]))] }).catch(() => {});
        return;
      }
      if (i.isStringSelectMenu() && i.customId === 'rr:pick' && i.guild && i.member) {
        await i.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
        const member = i.member as GuildMember;
        const added: string[] = [];
        const removed: string[] = [];
        const plan = planRoleToggle(member.roles.cache.keys(), i.values);
        const highest = i.guild.members.me!.roles.highest.position;
        const eligible = (id: string) => {
          const role = i.guild!.roles.cache.get(id);
          return role && role.position < highest ? role : null;
        };
        for (const id of plan.toRemove) {
          const role = eligible(id);
          if (!role) continue;
          await member.roles.remove(role).then(() => removed.push(role.name)).catch(() => {});
        }
        for (const id of plan.toAdd) {
          const role = eligible(id);
          if (!role) continue;
          await member.roles.add(role).then(() => added.push(role.name)).catch(() => {});
        }
        const parts: string[] = [];
        if (added.length) parts.push('ajoute : ' + added.join(', '));
        if (removed.length) parts.push('retire : ' + removed.join(', '));
        await i.editReply({ content: parts.length ? parts.join(' - ') : 'Aucun changement possible.' }).catch(() => {});
        return;
      }
      if (i.isUserSelectMenu() && i.customId === 'mod:target' && i.guild && i.member) {
        if (!(i.member as GuildMember).permissions.has(PermissionFlagsBits.ModerateMembers)) {
          await i.reply({ content: 'Permission insuffisante.', flags: MessageFlags.Ephemeral }).catch(() => {});
          return;
        }
        const target = String(i.values[0] ?? '').trim();
        if (!/^\d{5,25}$/.test(target)) {
          await i.reply({ embeds: [toEmbed(failureEmbed('Cible invalide', { code: 10007 }, { action: 'Choisir un membre du panneau' }))], flags: MessageFlags.Ephemeral }).catch(() => {});
          return;
        }
        await i.reply({
          content: 'Sanction pour <@' + target + '> :',
          flags: MessageFlags.Ephemeral,
          components: [modActionRow(target)],
        }).catch(() => {});
        return;
      }
      if (i.isButton() && i.customId.startsWith('mod:act:') && i.guild && i.member) {
        const [, , action, userId] = i.customId.split(':');
        const allowedActions = new Set(['ban', 'kick', 'timeout', 'warn']);
        if (!(i.member as GuildMember).permissions.has(PermissionFlagsBits.ModerateMembers)) {
          await i.reply({ content: 'Permission insuffisante.', flags: MessageFlags.Ephemeral }).catch(() => {});
          return;
        }
        await i.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
        if (!action || !userId || !/^\d{5,25}$/.test(userId) || !allowedActions.has(action)) {
          await i.editReply({ embeds: [toEmbed(failureEmbed('Action impossible', { code: 50035 }, { action: 'Panneau de moderation' }))] }).catch(() => {});
          return;
        }
        const reason = 'Panneau de moderation';
        let done = '';
        if (action === 'warn') {
          done = 'averti';
        } else {
          const memberAttempt = await attemptDiscordAction(() => i.guild!.members.fetch(String(userId)));
          if (!memberAttempt.ok) {
            await i.editReply({ embeds: [toEmbed(failureEmbed('Action impossible', memberAttempt.error, { action: 'Appliquer une sanction', target: '<@' + userId + '>' }))] }).catch(() => {});
            return;
          }
          const member = memberAttempt.value;
          const actionAttempt = await attemptDiscordAction(async () => {
            if (action === 'ban') { await member.ban({ reason }); return 'banni'; }
            if (action === 'kick') { await member.kick(reason); return 'expulse'; }
            await member.timeout(600000, reason);
            return 'en timeout 10 minutes';
          });
          if (!actionAttempt.ok) {
            await i.editReply({ embeds: [toEmbed(failureEmbed('Action impossible', actionAttempt.error, { action: 'Appliquer une sanction', target: '<@' + userId + '>' }))] }).catch(() => {});
            return;
          }
          done = actionAttempt.value;
        }
        const recorded = await attemptDiscordAction(() => prisma.sanction.create({
          data: { botId: bot.id, guildId: i.guild!.id, userId: String(userId), moderatorId: (i.member as any).id, type: action, reason },
        }));
        if (!recorded.ok) {
          if (action === 'warn') {
            await i.editReply({ embeds: [toEmbed(failureEmbed('Avertissement impossible', recorded.error, { action: 'Enregistrer un avertissement', target: '<@' + userId + '>' }))] }).catch(() => {});
            return;
          }
          await i.editReply({ embeds: [toEmbed(storageFailureEmbed('Sanction appliquee, historique non enregistre', '<@' + userId + '> a ete ' + done + ', mais la sanction n a pas pu etre enregistree.'))] }).catch(() => {});
          return;
        }
        try {
          const cfg2 = await prisma.guildConfig.findUnique({ where: { botId_guildId: { botId: bot.id, guildId: i.guild.id } } });
          if (cfg2?.logChannelId && (await journalOn(bot.id, i.guild.id, 'moderation'))) {
            const lch = i.guild.channels.cache.get(cfg2.logChannelId);
            if (lch && lch.isTextBased()) {
              await (lch as any).send({ embeds: [toEmbed({ title: 'Sanction', description: '<@' + userId + '> ' + done + ' par <@' + (i.member as any).id + '> (' + action + ')', footer: 'Journal moderation' })] }).catch(() => {});
            }
          }
        } catch { /* journal indisponible */ }
        await i.editReply({ embeds: [toEmbed(successEmbed('Sanction appliquee', '<@' + userId + '> ' + done + '.', [
          { name: 'Action', value: action, inline: true },
          { name: 'Moderateur', value: '<@' + (i.member as any).id + '>', inline: true },
        ]))] }).catch(() => {});
        return;
      }
      if (i.isButton() && i.customId === 'cfg:ar:toggle' && i.guild) {
        await i.deferUpdate().catch(() => {});
        const st = await antiraidState(bot.id, i.guild.id);
        await saveAntiraid(bot.id, i.guild.id, { ...st, enabled: !st.enabled }).catch(() => {});
        const payload = await self.cfgPayload(bot, i.guild, 'antiraid').catch(() => null);
        if (payload) await i.editReply(payload).catch(() => {});
        return;
      }
      if (i.isButton() && i.customId === 'cfg:ar:threshold' && i.guild) {
        const st = await antiraidState(bot.id, i.guild.id);
        const modal = new ModalBuilder().setCustomId('cfg:ar:threshold_modal').setTitle('Seuil antiraid');
        modal.addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder().setCustomId('value').setLabel('Arrivees par minute avant alerte').setStyle(TextInputStyle.Short).setMaxLength(2).setValue(String(st.joinsPerMinute)),
          ),
        );
        await i.showModal(modal).catch(() => {});
        return;
      }
      if (i.isModalSubmit() && i.customId === 'cfg:ar:threshold_modal' && i.guild) {
        await i.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
        const st = await antiraidState(bot.id, i.guild.id);
        const n = Number(i.fields.getTextInputValue('value').replace(/[^0-9]/g, ''));
        await saveAntiraid(bot.id, i.guild.id, { ...st, joinsPerMinute: Number.isFinite(n) ? Math.max(3, Math.min(50, n)) : st.joinsPerMinute }).catch(() => {});
        await i.editReply({ content: 'Seuil antiraid enregistre.' }).catch(() => {});
        return;
      }
      if (i.isButton() && (i.customId === 'cfg:am:invites' || i.customId === 'cfg:am:links') && i.guild) {
        await i.deferUpdate().catch(() => {});
        const rules = await automodRules(bot.id, i.guild.id);
        const key = i.customId === 'cfg:am:invites' ? 'invites' : 'links';
        const next = { ...rules, [key]: !rules[key] } as AutomodRules;
        await saveAutomodRules(bot.id, i.guild.id, next).catch(() => {});
        const payload = await self.cfgPayload(bot, i.guild, 'automod').catch(() => null);
        if (payload) await i.editReply(payload).catch(() => {});
        return;
      }
      if (i.isButton() && (i.customId === 'cfg:nv:min' || i.customId === 'cfg:nv:max') && i.guild) {
        const lv = await levelsConfig(bot.id, i.guild.id);
        const isMin = i.customId === 'cfg:nv:min';
        const modal = new ModalBuilder().setCustomId(isMin ? 'cfg:nv:min_modal' : 'cfg:nv:max_modal').setTitle(isMin ? 'Gain XP minimum' : 'Gain XP maximum');
        modal.addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder().setCustomId('value').setLabel('XP par message (1 a 100)').setStyle(TextInputStyle.Short).setMaxLength(3).setValue(String(isMin ? lv.min : lv.max)),
          ),
        );
        await i.showModal(modal).catch(() => {});
        return;
      }
      if (i.isModalSubmit() && (i.customId === 'cfg:nv:min_modal' || i.customId === 'cfg:nv:max_modal') && i.guild) {
        await i.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
        const lv = await levelsConfig(bot.id, i.guild.id);
        const n = Number(i.fields.getTextInputValue('value').replace(/[^0-9]/g, ''));
        if (!Number.isFinite(n) || n < 1) {
          await i.editReply({ content: 'Valeur invalide.' }).catch(() => {});
          return;
        }
        const next = i.customId === 'cfg:nv:min_modal' ? { ...lv, min: n } : { ...lv, max: n };
        await saveLevelsConfig(bot.id, i.guild.id, next).catch(() => {});
        const payload = await self.cfgPayload(bot, i.guild, 'niveaux').catch(() => null);
        if (payload) await i.editReply(payload).catch(() => {});
        return;
      }
      if (i.isButton() && i.customId.startsWith('cfg:lg:') && i.guild) {
        await i.deferUpdate().catch(() => {});
        const kind = i.customId.slice('cfg:lg:'.length) as JournalKind;
        if (kind === 'messages' || kind === 'members' || kind === 'salons' || kind === 'moderation') {
          const flags = await journalFlags(bot.id, i.guild.id);
          await saveJournalFlags(bot.id, i.guild.id, { ...flags, [kind]: !flags[kind] }).catch(() => {});
          const payload = await self.cfgPayload(bot, i.guild, 'logs').catch(() => null);
          if (payload) await i.editReply(payload).catch(() => {});
        }
        return;
      }
      if (i.isButton() && i.customId === 'cfg:am:mentions' && i.guild) {
        const rules = await automodRules(bot.id, i.guild.id);
        const modal = new ModalBuilder().setCustomId('cfg:am:mentions_modal').setTitle('Seuil de mentions');
        modal.addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder().setCustomId('value').setLabel('Mentions autorisees par message (0 = off)').setStyle(TextInputStyle.Short).setMaxLength(2).setValue(String(rules.mentions)),
          ),
        );
        await i.showModal(modal).catch(() => {});
        return;
      }
      if (i.isModalSubmit() && i.customId === 'cfg:am:mentions_modal' && i.guild) {
        await i.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
        const rules = await automodRules(bot.id, i.guild.id);
        const n = Number(i.fields.getTextInputValue('value').replace(/[^0-9]/g, ''));
        await saveAutomodRules(bot.id, i.guild.id, { ...rules, mentions: Number.isFinite(n) ? Math.max(0, Math.min(25, n)) : rules.mentions }).catch(() => {});
        await i.editReply({ content: 'Seuil enregistre.' }).catch(() => {});
        return;
      }
      if (i.isButton() && i.customId === 'cfg:am:words' && i.guild) {
        const rules = await automodRules(bot.id, i.guild.id);
        const modal = new ModalBuilder().setCustomId('cfg:am:words_modal').setTitle('Mots interdits');
        modal.addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder().setCustomId('value').setLabel('Mots separes par des virgules').setStyle(TextInputStyle.Paragraph).setMaxLength(1000).setRequired(false).setValue(rules.words.join(', ').slice(0, 1000)),
          ),
        );
        await i.showModal(modal).catch(() => {});
        return;
      }
      if (i.isModalSubmit() && i.customId === 'cfg:am:words_modal' && i.guild) {
        await i.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
        const rules = await automodRules(bot.id, i.guild.id);
        const words = i.fields.getTextInputValue('value').split(',').map((w) => w.trim()).filter(Boolean).slice(0, 100);
        await saveAutomodRules(bot.id, i.guild.id, { ...rules, words }).catch(() => {});
        await i.editReply({ content: words.length + ' mot(s) enregistre(s).' }).catch(() => {});
        return;
      }
      if (i.isRoleSelectMenu() && i.customId === 'cfg:am:exempt' && i.guild) {
        await i.deferUpdate().catch(() => {});
        const rules = await automodRules(bot.id, i.guild.id);
        await saveAutomodRules(bot.id, i.guild.id, { ...rules, exemptRoles: i.values.slice(0, 10) }).catch(() => {});
        const payload = await self.cfgPayload(bot, i.guild, 'automod').catch(() => null);
        if (payload) await i.editReply(payload).catch(() => {});
        return;
      }
      if (i.isButton() && i.customId.startsWith('cfg:mod:') && i.guild) {
        await i.deferUpdate().catch(() => {});
        const name = i.customId.slice('cfg:mod:'.length);
        if (!(MODULES as readonly string[]).includes(name)) {
          await i.editReply({ content: 'Module inconnu.' }).catch(() => {});
          return;
        }
        const on = await moduleOn(bot.id, i.guild.id, name);
        await (prisma as any).moduleSettings.upsert({
          where: { guildId_moduleId: { guildId: i.guild.id, moduleId: bot.id + ':' + name } },
          update: { enabled: !on },
          create: { guildId: i.guild.id, moduleId: bot.id + ':' + name, enabled: !on },
        }).catch(() => {});
        moduleCache.set(bot.id + ':' + i.guild.id + ':' + name, { on: !on, at: Date.now() });
        const payload = await self.cfgPayload(bot, i.guild, 'modules').catch(() => null);
        if (payload) await i.editReply(payload).catch(() => {});
        return;
      }
      if (i.isButton() && i.customId === 'cfg:btn:prefix' && i.guild) {
        const prefix = await prefixFor(bot.id, i.guild.id, '!');
        const modal = new ModalBuilder().setCustomId('cfg:modal:prefix').setTitle('Changer le prefixe');
        modal.addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder().setCustomId('value').setLabel('Nouveau prefixe').setStyle(TextInputStyle.Short).setMaxLength(3).setValue(prefix),
          ),
        );
        await i.showModal(modal).catch(() => {});
        return;
      }
      if (i.isButton() && i.customId.startsWith('setup:step:') && i.guild) {
        const step = i.customId.slice('setup:step:'.length);
        if (isSetupStep(step)) {
          await i.deferUpdate().catch(() => {});
          const payload = await self.setupPayload(bot, i.guild, step, setupStepRubric(step)).catch(() => null);
          if (payload) await i.editReply(payload).catch(() => {});
        }
        return;
      }
      if (i.isButton() && i.customId === 'setup:refresh' && i.guild) {
        await i.deferUpdate().catch(() => {});
        const payload = await self.setupPayload(bot, i.guild, 'apercu').catch(() => null);
        if (payload) await i.editReply(payload).catch(() => {});
        return;
      }
      if (i.isButton() && i.customId === 'setup:open:config' && i.guild) {
        await i.deferUpdate().catch(() => {});
        const payload = await self.cfgPayload(bot, i.guild, 'apercu').catch(() => null);
        if (payload) await i.editReply(payload).catch(() => {});
        return;
      }
      if (i.isButton() && i.customId === 'cfg:btn:welcometext' && i.guild) {
        const cfg = await prisma.guildConfig.findUnique({ where: { botId_guildId: { botId: bot.id, guildId: i.guild.id } } }).catch(() => null);
        const modal = new ModalBuilder().setCustomId('cfg:modal:welcome').setTitle('Texte d accueil');
        modal.addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder().setCustomId('value').setLabel('Message ({membre}, {serveur}, {membres})').setStyle(TextInputStyle.Paragraph).setMaxLength(1500).setRequired(false).setValue((cfg?.welcomeText ?? '').slice(0, 1500)),
          ),
        );
        await i.showModal(modal).catch(() => {});
        return;
      }
      if (i.isButton() && i.customId === 'cfg:btn:log-test' && i.guild) {
        await i.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
        const cfg = await prisma.guildConfig.findUnique({ where: { botId_guildId: { botId: bot.id, guildId: i.guild.id } } }).catch(() => null);
        const channel = cfg?.logChannelId ? i.guild.channels.cache.get(cfg.logChannelId) : null;
        if (!channel || !('send' in channel)) {
          await i.editReply({ content: 'Aucun salon de journal valide. Choisis-le dans le sélecteur ci-dessus.' }).catch(() => {});
          return;
        }
        const sent = await (channel as { send: (o: unknown) => Promise<unknown> }).send({ embeds: [new EmbedBuilder().setColor(0x4f46e5).setTitle('Journal de test').setDescription('Ce message confirme que le salon de journal reçoit bien les événements de **' + i.guild.name + '**.')] }).then(() => true).catch(() => false);
        await i.editReply({ content: sent ? 'Message de test envoyé dans <#' + cfg!.logChannelId + '>.' : 'Impossible d’envoyer le message de test dans ce salon.' }).catch(() => {});
        return;
      }
      if (i.isButton() && i.customId === 'cfg:btn:welcome-test' && i.guild) {
        await i.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
        const cfg = await prisma.guildConfig.findUnique({ where: { botId_guildId: { botId: bot.id, guildId: i.guild.id } } }).catch(() => null);
        const channel = cfg?.welcomeChannelId ? i.guild.channels.cache.get(cfg.welcomeChannelId) : null;
        if (!channel || !('send' in channel)) {
          await i.editReply({ content: 'Aucun salon d’accueil valide. Choisis-le dans le sélecteur ci-dessus.' }).catch(() => {});
          return;
        }
        const member = i.member as GuildMember | null;
        const text = String(cfg?.welcomeText ?? 'Bienvenue {membre} sur {serveur} !')
          .replace(/\{membre\}/g, member ? '<@' + member.id + '>' : 'membre test')
          .replace(/\{serveur\}/g, i.guild.name)
          .replace(/\{membres\}/g, String(i.guild.memberCount));
        const sent = await (channel as { send: (o: unknown) => Promise<unknown> }).send({ content: text }).then(() => true).catch(() => false);
        await i.editReply({ content: sent ? 'Message de test envoyé dans <#' + cfg!.welcomeChannelId + '>.' : 'Impossible d’envoyer le message de test dans ce salon.' }).catch(() => {});
        return;
      }
      if (i.isModalSubmit() && i.customId === 'cfg:modal:prefix' && i.guild) {
        await i.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
        const value = i.fields.getTextInputValue('value').trim().slice(0, 3) || '!';
        const before = { prefix: await prefixFor(bot.id, i.guild.id, '!') };
        const preview = previewConfigChange({ schema: prefixPreviewSchema, before, patch: { prefix: value }, context: { memberCount: i.guild.memberCount, channelCount: i.guild.channels.cache.size } });
        if (!preview.ok || !preview.previewId || !preview.after) {
          await i.editReply({ content: 'Prévisualisation impossible : ' + (preview.errors.join(' ; ') || 'valeur invalide.') }).catch(() => {});
          return;
        }
        prefixPreviews.set(preview.previewId, { botId: bot.id, guildId: i.guild.id, userId: i.user.id, expiresAt: Date.now() + 120_000, preview });
        const changes = preview.diff.map((d) => '- ' + d.path + ' : ' + String(d.before ?? '∅') + ' → ' + String(d.after ?? '∅')).join('\n') || '- aucun changement';
        const impact = preview.impact ? 'Impact estimé : ' + preview.impact.changedFields + ' champ(s), risque ' + preview.impact.risk + '.' : '';
        await i.editReply({ content: 'Aperçu de la configuration\n' + changes + '\n' + impact + '\nConfirmez pour appliquer cette modification.', components: [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId('cfg:pv:ok:' + preview.previewId).setLabel('Confirmer').setStyle(ButtonStyle.Success), new ButtonBuilder().setCustomId('cfg:pv:no:' + preview.previewId).setLabel('Annuler').setStyle(ButtonStyle.Secondary))] }).catch(() => {});
        return;
      }
      if (i.isButton() && i.customId.startsWith('cfg:pv:') && i.guild) {
        await i.deferUpdate().catch(() => {});
        const [, , action, previewId] = i.customId.split(':');
        const pending = previewId ? prefixPreviews.get(previewId) : undefined;
        if (!pending || pending.botId !== bot.id || pending.guildId !== i.guild.id || pending.userId !== i.user.id || pending.expiresAt < Date.now()) {
          if (previewId) prefixPreviews.delete(previewId);
          await i.editReply({ content: 'Aperçu expiré ou introuvable. Relancez la modification.', components: [] }).catch(() => {});
          return;
        }
        if (action === 'no') {
          prefixPreviews.delete(previewId!);
          await i.editReply({ content: 'Modification annulée.', components: [] }).catch(() => {});
          return;
        }
        const applied = await applyConfigPreview(pending.preview, previewId, async (next) => {
          await prisma.guildConfig.upsert({ where: { botId_guildId: { botId: bot.id, guildId: i.guild!.id } }, update: { prefix: next.prefix }, create: { botId: bot.id, guildId: i.guild!.id, prefix: next.prefix } });
          prefixCache.set(bot.id + ':' + i.guild!.id, next.prefix);
          return next;
        });
        prefixPreviews.delete(previewId!);
        await i.editReply({ content: applied.applied ? 'Prefixe enregistre : ' + (applied.result?.prefix ?? '') : 'Modification refusée : ' + applied.errors.join(' ; '), components: [] }).catch(() => {});
        return;
      }
      if (i.isModalSubmit() && i.customId === 'cfg:modal:welcome' && i.guild) {
        await i.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
        const value = i.fields.getTextInputValue('value').trim().slice(0, 1500);
        await prisma.guildConfig.upsert({ where: { botId_guildId: { botId: bot.id, guildId: i.guild.id } }, update: { welcomeText: value || null }, create: { botId: bot.id, guildId: i.guild.id, prefix: '!', welcomeText: value || null } }).catch(() => {});
        await i.editReply({ content: value ? 'Texte d accueil enregistre.' : 'Texte d accueil remis par defaut.' }).catch(() => {});
        return;
      }
      if (i.isChannelSelectMenu() && i.customId === 'cfg:ch:welcome' && i.guild) {
        await i.deferUpdate().catch(() => {});
        const chosen = i.values[0] ?? null;
        await prisma.guildConfig.upsert({ where: { botId_guildId: { botId: bot.id, guildId: i.guild.id } }, update: { welcomeChannelId: chosen }, create: { botId: bot.id, guildId: i.guild.id, prefix: '!', welcomeChannelId: chosen } }).catch(() => {});
        const payload = await self.cfgPayload(bot, i.guild, 'accueil').catch(() => null);
        if (payload) await i.editReply(payload).catch(() => {});
        return;
      }
      if (i.isChannelSelectMenu() && i.customId === 'cfg:ch:log' && i.guild) {
        await i.deferUpdate().catch(() => {});
        const chosen = i.values[0] ?? null;
        await prisma.guildConfig.upsert({ where: { botId_guildId: { botId: bot.id, guildId: i.guild.id } }, update: { logChannelId: chosen }, create: { botId: bot.id, guildId: i.guild.id, prefix: '!', logChannelId: chosen } }).catch(() => {});
        const payload = await self.cfgPayload(bot, i.guild, 'logs').catch(() => null);
        if (payload) await i.editReply(payload).catch(() => {});
        return;
      }
      if (i.isRoleSelectMenu() && i.customId === 'cfg:role:auto' && i.guild) {
        await i.deferUpdate().catch(() => {});
        const chosen = i.values[0] ?? null;
        await prisma.guildConfig.upsert({ where: { botId_guildId: { botId: bot.id, guildId: i.guild.id } }, update: { autoRoleId: chosen }, create: { botId: bot.id, guildId: i.guild.id, prefix: '!', autoRoleId: chosen } }).catch(() => {});
        const payload = await self.cfgPayload(bot, i.guild, 'accueil').catch(() => null);
        if (payload) await i.editReply(payload).catch(() => {});
        return;
      }
      if (i.isChannelSelectMenu() && i.customId === 'cfg:ch:ticketcat' && i.guild) {
        await i.deferUpdate().catch(() => {});
        const chosen = i.values[0] ?? null;
        const current = await (prisma as any).moduleSettings
          .findUnique({ where: { guildId_moduleId: { guildId: i.guild.id, moduleId: bot.id + ':tickets' } } })
          .catch(() => null);
        const settings = { ...((current?.settings as Record<string, unknown>) ?? {}), categoryId: chosen };
        await (prisma as any).moduleSettings.upsert({
          where: { guildId_moduleId: { guildId: i.guild.id, moduleId: bot.id + ':tickets' } },
          update: { settings },
          create: { guildId: i.guild.id, moduleId: bot.id + ':tickets', settings },
        }).catch(() => {});
        ticketCache.delete(bot.id + ':' + i.guild.id);
        const payload = await self.cfgPayload(bot, i.guild, 'tickets').catch(() => null);
        if (payload) await i.editReply(payload).catch(() => {});
        return;
      }
      if (i.isStringSelectMenu() && i.customId === 'cfg:rubric' && i.guild) {
        await i.deferUpdate().catch(() => {});
        const payload = await self.cfgPayload(bot, i.guild, i.values[0]).catch(() => null);
        if (payload) await i.editReply(payload).catch(() => {});
        return;
      }
      if (i.isButton() && i.customId === 'cfg:toggle:automod' && i.guild) {
        await i.deferUpdate().catch(() => {});
        const cfg = await prisma.guildConfig.findUnique({ where: { botId_guildId: { botId: bot.id, guildId: i.guild.id } } }).catch(() => null);
        const on = !cfg?.automod;
        await prisma.guildConfig.upsert({ where: { botId_guildId: { botId: bot.id, guildId: i.guild.id } }, update: { automod: on }, create: { botId: bot.id, guildId: i.guild.id, prefix: '!', automod: on } }).catch(() => {});
        const payload = await self.cfgPayload(bot, i.guild).catch(() => null);
        if (payload) await i.editReply(payload).catch(() => {});
        return;
      }
      if (i.isButton() && i.customId.startsWith('partenariat:') && i.guild) {
        const parts = i.customId.split(':');
        const action = parts[1] ?? '';
        const code = parts[2] ?? '';
        const member = (i.member as GuildMember | null) ?? null;
        if (action === 'proposer') {
          await i.showModal(buildPartnerRequestModal()).catch(() => {});
          return;
        }
        if (action === 'activer') {
          if (!member?.permissions.has(PermissionFlagsBits.ManageGuild)) {
            await replyPartnerNoticeOnce(i, 'Permission Gérer le serveur requise.');
            return;
          }
          await ackReplyThenEdit(i, { flags: MessageFlags.Ephemeral }, async () => {
            const result = await performPartnerActivation(self.partnersRuntime, {
              guildId: i.guild!.id,
              guildName: i.guild!.name,
              guildMemberCount: i.guild!.memberCount,
              inviteProvider: createPartnerInviteProvider(i.guild as unknown as PartnerInviteGuildLike),
            }).catch(() => ({ ok: false, message: 'Activation de la fiche indisponible. Réessaie.' }));
            return { content: result.message };
          });
          return;
        }
        if (action === 'resync') {
          if (!member?.permissions.has(PermissionFlagsBits.ManageGuild)) {
            await replyPartnerNoticeOnce(i, 'Permission Gérer le serveur requise.');
            return;
          }
          await ackReplyThenEdit(i, { flags: MessageFlags.Ephemeral }, async () => {
            const result = await performPartnerResync(self.partnersRuntime, {
              guildId: i.guild!.id,
              guildName: i.guild!.name,
              guildMemberCount: i.guild!.memberCount,
              inviteProvider: createPartnerInviteProvider(i.guild as unknown as PartnerInviteGuildLike),
            }).catch(() => ({ ok: false, message: 'Resynchronisation de la fiche indisponible. Réessaie.' }));
            return { content: result.message };
          });
          return;
        }
        if (action === 'code') {
          if (!member?.permissions.has(PermissionFlagsBits.ManageGuild)) {
            await replyPartnerNoticeOnce(i, 'Permission Gérer le serveur requise.');
            return;
          }
          await ackReplyThenEdit(i, { flags: MessageFlags.Ephemeral }, async () => {
            const result = await recallPartnerCode(self.partnersRuntime, i.guild!.id).catch(() => ({
              ok: false,
              message: 'Rappel du code serveur indisponible. Réessaie.',
            }));
            return { content: result.message };
          });
          return;
        }
        if (action === 'accepter' || action === 'refuser' || action === 'rompre') {
          if (!member?.permissions.has(PermissionFlagsBits.ManageGuild)) {
            await replyPartnerNoticeOnce(i, 'Permission Gérer le serveur requise.');
            return;
          }
          const linkId = code;
          if (!linkId) {
            await replyPartnerNoticeOnce(i, 'Lien de partenariat introuvable.');
            return;
          }
          await ackReplyThenEdit(i, { flags: MessageFlags.Ephemeral }, async () => {
            const result = await performPartnerLinkAction(self.partnersRuntime, i.guild!.id, action, linkId, member.user.tag).catch(() => ({
              ok: false,
              message: 'Action Partenariats indisponible. Réessaie.',
            }));
            return { content: result.message };
          });
          return;
        }
        if (action === 'modifier') {
          if (!member?.permissions.has(PermissionFlagsBits.ManageGuild)) {
            await replyPartnerNoticeOnce(i, 'Permission Gérer le serveur requise.');
            return;
          }
          const prepared = buildCachedPartnerEditModal(self.partnersRuntime, i.guild.id, i.guild.name);
          if (!prepared.ok) {
            await replyPartnerNoticeOnce(i, prepared.message);
            return;
          }
          await i.showModal(prepared.modal).catch(() => {});
          return;
        }
        if (action === 'apercu') {
          await i.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
          const preview = await previewPartnerOwnPub(self.partnersRuntime, i.guild!.id).catch(() => ({
            ok: false,
            message: 'Aperçu de ma pub indisponible. Réessaie.',
          }));
          await i.editReply({ content: preview.message }).catch(() => {});
          return;
        }
        if (action === 'liste') {
          await ackPartnerPanelUpdate(i, () => buildPartnersLinksPanel(self.partnersRuntime, i.guild!.id), { errorNotice: 'Liste des partenariats indisponible. Réessaie.' });
          return;
        }
        if (action === 'demander') {
          if (!member?.permissions.has(PermissionFlagsBits.ManageGuild)) {
            await replyPartnerNoticeOnce(i, 'Permission Gérer le serveur requise.');
            return;
          }
          await ackReplyThenEdit(i, { flags: MessageFlags.Ephemeral }, async () => {
            const result = await performPartnerRequest(self.partnersRuntime, i.guild!.id, code, member.user.tag, i.guild!.memberCount).catch(() => ({
              ok: false,
              message: 'Demande de partenariat indisponible. Réessaie.',
            }));
            if (!result.ok && 'resync' in result && result.resync) {
              const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
                new ButtonBuilder().setCustomId('partenariat:resync').setLabel('Synchroniser ma fiche').setStyle(ButtonStyle.Primary).setEmoji('🔄'),
              );
              return { content: result.message, components: [row] };
            }
            return { content: result.message };
          });
          return;
        }
        if (action === 'refresh') {
          const guild = i.guild!;
          await ackPartnerPanelUpdate(i, async () => {
            if (!code) {
              await performPartnerResync(self.partnersRuntime, {
                guildId: guild.id,
                guildName: guild.name,
                guildMemberCount: guild.memberCount,
                onlyIfStale: true,
                inviteProvider: createPartnerInviteProvider(guild as unknown as PartnerInviteGuildLike),
              }).catch(() => null);
            }
            return self.partnersPayload(guild, member, code ? [code] : []);
          }, { errorNotice: 'Actualisation des partenariats indisponible. Réessaie.' });
          return;
        }
        return;
      }
      if (i.isModalSubmit() && i.customId === 'partenariat:code' && i.guild) {
        await i.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
        const code = i.fields.getTextInputValue('code');
        const payload = await self.partnersPayload(i.guild, (i.member as GuildMember | null) ?? null, code ? [code] : []).catch(() => null);
        if (payload) await i.editReply(payload).catch(() => {});
        else await i.editReply({ content: 'Recherche de partenariat indisponible. Réessaie.' }).catch(() => {});
        return;
      }
      if (i.isModalSubmit() && i.customId === 'partenariat:fiche' && i.guild) {
        const member = (i.member as GuildMember | null) ?? null;
        if (!member?.permissions.has(PermissionFlagsBits.ManageGuild)) {
          await replyPartnerNoticeOnce(i, 'Permission Gérer le serveur requise.');
          return;
        }
        await i.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
        const readField = (id: string): string => {
          try {
            return i.fields.getTextInputValue(id);
          } catch {
            return '';
          }
        };
        const raw = {
          name: readField('name'),
          pub: readField('pub'),
          invite: readField('invite'),
          open: readField('open'),
          min_members: readField('min_members'),
        };
        const result = await performPartnerFicheUpdate(
          self.partnersRuntime,
          i.guild.id,
          raw,
          i.guild.memberCount,
          createPartnerInviteProvider(i.guild as unknown as PartnerInviteGuildLike),
        ).catch(() => ({ ok: false, message: 'Mise à jour de la fiche indisponible.' }));
        if (!result.ok) {
          await i.editReply({ content: result.message }).catch(() => {});
          return;
        }
        const parsed = parsePartnerFicheForm(raw);
        if (parsed.ok) {
          const profileCode = 'code' in result ? result.code ?? undefined : undefined;
          const cachedInvite = 'invite' in result && typeof result.invite === 'string' && result.invite ? result.invite : parsed.value.invite;
          rememberPartnerProfile(i.guild.id, { ...parsed.value, invite: cachedInvite, code: profileCode, members: i.guild.memberCount, member_count: i.guild.memberCount });
        }
        const payload = await self.partnersPayload(i.guild, member, []).catch(() => null);
        if (payload) await i.editReply({ content: result.message, ...payload }).catch(() => {});
        else await i.editReply({ content: result.message }).catch(() => {});
        return;
      }
      if (i.isButton() && i.customId.startsWith('admin:refresh:') && i.guild) {
        const name = i.customId.slice('admin:refresh:'.length);
        if (!isStructuredPanelCommand(name)) return;
        const cmd = findCommand(name);
        if (!cmd) return;
        const ownerId = await botOwner(bot.id);
        const ownerOk = i.user.id === i.guild.ownerId || i.user.id === ownerId;
        if (cmd.owner && !ownerOk) {
          await i.reply({ content: 'Réservé au propriétaire du bot ou du serveur.', flags: MessageFlags.Ephemeral }).catch(() => {});
          return;
        }
        if (cmd.permission && !i.memberPermissions?.has(cmd.permission) && i.user.id !== ownerId) {
          await i.reply({ content: 'Permission insuffisante pour actualiser ce panneau.', flags: MessageFlags.Ephemeral }).catch(() => {});
          return;
        }
        await i.deferUpdate().catch(() => {});
        try {
          const prefix = await prefixFor(bot.id, i.guild.id, '!');
          const ctx = self.context(bot, i.guild, (i.member as GuildMember | null) ?? null, [], prefix, i.channelId);
          const spec = await cmd.run(ctx);
          const payload = buildStructuredPanel(name, spec, { prefix, panelUrl: publicUrl + '/bot/' + bot.id });
          await i.editReply(payload).catch(() => {});
        } catch (err) {
          self.logger.error('Actualisation panneau admin en echec', { cmd: name, error: String(err) });
          await i.editReply({ content: 'Impossible d actualiser ce panneau.' }).catch(() => {});
        }
        return;
      }
      if (i.isUserContextMenuCommand() || i.isMessageContextMenuCommand()) {
        const botOwnerId = await botOwner(bot.id);
        await handleContextMenuInteraction(i, { botId: bot.id, guildOwnerId: i.guild?.ownerId ?? null, botOwnerId }).catch(() => {});
        return;
      }
      if (!i.isChatInputCommand() || !i.guild) return;
      const subcommand = i.options.getSubcommand(false);
      const resolvedName = subcommand ? resolveGroupedSlashCommand(i.commandName, subcommand) ?? i.commandName : i.commandName;
      const cmd = findCommand(resolvedName);
      if (!cmd) return;
      const optionData = flattenSlashOptions(i.options.data);
      if (!licenceAllows(bot.licenceState) && !LICENCE_EXEMPT.has(cmd.name)) {
        await i.reply({ ...buildLicenceBlockPanel(bot.licenceState), flags: MessageFlags.Ephemeral }).catch(() => {});
        return;
      }
      if (cmd.name === 'licence' && /^(prive|privé|mp|dm|reveal|complet|complete)$/i.test(String(optionData.find((o) => o.type === 3)?.value ?? '').trim())) {
        const licenceOwner = await botOwner(bot.id);
        const canReveal = licenceOwner ? i.user.id === licenceOwner : i.user.id === i.guild.ownerId;
        if (!canReveal) {
          await i.reply({ ...buildLicenceNoticePanel('Licence', 'Seul le propriétaire du bot (ou du serveur à défaut) peut demander la clé complète en message privé.'), flags: MessageFlags.Ephemeral }).catch(() => {});
          return;
        }
        try {
          await i.user.send(buildLicenceRevealPanel(bot.name, bot.licence, bot.plan, bot.licenceState.state));
          await i.reply({ ...buildLicenceNoticePanel('Licence', 'Clé complète envoyée en message privé.'), flags: MessageFlags.Ephemeral }).catch(() => {});
        } catch {
          await i.reply({ ...buildLicenceNoticePanel('Licence', 'Impossible de t’envoyer un message privé : active les MP puis réessaie.'), flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        return;
      }
      if (cmd.name === 'licence' && bot.licenceState.state !== 'ACTIVE') {
        await i.reply({ ...buildLicenceBlockPanel(bot.licenceState), flags: MessageFlags.Ephemeral }).catch(() => {});
        return;
      }
      if (!(await self.moduleOn(bot.id, cmd.category))) {
        await i.reply({ content: 'Cette famille de commandes est desactivee sur ce bot.', flags: MessageFlags.Ephemeral }).catch(() => {});
        return;
      }
      const userOwner = await botOwner(bot.id);
      if (isPending(bot.id, i.guild.id) && !SETUP_EXEMPT.has(cmd.name)) {
        const isOwner = i.user.id === i.guild.ownerId || i.user.id === userOwner;
        await i.reply({ embeds: [isOwner ? setupEmbed(bot.name, i.guild.name, publicUrl) : waitingEmbed('!')], flags: MessageFlags.Ephemeral }).catch(() => {});
        return;
      }
      if (cmd.permission && !i.memberPermissions?.has(cmd.permission) && i.user.id !== userOwner) {
        self.recordClientCommand(bot.id, i.user.id, i.guild?.id ?? null, cmd, 'denied', 'slash', 'permission manquante');
        await i.reply({ content: 'Tu n as pas la permission pour ' + cmd.name + '.', flags: MessageFlags.Ephemeral }).catch(() => {});
        return;
      }
      const prefix = await prefixFor(bot.id, i.guild.id, '!');
      await EXTENSION_RUNTIME.loadGuild(bot.id, i.guild.id);
      const slashExtensionScope = { botId: bot.id, guildId: i.guild.id };
      const slashExtOwner = EXTENSION_RUNTIME.ownerOf(cmd.name);
      if (slashExtOwner && !EXTENSION_RUNTIME.isActive(slashExtOwner, slashExtensionScope)) {
        await i.reply({ content: 'Cette extension est désactivée ou momentanément isolée par le manager.', flags: MessageFlags.Ephemeral }).catch(() => {});
        return;
      }
      if (cmd.name === 'extensions') {
        if (!canManageExtensions(i.memberPermissions ?? null, i.user.id, i.guild.ownerId, userOwner)) {
          await i.reply({ content: 'Réservé au propriétaire du bot, au propriétaire du serveur ou à un manager (Gérer le serveur).', flags: MessageFlags.Ephemeral }).catch(() => {});
          return;
        }
        await sendExtensionsPanelWithV2Fallback((payload) => i.reply(payload as unknown as InteractionReplyOptions), EXTENSION_RUNTIME, { plan: bot.plan, prefix, scope: slashExtensionScope }, {
          onFallback: (info) => self.logger.warn('Repli Components V2 vers embed', { cmd: 'extensions', reason: info.reason }),
        }).catch(() => {});
        return;
      }
      if (cmd.name === 'aide') {
        const guild = i.guild;
        const member = (i.member as GuildMember | null) ?? null;
        const helpCtx = await self.helpContext(bot, guild, member).catch(() => null);
        if (!helpCtx) {
          await i.reply({ content: "Le centre d'aide n'a pas pu etre prepare. Reessaie dans un instant.", flags: MessageFlags.Ephemeral }).catch(() => {});
          return;
        }
        if (!i.deferred && !i.replied) await i.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
        await sendHelpWithV2Fallback((payload) => i.editReply(payload as unknown as InteractionEditReplyOptions), helpCtx, undefined, 0, {
          onFallback: (info) => self.logger.warn('Repli Components V2 vers embed', { cmd: cmd.name, reason: info.reason }),
        }).catch(() => {});
        return;
      }
      if (cmd.name === 'setup' && i.guild) {
        await ackReplyThenEdit(i, {}, () => self.setupPayload(bot, i.guild!, 'apercu'));
        return;
      }
      if (cmd.name === 'config') {
        const payload = await self.cfgPayload(bot, i.guild).catch(() => null);
        if (payload) await i.reply(payload).catch(() => {});
        else await i.reply({ embeds: [toEmbed(storageFailureEmbed('Configuration indisponible', 'Le panneau de configuration n a pas pu etre ouvert. Reessaie dans un instant.'))] }).catch(() => {});
        return;
      }
      if (cmd.name === 'modpanel') {
        await i.reply(self.modPanelPayload()).catch(() => {});
        return;
      }
      if (cmd.name === 'rolemenu' && i.guild) {
        const menu = self.roleMenuPayload(i.guild);
        if (menu && i.channel && 'send' in i.channel) await (i.channel as any).send(menu).catch(() => {});
        await i.reply({ content: 'Menu de roles publie.', flags: MessageFlags.Ephemeral }).catch(() => {});
        return;
      }
      if (cmd.name === 'aide' || cmd.name === 'help') {
        const guild = i.guild;
        const member = (i.member as GuildMember | null) ?? null;
        const p = optionData.filter((o) => o.type === 3).map((o) => String(o.value));
        const helpCtx = await self.helpContext(bot, guild, member).catch(() => null);
        if (!helpCtx) {
          await i.reply({ content: "Le centre d'aide n'a pas pu etre prepare. Reessaie dans un instant.", flags: MessageFlags.Ephemeral }).catch(() => {});
          return;
        }
        if (!i.deferred && !i.replied) await i.deferReply().catch(() => {});
        await sendHelpWithV2Fallback((payload) => i.editReply(payload as unknown as InteractionEditReplyOptions), helpCtx, p[0], Number(p[1] ?? 0), {
          onFallback: (info) => self.logger.warn('Repli Components V2 vers embed', { cmd: cmd.name, reason: info.reason }),
        }).catch(() => {});
        return;
      }
      if (cmd.name === 'partenariat') {
        const argList = optionData.filter((o) => o.type === 3).map((o) => String(o.value));
        const payload = await self.partnersPayload(i.guild, (i.member as GuildMember | null) ?? null, argList).catch(() => null);
        if (payload) {
          await sendSpecWithV2Fallback((reply) => i.reply(reply as unknown as InteractionReplyOptions), { title: 'Partenariats', domain: 'general', v2Text: buildPartnersPanelV2Text(payload) }, payload, {
            category: 'Partenariats',
            v2Rows: payload.components as unknown as ReadonlyArray<ActionRowBuilder<ButtonBuilder>>,
            onFallback: (info) => self.logger.warn('Repli Components V2 vers embed', { cmd: cmd.name, reason: info.reason }),
          }).catch(() => {});
        }
        else await i.reply({ embeds: [toEmbed(buildPartnersUnavailableEmbed())] }).catch(() => {});
        return;
      }
      const args = optionData.map((o) => (o.type === 6 ? '<@' + String(o.value) + '>' : String(o.value)));
      const ctx = self.context(bot, i.guild, (i.member as GuildMember | null) ?? null, args, prefix, i.channelId);
      const target = await self.targetFromArgs(ctx, args);
      try {
        const spec = withFamilyV2Text(cmd.name, await cmd.run(ctx, target));
        if (cmd.name === 'prefixe') {
          const checked = checkPrefixInput(target.value ?? '');
          if (checked.ok) {
            const p = checked.value;
            if (isPending(bot.id, i.guild.id) && i.guild.ownerId !== i.user.id && i.user.id !== userOwner) {
              await i.reply({ content: 'Seul le propriétaire du bot ou du serveur peut terminer la configuration.', flags: MessageFlags.Ephemeral }).catch(() => {});
              return;
            }
            const saved = await saveGuildPrefix(bot.id, i.guild.id, p);
            if (!saved.ok) {
              self.logger.warn('Prefixe non enregistre', { bot: bot.id, guild: i.guild.id });
              await i.reply({ embeds: [toEmbed(storageFailureEmbed('Préfixe non enregistré', 'La configuration du serveur n a pas pu être enregistrée. Réessaie dans un instant.'))], flags: MessageFlags.Ephemeral }).catch(() => {});
              return;
            }
            prefixCache.set(bot.id + ':' + i.guild.id, p);
            clearPending(bot.id, i.guild.id);
          }
        }
        void prisma.botEvent.create({ data: { kind: 'cmd', message: cmd.name } }).catch(() => {});
        self.recordClientCommand(bot.id, i.user.id, i.guild?.id ?? null, cmd, 'succeeded', 'slash', cmd.category);
        if (isStructuredPanelCommand(cmd.name) && !spec.v2Text) {
          await i.reply(buildStructuredPanel(cmd.name, spec, { prefix, panelUrl: publicUrl + '/bot/' + bot.id }));
        } else if (isStructuredPanelCommand(cmd.name)) {
          const panel = buildStructuredPanel(cmd.name, spec, { prefix, panelUrl: publicUrl + '/bot/' + bot.id });
          await sendSpecWithV2Fallback((payload) => i.reply(payload as unknown as InteractionReplyOptions), spec, panel, {
            category: cmd.category,
            v2Rows: panel.components as unknown as ReadonlyArray<ActionRowBuilder<ButtonBuilder>>,
            onFallback: (info) => self.logger.warn('Repli Components V2 vers embed', { cmd: cmd.name, reason: info.reason }),
          });
        } else {
          const legacy = { embeds: [commandCardPayload(spec, cmd.category).embeds[0]!] };
          await sendSpecWithV2Fallback((payload) => i.reply(payload as unknown as InteractionReplyOptions), spec, legacy, {
            category: cmd.category,
            onFallback: (info) => self.logger.warn('Repli Components V2 vers embed', { cmd: cmd.name, reason: info.reason }),
          });
        }
      } catch (err) {
        self.recordClientCommand(bot.id, i.user.id, i.guild?.id ?? null, cmd, 'failed', 'slash', cmd.category);
        self.logger.error('Commande slash en echec', { cmd: cmd.name, error: String(err) });
        if (!i.replied) await i.reply({ content: 'Erreur pendant la commande.', flags: MessageFlags.Ephemeral }).catch(() => {});
      }
    });
  }

  /** Menu d aide : categories, pagination et permissions, identique en prefixe et en slash. */
  private async helpContext(bot: RunningBot, guild: Guild, member: GuildMember | null): Promise<HelpContext> {
    const [prefix, modules] = await Promise.all([
      prefixFor(bot.id, guild.id, '!'),
      prisma.botModule.findMany({ where: { botId: bot.id } }).catch(() => []),
    ]);
    const off = new Set<string>();
    for (const m of modules) if (!m.enabled) off.add(m.name);
    const enabled = new Set(CATEGORIES.map((c) => c.name));
    if (off.has('tickets')) enabled.delete('Tickets');
    if (off.has('niveaux')) enabled.delete('Activite');
    if (off.has('accueil')) enabled.delete('Accueil');
    await EXTENSION_RUNTIME.loadGuild(bot.id, guild.id);
    return { prefix, plan: bot.plan, licence: maskLicenceKey(bot.licence), member, enabledCategories: enabled, extensionScope: { botId: bot.id, guildId: guild.id }, publicUrl: process.env.PUBLIC_URL || 'https://nomite-bot-aeus.onrender.com' };
  }

  /** Menu d aide historique : repli embed garanti du rendu V2-109. */
  private async helpPayload(bot: RunningBot, guild: Guild, member: GuildMember | null, category?: string, page = 0) {
    return buildHelp(await this.helpContext(bot, guild, member), category, page);
  }

  private modPanelPayload() {
    return buildModPanel();
  }

  private roleMenuPayload(guild: Guild) {
    const roles = roleMenuRoles(guild.roles.cache.values(), guild.id);
    return buildRoleMenuPanel(roles.map((r) => ({ id: r.id, name: r.name })));
  }

  private async cfgState(bot: RunningBot, guild: Guild): Promise<ConfigState> {
    const prefix = await prefixFor(bot.id, guild.id, '!');
    const cfg = await prisma.guildConfig.findUnique({ where: { botId_guildId: { botId: bot.id, guildId: guild.id } } }).catch(() => null);
    const state: ConfigState = {
      prefix,
      botName: bot.name,
      plan: bot.plan,
      licence: maskLicenceKey(bot.licence),
      licenceSince: new Date(bot.startedAt).toLocaleDateString('fr-FR'),
      automod: Boolean(cfg?.automod),
      welcomeChannelId: cfg?.welcomeChannelId ?? null,
      welcomeText: cfg?.welcomeText ?? null,
      logChannelId: cfg?.logChannelId ?? null,
      autoRoleId: cfg?.autoRoleId ?? null,
      ticketCategoryId: ((await ticketSettings(bot.id, guild.id)).categoryId ?? null) as string | null,
      tickets: await (prisma as any).ticket.count({ where: { botId: bot.id, guildId: guild.id, status: 'open' } }).catch(() => 0),
      giveaways: await (prisma as any).giveaway.count({ where: { botId: bot.id, guildId: guild.id, ended: false } }).catch(() => 0),
      levels: await (prisma as any).level.count({ where: { botId: bot.id, guildId: guild.id } }).catch(() => 0),
      modules: Object.fromEntries(await Promise.all(MODULES.map(async (m) => [m, await moduleOn(bot.id, guild.id, m)] as [string, boolean]))),
      automodRules: await automodRules(bot.id, guild.id),
      antiraid: await antiraidState(bot.id, guild.id),
      logFlags: await journalFlags(bot.id, guild.id),
      xp: await levelsConfig(bot.id, guild.id),
    };
    return state;
  }

  private async cfgPayload(bot: RunningBot, guild: Guild, rubric?: string) {
    return buildConfig(await this.cfgState(bot, guild), rubric);
  }

  private async setupPayload(bot: RunningBot, guild: Guild, step = 'apercu', rubricOverride?: string) {
    const state = await this.cfgState(bot, guild);
    if (rubricOverride) return buildConfig(state, rubricOverride);
    return buildSetupWizard(state, step);
  }

  private contextPilotage(bot: RunningBot) {
    const modulesList = bot.modules ? bot.modules.list() : [];
    const moduleHealthSnapshot = bot.modules ? bot.modules.healthReport() : this.moduleHealthReport();
    const cacheSnapshot = cacheHealthReport();
    const pilotage = buildPilotageAuditReport({
      moduleHealth: moduleHealthSnapshot,
      cacheHealth: cacheSnapshot,
      modules: modulesList,
      configuration: modulesList.map((m) => ({ id: m.id, version: m.version, enabled: !m.cut, cut: m.cut, configured: !m.cut })),
      audit: this.pilotageAudit.summary(),
      version: VERSION,
      revision: process.env.RENDER_GIT_COMMIT ?? null,
      generatedAt: new Date().toISOString(),
    });
    return { modulesList, moduleHealthSnapshot, cacheSnapshot, pilotage };
  }

  private context(bot: RunningBot, guild: Guild | null, member: GuildMember | null, args: string[], prefix: string, channelId: string): Ctx {
    const guildCount = bot.client.guilds.cache.size;
    const uptimeSec = Math.round((Date.now() - bot.startedAt) / 1000);
    const pingMs = Math.round(bot.client.ws.ping);
    const { modulesList, moduleHealthSnapshot, cacheSnapshot, pilotage } = this.contextPilotage(bot);
    const health = buildServerHealthSummary({
      ok: true,
      starting: false,
      status: 'ok',
      guilds: guildCount,
      pingMs,
      uptimeSec,
      version: VERSION,
      modules: modulesList,
      moduleHealth: moduleHealthSnapshot,
      cacheHealth: cacheSnapshot,
      pilotage,
      intents: summarizePrivilegedIntents([{ id: bot.id, name: bot.name, ready: true, prefixEnabled: bot.prefixEnabled, membersEnabled: bot.membersEnabled }]),
    });
    return {
      botId: bot.id,
      channelId,
      guild,
      member: member ?? null,
      args,
      prefix,
      licence: maskLicenceKey(bot.licence),
      plan: bot.plan,
      botName: bot.client.user?.username ?? bot.name,
      guildCount,
      uptimeSec,
      pingMs,
      health,
      ...(guild ? { extensionScope: { botId: bot.id, guildId: guild.id } } : {}),
      partners: this.partnersRuntime ? this.partnersRuntime.status() : undefined,
    };
  }

  private async targetFromArgs(ctx: Ctx, args: string[]) {
    const first = (args[0] ?? '').trim();
    let member: GuildMember | null = null;
    const idMatch = /^<@!?(\d{15,25})>$/.exec(first) ?? /^(\d{15,25})$/.exec(first);
    if (ctx.guild && idMatch) member = await ctx.guild.members.fetch(idMatch[1]!).catch(() => null);
    if (!member && ctx.guild && first) {
      const name = first.replace(/^@/, '').toLowerCase();
      member = ctx.guild.members.cache.find((m) => m.user.username.toLowerCase() === name || m.displayName.toLowerCase() === name) ?? null;
    }
    const number = Number(args[1]);
    return { member, role: args[1], value: args.slice(1).join(' ') || undefined, number: Number.isFinite(number) ? number : undefined };
  }

  private async attempt(token: string, flags: { content: boolean; members: boolean }): Promise<{ client: Client; info: { tag: string; guilds: number } }> {
    const client = this.buildClient(flags);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ready = new Promise<{ tag: string; guilds: number }>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("Discord n'a pas repondu en 20 s")), 20000);
      client.once(Events.ClientReady, (c) => {
        clearTimeout(timer);
        resolve({ tag: c.user.tag, guilds: c.guilds.cache.size });
      });
      client.once(Events.Error, (err) => {
        clearTimeout(timer);
        reject(err);
      });
      client.once(Events.ShardDisconnect, (close) => {
        clearTimeout(timer);
        reject(new Error('gateway ferme ' + close.code));
      });
    });
    // Si la connexion échoue avant la fin de l'attente (token invalide), ce délai rejetterait plus tard sans personne pour l'écouter.
    ready.catch(() => {});
    try {
      await client.login(token);
      const info = await ready;
      return { client, info };
    } catch (err) {
      clearTimeout(timer);
      await client.destroy().catch(() => {});
      throw err;
    }
  }

  private remindTimer?: ReturnType<typeof setInterval>;

  private giveTimer?: ReturnType<typeof setInterval>;

  async endGiveaways() {
    const due = await prisma.giveaway.findMany({ where: { ended: false, endsAt: { lte: new Date() } }, take: 20 }).catch(() => []);
    for (const g of due) {
      try {
        const guildId = String((g as { guildId?: string }).guildId ?? '');
        if (!guildId || !this.shardGuard.shouldHandleGuild(guildId)) continue;
        const bot = this.running.get(g.botId);
        if (!bot) continue;
        const channel = await bot.client.channels.fetch(g.channelId).catch(() => null);
        if (!channel || !g.messageId || !('messages' in channel)) {
          await prisma.giveaway.update({ where: { id: g.id }, data: { ended: true } }).catch(() => {});
          continue;
        }
        const msg = await (channel as { messages: { fetch: (id: string) => Promise<Message> } }).messages.fetch(g.messageId).catch(() => null);
        const reaction = msg?.reactions.cache.get('🎉') ?? null;
        const users = reaction ? [...(await reaction.users.fetch()).values()].filter((u) => !u.bot) : [];
        const gagnants = users.sort(() => Math.random() - 0.5).slice(0, g.winners);
        const texte = gagnants.length ? 'Gagnant(s) : ' + gagnants.map((u) => '<@' + u.id + '>').join(', ') : 'Personne n a participe.';
        if (msg) await msg.edit({ embeds: [toEmbed({ title: 'Tirage termine : ' + g.prize, description: texte, footer: 'Termine' })] }).catch(() => {});
        if (channel && 'send' in channel) await (channel as { send: (s: string) => Promise<unknown> }).send('Tirage termine pour **' + g.prize + '** - ' + texte).catch(() => {});
        await prisma.giveaway.update({ where: { id: g.id }, data: { ended: true } }).catch(() => {});
      } catch { /* ignore */ }
    }
  }

  async remindIncomplete() {
    const publicUrl = process.env.PUBLIC_URL || 'https://nomite-bot-aeus.onrender.com';
    for (const bot of [...this.running.values()]) {
      for (const guild of [...bot.client.guilds.cache.values()]) {
        try {
          const cfg = await prisma.guildConfig.findUnique({ where: { botId_guildId: { botId: bot.id, guildId: guild.id } } });
          if (!cfg) continue;
          const reminder = buildOwnerReminder({
            botName: bot.name, guildName: guild.name, prefix: cfg.prefix, onboarded: cfg.onboarded,
            welcomeChannelId: cfg.welcomeChannelId, logChannelId: cfg.logChannelId,
            licenceMasked: maskLicenceKey(bot.licence), plan: bot.plan, licenceState: bot.licenceState,
            dashboardUrl: publicUrl + '/bot/' + bot.id,
          });
          if (reminder.ready) continue;
          if (cfg.lastReminderAt && Date.now() - cfg.lastReminderAt.getTime() < 48 * 3600 * 1000) continue;
          await prisma.guildConfig.update({ where: { botId_guildId: { botId: bot.id, guildId: guild.id } }, data: { lastReminderAt: new Date() } }).catch(() => {});
          const owner = await guild.members.fetch(guild.ownerId).catch(() => null);
          if (!owner) continue;
          await owner.send({ embeds: [toEmbed(reminder)] }).catch(() => {});
          this.logger.info('Rappel de configuration envoye', { id: bot.id, guild: guild.name });
        } catch { /* ignore */ }
      }
    }
  }

  async start(id: string, name: string, token: string): Promise<{ tag: string; guilds: number }> {
    if (this.running.has(id)) throw new Error('deja demarre');

    const row = await prisma.bot.findUnique({ where: { id } }).catch(() => null);
    if (row && isBotDisabledForInvalidToken(row)) {
      throw new Error('Jeton Discord invalide : bot desactive jusqu au remplacement du jeton');
    }
    if (this.invalidTokenGuard.isMarkedInvalid(id, token)) {
      throw new Error('Jeton Discord invalide : connexion deja refusee, remplace le jeton');
    }
    let licence = row?.licenceKey ?? null;
    if (!licence) {
      const hex = '0123456789ABCDEF';
      let out = 'NT-';
      for (let i = 0; i < 16; i++) {
        out += hex[Math.floor(Math.random() * 16)];
        if (i === 3 || i === 7 || i === 11) out += '-';
      }
      licence = out;
      await prisma.bot.update({ where: { id }, data: { licenceKey: licence } }).catch(() => {});
    }
    const plan = row?.plan ?? 'free';
    const licenceState = evaluateLicence({
      status: row?.licenceStatus,
      validUntil: row?.licenceValidUntil,
      graceUntil: row?.licenceGraceUntil,
      revokedAt: row?.licenceRevokedAt,
      reason: row?.licenceReason,
    });
    // La version affichee partout (panneau, /api/state, /health) suit la release reelle.
    if (row && row.version !== VERSION) await prisma.bot.update({ where: { id }, data: { version: VERSION } }).catch(() => {});

    // Les intents « Message Content » et « Server Members » sont a activer dans le portail Discord.
    // S'ils manquent, on retombe sur une combinaison plus modeste plutot que de ne pas demarrer.
    const tiers = [
      { content: true, members: true },
      { content: true, members: false },
      { content: false, members: true },
      { content: false, members: false },
    ];
    let result: { client: Client; info: { tag: string; guilds: number } } | undefined;
    let flags = tiers[tiers.length - 1]!;
    try {
      for (let i = 0; i < tiers.length; i++) {
        try {
          result = await this.attempt(token, tiers[i]!);
          flags = tiers[i]!;
          break;
        } catch (err) {
          if (i < tiers.length - 1 && /disallowed intents|gateway ferme 4014/i.test(String(err))) continue;
          throw err;
        }
      }
    } catch (err) {
      if (isInvalidDiscordTokenError(err)) this.invalidTokenGuard.markInvalid(id, token);
      throw err;
    }
    if (!result) throw new Error('connexion impossible');
    this.invalidTokenGuard.clear(id);
    const prefixEnabled = flags.content;
    const membersEnabled = flags.members;
    if (!prefixEnabled) this.logger.warn(intentJournalWarning('MessageContent'), { id });
    if (!membersEnabled) this.logger.warn(intentJournalWarning('ServerMembers'), { id });

    await this.ensureManifests();
    const bot: RunningBot = { id, name, client: result.client, startedAt: Date.now(), prefixEnabled, membersEnabled, licence, licenceState, plan };
    this.running.set(id, bot);
    this.attach(bot);
    if (!prefixEnabled || !membersEnabled) {
      await this.warnIntents(bot).catch((err: unknown) => {
        this.logger.warn('Alerte intents aux proprietaires non envoyee', { id: bot.id, error: String(err) });
      });
    }
    await this.loadModules(id);
    await loadPending(id).catch(() => {});
    this.logger.info('Bot connecte', { id, tag: result.info.tag, guilds: result.info.guilds, prefix: prefixEnabled });
    return result.info;
  }

  /** Previent une seule fois les proprietaires pour chaque intent privilegie manquant. */
  private async warnIntents(bot: RunningBot) {
    const moduleId = bot.id + ':intents';
    const row = await (prisma as any).moduleSettings
      .findUnique({ where: { guildId_moduleId: { guildId: 'global', moduleId } } })
      .catch((err: unknown) => {
        this.logger.warn('Lecture des intents deja notifies impossible', { id: bot.id, error: String(err) });
        return null;
      });
    const previous = row?.settings;
    const missing = newlyMissingPrivilegedIntents({ content: bot.prefixEnabled, members: bot.membersEnabled }, previous);
    if (!missing.length) return;
    const model = buildIntentNoticeModel(missing);
    let sent = 0;
    for (const g of bot.client.guilds.cache.values()) {
      const owner = await g.members.fetch(g.ownerId).catch(() => null);
      if (!owner) continue;
      const embed = new EmbedBuilder()
        .setColor(embedCharterColor('administration'))
        .setTitle(embedCharterTitle('administration', model.title))
        .setDescription(model.description)
        .addFields(...model.fields)
        .setFooter({ text: model.footer });
      const ok = await owner.send({ embeds: [embed] }).then(() => true).catch(() => false);
      if (ok) sent += 1;
    }
    if (sent === 0) {
      this.logger.warn('Aucun proprietaire joint pour l alerte intents', { id: bot.id, intents: missing.join(',') });
      return;
    }
    if (sent > 0) {
      const settings = mergeNotifiedIntents(previous, missing);
      await (prisma as any).moduleSettings.upsert({
        where: { guildId_moduleId: { guildId: 'global', moduleId } },
        update: { settings },
        create: { guildId: 'global', moduleId, settings },
      }).catch((err: unknown) => this.logger.warn('Enregistrement des intents notifies impossible', { id: bot.id, error: String(err) }));
      this.logger.info('Proprietaires prevenus : intents manquants', { id: bot.id, intents: missing.join(','), sent });
    }
  }

  async stop(id: string) {
    const b = this.running.get(id);
    if (!b) return false;
    await b.client.destroy();
    this.running.delete(id);
    return true;
  }

  async stopAll() {
    for (const id of [...this.running.keys()]) await this.stop(id);
  }
}

export { COMMANDS };
