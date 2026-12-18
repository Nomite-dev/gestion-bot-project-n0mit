import { Client, Events, GatewayIntentBits } from 'discord.js';
import { createLogger } from '@nomite/core';
import { prisma } from '@nomite/database';
import { env } from './env';
import { discoverModules } from './discover';
import { SettingsStore } from './settings';
import { ModuleManager } from './manager';
import { startHealthServer } from './health';

const logger = createLogger(env.LOG_LEVEL);
const client = new Client({ intents: [GatewayIntentBits.Guilds] });
const store = new SettingsStore();
const manager = new ModuleManager(client, store, logger);

async function main() {
  manager.register(await discoverModules(env.MODULES_DIR, logger));
  manager.bindEvents();

  client.on(Events.InteractionCreate, (i) => manager.handleInteraction(i));

  client.on(Events.GuildCreate, async (guild) => {
    await prisma.guildSettings.upsert({ where: { guildId: guild.id }, update: {}, create: { guildId: guild.id } });
    logger.info('Serveur rejoint', { guild: guild.id });
  });

  client.once(Events.ClientReady, async (c) => {
    // Avec DEV_GUILD_ID : commandes instantanées sur un serveur de test. Sinon : globales.
    await c.application.commands.set(manager.commandsJson() as never, env.DEV_GUILD_ID);
    logger.info('Bot prêt', { tag: c.user.tag, guilds: c.guilds.cache.size });
  });

  startHealthServer(env.HEALTH_PORT, client, manager);
  await client.login(env.DISCORD_TOKEN);
}

const shutdown = async () => {
  logger.info('Arrêt en cours');
  await client.destroy();
  await prisma.$disconnect();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

main().catch((err) => {
  logger.error('Échec du démarrage', { error: String(err) });
  process.exit(1);
});
