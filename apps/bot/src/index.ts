import { Client, Events, GatewayIntentBits } from 'discord.js';
import { createLogger } from '@nomite/core';
import { prisma } from '@nomite/database';
import { env } from './env';
import { discoverModules } from './discover';
import { SettingsStore } from './settings';
import { ModuleManager } from './manager';
import { startHealthServer } from './health';

const logger = createLogger(env.LOG_LEVEL);
const store = new SettingsStore();
let client: Client | null = null;

async function main() {
  // Sans token : mode manager seul. Le service reste en ligne et sain,
  // les bots seront lancés depuis le dashboard avec leurs propres tokens.
  if (!env.DISCORD_TOKEN) {
    logger.warn('Aucun token Discord : démarrage en mode manager seul');
    startHealthServer(env.HEALTH_PORT, () => ({ ok: true, guilds: 0, pingMs: 0, modules: [] }));
    return;
  }

  const bot = new Client({ intents: [GatewayIntentBits.Guilds] });
  client = bot;
  const manager = new ModuleManager(bot, store, logger);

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

  startHealthServer(env.HEALTH_PORT, () => ({
    ok: bot.isReady(),
    guilds: bot.guilds.cache.size,
    pingMs: Math.round(bot.ws.ping),
    modules: manager.list(),
  }));

  await bot.login(env.DISCORD_TOKEN);
}

const shutdown = async () => {
  logger.info('Arrêt en cours');
  if (client) await client.destroy();
  await prisma.$disconnect();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

main().catch((err) => {
  logger.error('Échec du démarrage', { error: String(err) });
  process.exit(1);
});
