import { Client, Events, GatewayIntentBits } from 'discord.js';
import { buildPilotageAuditReport, createLogger, decryptSecret } from '@nomite/core';
import { prisma } from '@nomite/database';
import { env } from './env';
import { discoverModules } from './discover';
import { SettingsStore } from './settings';
import { ModuleManager } from './manager';
import { BotRunner } from './bots';
import { startServer } from './http';
import { moduleHealth } from './diagnostics';
import { computeHealthState } from './health-policy';
import { mergeModuleHealthReports } from './module-health';
import { cacheHealthReport } from './cache-policy';
import { summarizePrivilegedIntents } from './intent-notices';
import { VERSION } from './changelog';
import { syncApplicationEmojis } from './app-emojis';
import { createPrismaAutomationIdempotencyStore, seedAutomationPresets } from '@nomite/automations';
import { createAutomationCenter, bindAutomationEvents } from './automation-center';
import { createStaffMacroRegistry } from './staff-macros-wiring';
import { createReputationRegistry } from './reputation-wiring';
import { buildRuntimeSelfCheck, selfCheckSnapshot } from './module-selfcheck-wiring';
import { createDiscordAutomationGateway } from './automation-discord';
import { createVictorHugoPartnersRuntime } from './partners-vh-runtime';
import { createConnectorRuntime, resolveConnectorRuntimeConfig } from './connector-runtime';
import { bootFailureLog, selectBotsToResume, statusForStartFailure } from './boot-errors';
import { CONTEXT_MENU_JSON } from './context-menus';
import { handleContextMenuInteraction } from './context-menu-runtime';
import { handleAutocompleteInteraction } from './autocomplete';
import { BlacklistService, blacklistApiStatus, createPrismaBlacklistStore, type BlacklistPrismaLike } from './blacklist-antiraid';
import { createSchoolbotBridge } from './schoolbot-bridge';

const logger = createLogger(env.LOG_LEVEL);
const store = new SettingsStore({ name: 'settings.index' });
const runner = new BotRunner(logger);
let legacy: { client: Client; manager: ModuleManager } | null = null;
/** Centre admin des automatisations : moteur, exÃ©cuteur isolÃ©, handlers Discord/audit et reÃ§us persistants. */
const automationCenter = createAutomationCenter({
  botId: 'discord',
  gateway: createDiscordAutomationGateway(() => legacy?.client ?? null),
  idempotency: createPrismaAutomationIdempotencyStore(),
});
/** Registre des macros staff V2-125 (cablage V2-130) : amorce par serveur avec les macros d'exemple. */
const staffMacroRegistry = createStaffMacroRegistry();
/** Registre de reputation opt-in V2-127 (cablage V2-131) : opt-in desactive par defaut. */
const reputationRegistry = createReputationRegistry();
/** Integration Partenariats : opt-in par VH_PARTNER_KEY, inactive sinon. */
const partnersRuntime = createVictorHugoPartnersRuntime({
  apiKey: env.VH_PARTNER_KEY,
  baseUrl: env.VH_PARTNER_API_URL,
  onEvent: (event) => runner.handlePartnerEvent(event),
});
runner.setPartnersRuntime(partnersRuntime);
/** Socle blacklist anti-raideurs : persistance JSON dans module_settings, opt-in bot desactive par defaut. */
const blacklistService = new BlacklistService(createPrismaBlacklistStore(prisma as unknown as BlacklistPrismaLike));
/** Connecteurs externes SDK (V2-53) : flag dÃ©sactivÃ© par dÃ©faut en production. */
const connectorRuntime = createConnectorRuntime(resolveConnectorRuntimeConfig(env));
/** 'starting' jusqu'a la fin de la reprise initiale des bots : /health ne dit jamais ok:true avant. */
let startupPhase: 'starting' | 'ready' = 'starting';

process.on('unhandledRejection', (err) => {
  logger.error('Promesse rejetee non geree', { error: String(err) });
});
process.on('uncaughtException', (err) => {
  logger.error('Exception non geree', { error: String(err) });
});

