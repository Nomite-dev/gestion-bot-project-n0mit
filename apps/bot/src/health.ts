import { createServer } from 'node:http';
import type { Client } from 'discord.js';
import type { ModuleManager } from './manager';

export function startHealthServer(port: number, client: Client, manager: ModuleManager) {
  const started = Date.now();
  return createServer((req, res) => {
    if (req.url !== '/health') {
      res.writeHead(404).end();
      return;
    }
    const ready = client.isReady();
    res.writeHead(ready ? 200 : 503, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: ready,
        uptimeSec: Math.round((Date.now() - started) / 1000),
        guilds: client.guilds.cache.size,
        pingMs: Math.round(client.ws.ping),
        modules: manager.list(),
      }),
    );
  }).listen(port);
}
