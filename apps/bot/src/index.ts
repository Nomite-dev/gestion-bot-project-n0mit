import { Client, Events, GatewayIntentBits } from 'discord.js';
import { createLogger } from '@nomite/core';
import { prisma } from '@nomite/database';
import { env } from './env';
import { discoverModules } from './discover';
import { SettingsStore } from './settings';
import { ModuleManager } from './manager';
import { BotRunner } from './bots';
import { startServer } from './http';

const logger = createLogger(env.LOG_LEVEL);
const store = new SettingsStore();
const runner = new BotRunner(logger);
let legacy: { client: Client; manager: ModuleManager } | null = null;

async function main() {
  startServer({
    port: env.HEALTH_PORT,
    adminToken: env.ADMIN_TOKEN,
    encryptionKey: env.BOT_ENCRYPTION_KEY,
    bots: runner,
    health: () => {
      const managed = runner.list();
      return {
        ok: true,
        guilds: managed.filter((b) => b.ready).reduce((n, b) => n + b.guilds, 0) + (legacy ? legacy.client.guilds.cache.size : 0),
        pingMs: legacy ? Math.round(legacy.client.ws.ping) : 0,
        modules: legacy ? legacy.manager.list() : [],
      };
    },
  });
  logger.info('Service HTTP prêt', { port: env.HEALTH_PORT });

  // Le bot historique déclaré par variable d'environnement reste pris en charge.
  if (!env.DISCORD_TOKEN) {
    logger.warn('Aucun token Discord global : mode manager seul');
    return;
  }

  const bot = new Client({ intents: [GatewayIntentBits.Guilds] });
  const manager = new ModuleManager(bot, store, logger);
  legacy = { client: bot, manager };

  manager.register(await discoverModules(env.MODULES_DIR, logger));
  manager.bindEvents();

  bot.on(Events.InteractionCreate, (i) => manager.handleInteraction(i));
  bot.on(Events.GuildCreate, async (guild) => {
    await prisma.guildSettings.upsert({ where: { guildId: guild.id }, update: {}, create: { guildId: guild.id } });
    logger.info('Serveur rejoint', { guild: guild.id });
  });
  bot.once(Events.ClientReady, async (c) => {
    await c.application.commands.set(manager.commandsJson() as never, env.DEV_GUILD_ID);
    logger.info('Bot prêt', { tag: c.user.tag, guilds: c.guilds.cache.size });
  });

  await bot.login(env.DISCORD_TOKEN);
}

const shutdown = async () => {
  logger.info('Arrêt en cours');
  await runner.stopAll().catch(() => {});
  if (legacy) await legacy.client.destroy().catch(() => {});
  await prisma.$disconnect();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

main().catch((err) => {
  logger.error('Échec du démarrage', { error: String(err) });
  process.exit(1);
});
