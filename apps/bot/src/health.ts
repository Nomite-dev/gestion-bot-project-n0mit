import { createServer } from 'node:http';

export interface HealthState {
  ok: boolean;
  guilds: number;
  pingMs: number;
  modules: Array<{ id: string; version: string; cut: boolean }>;
}

/** Route /health : elle répond même quand aucun bot n'est connecté (mode manager). */
export function startHealthServer(port: number, getState: () => HealthState) {
  const started = Date.now();
  return createServer((req, res) => {
    if (req.url !== '/health') {
      res.writeHead(404).end();
      return;
    }
    const s = getState();
    res.writeHead(s.ok ? 200 : 503, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: s.ok,
        uptimeSec: Math.round((Date.now() - started) / 1000),
        guilds: s.guilds,
        pingMs: s.pingMs,
        modules: s.modules,
      }),
    );
  }).listen(port);
}