async function resumeBots() {
  if (!env.BOT_ENCRYPTION_KEY) return;
  const rows = await prisma.bot.findMany({ where: { tokenEncrypted: { not: null } } });
  for (const b of selectBotsToResume(rows)) {
    try {
      await runner.start(b.id, b.name, decryptSecret(b.tokenEncrypted!, env.BOT_ENCRYPTION_KEY));
      await prisma.bot.update({ where: { id: b.id }, data: { status: 'online' } });
      logger.info('Bot repris', { name: b.name });
    } catch (err) {
      const failure = bootFailureLog(err);
      await prisma.bot.update({ where: { id: b.id }, data: { status: statusForStartFailure(err) } }).catch(() => {});
      if (failure.invalidToken) logger.warn(failure.message, { name: b.name });
      else logger.error(failure.message, { name: b.name, error: String(err) });
    }
  }
}

async function main() {
  const seedPresets = String(process.env.AUTOMATIONS_SEED_PRESETS ?? '').trim().toLowerCase();
  if (seedPresets === '1' || seedPresets === 'true' || seedPresets === 'oui') {
    const seedPack = String(process.env.AUTOMATIONS_SEED_PRESET_PACK ?? '').trim();
    const seed = await seedAutomationPresets({ botId: 'discord', ...(seedPack ? { packId: seedPack } : {}) });
    logger.info('Presets automatisations', { created: seed.created, existing: seed.existing, failed: seed.failed, unavailable: seed.unavailable });
    if (seed.created > 0) await automationCenter.runtime.refreshDefinitions();
  }
  /** Pont opt-in n0mit SchoolBot : inactif sans opt-in ni secret HMAC, aucun secret journalise. */
const schoolbotBridge = createSchoolbotBridge({
  v2Available: true,
  onStaffReview: (review) => {
    const message = 'SchoolBot : ' + String(review.count) + ' incident(s), gravite ' + review.highestSeverity + ', instance ' + review.instance;
    void prisma.botEvent.create({ data: { kind: 'info', message } }).catch(() => {});
  },
});

startServer({
    port: env.HEALTH_PORT,
    adminToken: env.ADMIN_TOKEN,
    encryptionKey: env.BOT_ENCRYPTION_KEY,
    deployHookUrl: env.DEPLOY_HOOK_URL,
    bots: runner,
    automations: () => Object.assign(automationCenter.snapshot(25), { staffMacros: staffMacroRegistry.list('global').length, reputationMembers: reputationRegistry.count() }),
    partners: () => partnersRuntime.status(),
    connectors: () => connectorRuntime.snapshot(),
    blacklist: blacklistService,
    blacklistApiKey: env.BLACKLIST_API_KEY,
    ai: () => runner.aiHealthSnapshot(),
    blacklistHmacSecret: env.BLACKLIST_API_HMAC_SECRET,
    schoolbot: schoolbotBridge,
    health: async () => {
      const managed = runner.list();
      const readyManaged = managed.filter((b) => b.ready);
      const legacyReady = Boolean(legacy && legacy.client.isReady());
      const state = computeHealthState({
        starting: startupPhase === 'starting',
        expectedBots: managed.length + (legacy ? 1 : 0),
        readyBots: readyManaged.length + (legacyReady ? 1 : 0),
      });
      const modulesList = legacy ? legacy.manager.list() : await moduleHealth(runner);
      const moduleHealthSnapshot = mergeModuleHealthReports([
        runner.moduleHealthReport(),
        ...(legacy ? [legacy.manager.healthReport()] : []),
      ]);
      const revision = process.env.RENDER_GIT_COMMIT ?? null;
      const pilotage = buildPilotageAuditReport({
        moduleHealth: moduleHealthSnapshot,
        cacheHealth: cacheHealthReport(),
        modules: modulesList,
        configuration: modulesList.map((m) => ({ id: m.id, version: m.version, enabled: !m.cut, cut: m.cut, configured: !m.cut })),
        audit: runner.pilotageAuditSummary(),
        version: VERSION,
        revision,
        generatedAt: new Date().toISOString(),
      });
      const selfCheck = selfCheckSnapshot(buildRuntimeSelfCheck(modulesList, moduleHealthSnapshot));
      return Object.assign({
        ...state,
        guilds: readyManaged.reduce((n, b) => n + b.guilds, 0) + (legacy ? legacy.client.guilds.cache.size : 0),
        pingMs: legacy
          ? Math.round(legacy.client.ws.ping)
          : managed.reduce((best, b) => Math.max(best, b.ready ? b.pingMs : 0), 0),
        modules: modulesList,
        moduleHealth: moduleHealthSnapshot,
        cacheHealth: cacheHealthReport(),
        pilotage,
        // Intents privilegies reellement accordes : alerte claire dans le panneau via le resume /health.
        intents: summarizePrivilegedIntents(managed),
        prefixe: managed.every((b) => b.prefixEnabled !== false),
        version: VERSION,
        revision,
        slash: runner.slashDiagnostic(),
        startedAt: new Date(Date.now() - Math.round(process.uptime() * 1000)).toISOString(),
        uptimeSec: Math.round(process.uptime()),
        automations: automationCenter.snapshot(5),
        ai: runner.aiHealthSnapshot(),
        blacklist: {
          ...(await blacklistService.healthSnapshot()),
          api: blacklistApiStatus({ apiKey: env.BLACKLIST_API_KEY, hmacSecret: env.BLACKLIST_API_HMAC_SECRET }),
        },
        partners: (() => {
          const p = partnersRuntime.status();
          return {
            configured: p.configured,
            running: p.running,
            connected: p.connected,
            keyMasked: p.keyMasked,
            lastId: p.lastId,
            lastSuccessAt: p.lastSuccessAt,
            lastError: p.lastError,
            lastResponseShape: p.lastResponseShape,
            lastResponseAt: p.lastResponseAt,
            eventsProcessed: p.eventsProcessed,
          };
        })(),
      }, { selfCheck });
    },
  });
  logger.info('Service HTTP pret', { port: env.HEALTH_PORT });
  void partnersRuntime.start();

  setTimeout(() => {
    resumeBots()
      .catch((err) => logger.error('Reprise des bots', { error: String(err) }))
      .finally(() => { startupPhase = 'ready'; });
  }, 1500);

  if (!env.DISCORD_TOKEN) {
    logger.warn('Aucun token Discord global : mode manager seul');
    return;
  }

  const bot = new Client({ intents: [GatewayIntentBits.Guilds] });
  const manager = new ModuleManager(bot, store, logger);
  legacy = { client: bot, manager };

  manager.register(await discoverModules(env.MODULES_DIR, logger));
  manager.bindEvents();
  bindAutomationEvents(bot, automationCenter.runtime, automationCenter.rules);

  bot.on(Events.InteractionCreate, (i) => manager.handleInteraction(i));
  bot.on(Events.InteractionCreate, async (i) => {
    await handleContextMenuInteraction(i, { botId: 'discord', guildOwnerId: i.guild?.ownerId ?? null, botOwnerId: null }).catch(() => {});
  });
  bot.on(Events.InteractionCreate, async (i) => {
    await handleAutocompleteInteraction(i, { botId: 'discord', knownModules: manager.list().map((m) => m.id) }).catch(() => {});
  });
  bot.on(Events.GuildCreate, async (guild) => {
    await prisma.guildSettings.upsert({ where: { guildId: guild.id }, update: {}, create: { guildId: guild.id } });
    logger.info('Serveur rejoint', { guild: guild.id });
  });
  bot.once(Events.ClientReady, async (c) => {
    const guildId = env.DEV_GUILD_ID;
    const commandPayloads = [...manager.commandsJson(), ...CONTEXT_MENU_JSON];
    if (guildId) await c.application.commands.set(commandPayloads as never, guildId);
    else await c.application.commands.set(commandPayloads as never);
    void syncApplicationEmojis({ application: c.application, logger, scope: 'discord' }).catch(() => {});
    logger.info('Bot pret', { tag: c.user.tag, guilds: c.guilds.cache.size });
  });

  await bot.login(env.DISCORD_TOKEN);
}

const shutdown = async () => {
  logger.info('Arret en cours');
  partnersRuntime.stop();
  await runner.stopAll().catch(() => {});
  if (legacy) await legacy.client.destroy().catch(() => {});
  await prisma.$disconnect();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

main().catch((err) => {
  logger.error('Echec du demarrage', { error: String(err) });
  process.exit(1);
});
