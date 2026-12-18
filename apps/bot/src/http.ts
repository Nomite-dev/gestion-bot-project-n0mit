import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { prisma } from '@nomite/database';
import { encryptSecret, maskToken } from '@nomite/core';
import type { BotRunner } from './bots';

export interface ServerOptions {
  port: number;
  adminToken?: string;
  encryptionKey?: string;
  bots: BotRunner;
  health: () => { ok: boolean; guilds: number; pingMs: number; modules: Array<{ id: string; version: string; cut: boolean }> };
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
  } catch {
    throw new Error('JSON invalide');
  }
}

function send(res: ServerResponse, code: number, body: unknown, type = 'application/json') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

const page = (rows: Array<{ name: string; status: string; token: string }>) => `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Nomite - bots</title>
<style>
 body{font-family:system-ui,sans-serif;margin:0;padding:24px;background:#0f1115;color:#e8eaf0}
 h1{font-size:20px;margin:0 0 16px} form{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:24px}
 input,button{font:inherit;padding:10px;border-radius:8px;border:1px solid #2a2f3a;background:#171a21;color:#e8eaf0}
 button{background:#3b6ef6;border-color:#3b6ef6;cursor:pointer} table{width:100%;border-collapse:collapse}
 td,th{text-align:left;padding:8px;border-bottom:1px solid #22262f;font-size:14px}
 .on{color:#4ade80} .off{color:#f87171} code{color:#9aa4b2}
</style></head><body>
<h1>Nomite - bots</h1>
<form onsubmit="return add(this)">
 <input name="name" placeholder="Nom du bot" required>
 <input name="token" placeholder="Token Discord" required autocomplete="off">
 <button>Ajouter</button>
</form>
<table><thead><tr><th>Nom</th><th>Token</th><th>Etat</th></tr></thead><tbody>
${rows.map((r) => `<tr><td>${r.name}</td><td><code>${r.token}</code></td><td class="${r.status === 'online' ? 'on' : 'off'}">${r.status}</td></tr>`).join('')}
</tbody></table>
<script>
async function add(f){
  const key = prompt('Cle administrateur') || '';
  const res = await fetch('/api/bots',{method:'POST',headers:{'Content-Type':'application/json','x-admin-token':key},
    body:JSON.stringify({name:f.name.value,token:f.token.value})});
  const j = await res.json(); alert(j.error || ('Bot ' + j.name + ' : ' + j.status)); location.reload(); return false;
}
</script></body></html>`;

export function startServer(opts: ServerOptions) {
  const { bots } = opts;

  const allowed = (req: IncomingMessage) => {
    if (!opts.adminToken) return true;
    const url = new URL(req.url ?? '/', 'http://x');
    return req.headers['x-admin-token'] === opts.adminToken || url.searchParams.get('key') === opts.adminToken;
  };

  return createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const path = url.pathname;

    if (path === '/health') {
      const s = opts.health();
      return send(res, s.ok ? 200 : 503, s);
    }

    if (!allowed(req)) return send(res, 401, { error: 'cle administrateur requise' });

    try {
      if (path === '/' && req.method === 'GET') {
        const rows = await prisma.bot.findMany({ orderBy: { createdAt: 'asc' } });
        const html = page(rows.map((b) => ({
          name: b.name,
          status: bots.isRunning(b.id) ? 'online' : b.status,
          token: b.tokenEncrypted ? '****' : '-',
        })));
        return send(res, 200, html, 'text/html; charset=utf-8');
      }

      if (path === '/api/bots' && req.method === 'GET') {
        const rows = await prisma.bot.findMany({ orderBy: { createdAt: 'asc' } });
        return send(res, 200, rows.map((b) => ({ id: b.id, name: b.name, mode: b.mode, status: bots.isRunning(b.id) ? 'online' : b.status })));
      }

      if (path === '/api/bots' && req.method === 'POST') {
        if (!opts.encryptionKey) return send(res, 400, { error: 'BOT_ENCRYPTION_KEY manquante cote serveur' });
        const body = await readJson(req);
        const name = String(body.name ?? '').trim();
        const token = String(body.token ?? '').trim();
        if (!name || !token) return send(res, 400, { error: 'nom et token obligatoires' });

        const bot = await prisma.bot.create({
          data: { name, mode: 'CUSTOM_TOKEN', tokenEncrypted: encryptSecret(token, opts.encryptionKey), status: 'starting' },
        });
        try {
          await bots.start(bot.id, bot.name, token);
          await prisma.bot.update({ where: { id: bot.id }, data: { status: 'online' } });
          return send(res, 201, { id: bot.id, name: bot.name, status: 'online', token: maskToken(token) });
        } catch (err) {
          await prisma.bot.update({ where: { id: bot.id }, data: { status: 'error' } }).catch(() => {});
          return send(res, 400, { id: bot.id, error: 'connexion Discord refusee : ' + String(err) });
        }
      }

      const stop = path.match(/^\/api\/bots\/([^/]+)\/stop$/);
      if (stop && req.method === 'POST') {
        const id = stop[1]!;
        const stopped = await bots.stop(id);
        await prisma.bot.update({ where: { id }, data: { status: 'offline' } }).catch(() => {});
        return send(res, stopped ? 200 : 404, { stopped });
      }

      return send(res, 404, { error: 'route inconnue' });
    } catch (err) {
      return send(res, 500, { error: String(err) });
    }
  }).listen(opts.port);
}
