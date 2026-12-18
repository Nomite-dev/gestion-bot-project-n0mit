import { Client, Events, GatewayIntentBits } from 'discord.js';
import type { Logger } from '@nomite/core';

interface RunningBot {
  id: string;
  name: string;
  client: Client;
  startedAt: number;
}

/** Un client Discord par bot enregistre, demarre et arrete a la demande. */
export class BotRunner {
  private running = new Map<string, RunningBot>();

  constructor(private logger: Logger) {}

  list() {
    return [...this.running.values()].map((b) => ({
      id: b.id,
      name: b.name,
      tag: b.client.user?.tag ?? null,
      guilds: b.client.guilds.cache.size,
      guildList: [...b.client.guilds.cache.values()].map((g) => g.name),
      ready: b.client.isReady(),
      startedAt: b.startedAt,
    }));
  }

  isRunning(id: string) {
    return this.running.has(id);
  }

  async start(id: string, name: string, token: string): Promise<{ tag: string; guilds: number }> {
    if (this.running.has(id)) throw new Error('deja demarre');

    const client = new Client({ intents: [GatewayIntentBits.Guilds] });
    const ready = new Promise<{ tag: string; guilds: number }>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Discord n'a pas repondu en 20 s")), 20000);
      client.once(Events.ClientReady, (c) => {
        clearTimeout(timer);
        resolve({ tag: c.user.tag, guilds: c.guilds.cache.size });
      });
      client.once(Events.Error, (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    try {
      await client.login(token);
      const info = await ready;
      this.running.set(id, { id, name, client, startedAt: Date.now() });
      this.logger.info('Bot connecte', { id, tag: info.tag, guilds: info.guilds });
      return info;
    } catch (err) {
      await client.destroy().catch(() => {});
      throw err;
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
