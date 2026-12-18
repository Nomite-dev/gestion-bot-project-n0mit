import { createHmac, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { prisma } from '@nomite/database';
import { decryptSecret, encryptSecret } from '@nomite/core';
import type { BotRunner } from './bots';

export interface ServerOptions {
  port: number;
  adminToken?: string;
  encryptionKey?: string;
  deployHookUrl?: string;
  bots: BotRunner;
  health: () => { ok: boolean; guilds: number; pingMs: number; modules: Array<{ id: string; version: string; cut: boolean }> };
}

interface Ev { at: number; level: 'info' | 'ok' | 'error'; text: string }
const events: Ev[] = [];
function log(level: Ev['level'], text: string) {
  events.unshift({ at: Date.now(), level, text });
  if (events.length > 200) events.pop();
  void prisma.botEvent.create({ data: { kind: level, message: text } }).catch(() => {});
}

const APP_CSS = Buffer.from('Kntib3gtc2l6aW5nOmJvcmRlci1ib3h9Ym9keXttYXJnaW46MDtmb250LWZhbWlseTpzeXN0ZW0tdWksLWFwcGxlLXN5c3RlbSxTZWdvZSBVSSxzYW5zLXNlcmlmO2JhY2tncm91bmQ6IzBiMGQxMjtjb2xvcjojZTdlYWYzfWF7Y29sb3I6IzdhYTJmZn1oZWFkZXJ7ZGlzcGxheTpmbGV4O2FsaWduLWl0ZW1zOmNlbnRlcjtnYXA6MTJweDtwYWRkaW5nOjE2cHggMjBweDtib3JkZXItYm90dG9tOjFweCBzb2xpZCAjMWIyMDI5O3Bvc2l0aW9uOnN0aWNreTt0b3A6MDtiYWNrZ3JvdW5kOiMwYjBkMTI7ei1pbmRleDo1fWhlYWRlciBoMXtmb250LXNpemU6MTdweDttYXJnaW46MDtmb250LXdlaWdodDo2NTB9aGVhZGVyIC5zcHtmbGV4OjF9LnBpbGx7Zm9udC1zaXplOjEycHg7cGFkZGluZzo0cHggOXB4O2JvcmRlci1yYWRpdXM6OTk5cHg7Ym9yZGVyOjFweCBzb2xpZCAjMjYzMDNjO2JhY2tncm91bmQ6IzEyMTYxZDtjb2xvcjojOWZiMGMzfS5waWxsLm9ue2JvcmRlci1jb2xvcjojMWY1YzNhO2JhY2tncm91bmQ6IzBmMjQxOTtjb2xvcjojNWZlMDhhfW1haW57cGFkZGluZzoxOHB4IDIwcHggNjBweDttYXgtd2lkdGg6MTEwMHB4O21hcmdpbjowIGF1dG99aDJ7Zm9udC1zaXplOjEzcHg7dGV4dC10cmFuc2Zvcm06dXBwZXJjYXNlO2xldHRlci1zcGFjaW5nOi44cHg7Y29sb3I6IzdjODc5ODttYXJnaW46MjZweCAwIDEwcHh9LmdyaWR7ZGlzcGxheTpncmlkO2dyaWQtdGVtcGxhdGUtY29sdW1uczpyZXBlYXQoYXV0by1maWxsLG1pbm1heCgyODBweCwxZnIpKTtnYXA6MTJweH0uY2FyZHtib3JkZXI6MXB4IHNvbGlkICMxYjIwMjk7YmFja2dyb3VuZDojMTAxNDE5O2JvcmRlci1yYWRpdXM6MTJweDtwYWRkaW5nOjE0cHh9LmNhcmQgaDN7bWFyZ2luOjAgMCA0cHg7Zm9udC1zaXplOjE1cHh9LnN1Yntmb250LXNpemU6MTJweDtjb2xvcjojN2M4Nzk4O3dvcmQtYnJlYWs6YnJlYWstYWxsfS5iYWRnZXtkaXNwbGF5OmlubGluZS1ibG9jaztmb250LXNpemU6MTFweDtwYWRkaW5nOjJweCA3cHg7Ym9yZGVyLXJhZGl1czo2cHg7bWFyZ2luOjhweCA2cHggOHB4IDA7YmFja2dyb3VuZDojMTYxYjIyO2JvcmRlcjoxcHggc29saWQgIzIzMmEzNDtjb2xvcjojOWZiMGMzfS5iYWRnZS5vbntjb2xvcjojNWZlMDhhO2JvcmRlci1jb2xvcjojMWY1YzNhfS5iYWRnZS5vZmZ7Y29sb3I6I2ZmOGI3YTtib3JkZXItY29sb3I6IzVjMjYyMH0ucm93e2Rpc3BsYXk6ZmxleDtnYXA6OHB4O2ZsZXgtd3JhcDp3cmFwO21hcmdpbi10b3A6MTBweH1idXR0b24saW5wdXR7Zm9udDppbmhlcml0O3BhZGRpbmc6OXB4IDExcHg7Ym9yZGVyLXJhZGl1czo4cHg7Ym9yZGVyOjFweCBzb2xpZCAjMjYzMDNjO2JhY2tncm91bmQ6IzE1MWEyMTtjb2xvcjojZTdlYWYzfWJ1dHRvbntjdXJzb3I6cG9pbnRlcn1idXR0b24ucHJpbWFyeXtiYWNrZ3JvdW5kOiMyZjYyZjA7Ym9yZGVyLWNvbG9yOiMyZjYyZjB9YnV0dG9uLmRhbmdlcntjb2xvcjojZmY4YjdhO2JvcmRlci1jb2xvcjojNGEyMjFjfWlucHV0e2ZsZXg6MTttaW4td2lkdGg6MTIwcHh9Zm9ybS5hZGR7ZGlzcGxheTpmbGV4O2dhcDo4cHg7ZmxleC13cmFwOndyYXB9cHJle2ZvbnQtZmFtaWx5OnVpLW1vbm9zcGFjZSxNZW5sbyxtb25vc3BhY2U7Zm9udC1zaXplOjEycHg7bGluZS1oZWlnaHQ6MS41O2JhY2tncm91bmQ6IzBkMTExNztib3JkZXI6MXB4IHNvbGlkICMxYjIwMjk7Ym9yZGVyLXJhZGl1czoxMHB4O3BhZGRpbmc6MTJweDttYXgtaGVpZ2h0OjMyMHB4O292ZXJmbG93OmF1dG87d2hpdGUtc3BhY2U6cHJlLXdyYXB9LmxvZ2lue21pbi1oZWlnaHQ6MTAwdmg7ZGlzcGxheTpmbGV4O2FsaWduLWl0ZW1zOmNlbnRlcjtqdXN0aWZ5LWNvbnRlbnQ6Y2VudGVyO3BhZGRpbmc6MjBweH0ubG9naW4gLmNhcmR7d2lkdGg6MzYwcHh9LmxvZ2luIGgxe2ZvbnQtc2l6ZToxOHB4O21hcmdpbjowIDAgMTRweH0uZXJye2NvbG9yOiNmZjhiN2E7Zm9udC1zaXplOjEzcHg7bWFyZ2luLXRvcDo4cHh9', 'base64').toString('utf8');
const APP_JS = Buffer.from('dmFyIHRpbWVyPW51bGw7CmZ1bmN0aW9uIGVzYyh0KXtyZXR1cm4gU3RyaW5nKHQpLnJlcGxhY2UoLyYvZywnJmFtcDsnKS5yZXBsYWNlKC88L2csJyZsdDsnKS5yZXBsYWNlKC8+L2csJyZndDsnKX0KZnVuY3Rpb24gZm10VXAocyl7aWYoIXN8fHM8MClyZXR1cm4gJy0nO3ZhciBkPU1hdGguZmxvb3Iocy84NjQwMCk7cy09ZCo4NjQwMDt2YXIgaD1NYXRoLmZsb29yKHMvMzYwMCk7cy09aCozNjAwO3ZhciBtPU1hdGguZmxvb3Iocy82MCk7aWYoZD4wKXJldHVybiBkKycgaiAnK2grJyBoJztpZihoPjApcmV0dXJuIGgrJyBoICcrU3RyaW5nKG0pLnBhZFN0YXJ0KDIsJzAnKTtyZXR1cm4gbSsnIG1pbid9CmZ1bmN0aW9uIHBvc3QocCxiKXtyZXR1cm4gZmV0Y2gocCx7bWV0aG9kOidQT1NUJyxoZWFkZXJzOnsnQ29udGVudC1UeXBlJzonYXBwbGljYXRpb24vanNvbid9LGJvZHk6SlNPTi5zdHJpbmdpZnkoYnx8e30pfSkudGhlbihmdW5jdGlvbihyKXtyZXR1cm4gci5qc29uKCkudGhlbihmdW5jdGlvbihqKXtpZihyLm9rKXJldHVybiBqO3Rocm93IG5ldyBFcnJvcihqLmVycm9yfHwoJ2VycmV1ciAnK3Iuc3RhdHVzKSl9KX0pfQpmdW5jdGlvbiBhY3QoaWQsYSl7cG9zdCgnL2FwaS9ib3RzLycraWQrJy8nK2EpLnRoZW4oZnVuY3Rpb24oKXtsb2FkKCl9KS5jYXRjaChmdW5jdGlvbihlKXthbGVydChlLm1lc3NhZ2UpfSl9CmZ1bmN0aW9uIGFkZEJvdChmKXtwb3N0KCcvYXBpL2JvdHMnLHtuYW1lOmYubmFtZS52YWx1ZSx0b2tlbjpmLnRva2VuLnZhbHVlfSkudGhlbihmdW5jdGlvbigpe2YucmVzZXQoKTtsb2FkKCl9KS5jYXRjaChmdW5jdGlvbihlKXthbGVydChlLm1lc3NhZ2UpfSk7cmV0dXJuIGZhbHNlfQpmdW5jdGlvbiBkZWwoaWQsbil7aWYoIWNvbmZpcm0oJ1N1cHByaW1lciAnK24rJyA/IExlIHRva2VuIHNlcmEgZWZmYWNlLicpKXJldHVybjthY3QoaWQsJ2RlbGV0ZScpfQpmdW5jdGlvbiBkZXBsb3koKXtwb3N0KCcvYXBpL3VwZGF0ZScpLnRoZW4oZnVuY3Rpb24oail7YWxlcnQoai5tZXNzYWdlfHwnRGVwbG9pZW1lbnQgbGFuY2UnKX0pLmNhdGNoKGZ1bmN0aW9uKGUpe2FsZXJ0KGUubWVzc2FnZSl9KX0KZnVuY3Rpb24gbG9nb3V0KCl7cG9zdCgnL2FwaS9sb2dvdXQnKS50aGVuKGZ1bmN0aW9uKCl7bG9jYXRpb24uaHJlZj0nL2xvZ2luJ30pfQpmdW5jdGlvbiBjYXJkKGIpewp2YXIgY2xzPWIub25saW5lPydiYWRnZSBvbic6J2JhZGdlIG9mZic7CnZhciBzcnY9Yi5ndWlsZExpc3QmJmIuZ3VpbGRMaXN0Lmxlbmd0aD9iLmd1aWxkTGlzdC5qb2luKCcsICcpOidhdWN1biBzZXJ2ZXVyJzsKdmFyIGg9JzxkaXYgY2xhc3M9ImNhcmQiPjxoMz4nK2VzYyhiLm5hbWUpKyc8L2gzPic7CmgrPSc8ZGl2IGNsYXNzPSJzdWIiPicrZXNjKGIudGFnfHwnamFtYWlzIGNvbm5lY3RlJykrJzwvZGl2Pic7CmgrPSc8c3BhbiBjbGFzcz0iJytjbHMrJyI+JysoYi5vbmxpbmU/J2VuIGxpZ25lJzonaG9ycyBsaWduZScpKyc8L3NwYW4+JzsKaCs9JzxzcGFuIGNsYXNzPSJiYWRnZSI+JytiLmd1aWxkcysnIHNlcnZldXInKyhiLmd1aWxkcz4xPydzJzonJykrJzwvc3Bhbj4nOwpoKz0nPHNwYW4gY2xhc3M9ImJhZGdlIj4nK2ZtdFVwKGIudXB0aW1lU2VjKSsnPC9zcGFuPic7CmgrPSc8ZGl2IGNsYXNzPSJzdWIiPicrZXNjKHNydikrJzwvZGl2Pic7CmgrPSc8ZGl2IGNsYXNzPSJyb3ciPic7CmlmKGIub25saW5lKXtoKz0nPGJ1dHRvbiBvbmNsaWNrPSJhY3QoXCcnK2IuaWQrJ1wnLFwnc3RvcFwnKSI+QXJyZXRlcjwvYnV0dG9uPjxidXR0b24gb25jbGljaz0iYWN0KFwnJytiLmlkKydcJyxcJ3Jlc3RhcnRcJykiPlJlZGVtYXJyZXI8L2J1dHRvbj4nfQplbHNle2grPSc8YnV0dG9uIGNsYXNzPSJwcmltYXJ5IiBvbmNsaWNrPSJhY3QoXCcnK2IuaWQrJ1wnLFwnc3RhcnRcJykiPkRlbWFycmVyPC9idXR0b24+J30KaWYoYi5pbnZpdGUpe2grPSc8YSBjbGFzcz0iYnRuIiBocmVmPSInK2IuaW52aXRlKyciIHRhcmdldD0iX2JsYW5rIiByZWw9Im5vb3BlbmVyIj5JbnZpdGVyPC9hPid9aCs9JzxidXR0b24gb25jbGljaz0icmVuYW1lKFwnJytiLmlkKydcJykiPlJlbm9tbWVyPC9idXR0b24+PGJ1dHRvbiBvbmNsaWNrPSJyb3RhdGUoXCcnK2IuaWQrJ1wnKSI+Tm91dmVhdSB0b2tlbjwvYnV0dG9uPjxidXR0b24gY2xhc3M9ImRhbmdlciIgb25jbGljaz0iZGVsKFwnJytiLmlkKydcJyxcJycrZXNjKGIubmFtZSkucmVwbGFjZSgvJy9nLCcnKSsnXCcpIj5TdXBwcmltZXI8L2J1dHRvbj4nOwpoKz0nPC9kaXY+PC9kaXY+JzsKcmV0dXJuIGh9CmZ1bmN0aW9uIGxvYWQoKXtmZXRjaCgnL2FwaS9zdGF0ZScpLnRoZW4oZnVuY3Rpb24ocil7aWYoci5zdGF0dXM9PT00MDEpe2xvY2F0aW9uLmhyZWY9Jy9sb2dpbic7cmV0dXJuIG51bGx9cmV0dXJuIHIuanNvbigpfSkudGhlbihmdW5jdGlvbihzKXtpZighcylyZXR1cm47CmRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdwaWxsJykuY2xhc3NOYW1lPSdwaWxsJysocy5vbmxpbmU+MD8nIG9uJzonJyk7CmRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdwaWxsJykudGV4dENvbnRlbnQ9cy5vbmxpbmUrJyAvICcrcy50b3RhbCsnIGVuIGxpZ25lJzsKdmFyIGc9ZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2JvdHMnKTsKZy5pbm5lckhUTUw9cy5ib3RzLmxlbmd0aD9zLmJvdHMubWFwKGNhcmQpLmpvaW4oJycpOic8ZGl2IGNsYXNzPSJjYXJkIj48ZGl2IGNsYXNzPSJzdWIiPkF1Y3VuIGJvdCBwb3VyIGxlIG1vbWVudC4gQWpvdXRlIGxlIHByZW1pZXIgY2ktZGVzc291cy48L2Rpdj48L2Rpdj4nOwpkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnbG9nJykudGV4dENvbnRlbnQ9cy5ldmVudHMubWFwKGZ1bmN0aW9uKGUpe3JldHVybiBuZXcgRGF0ZShlLmF0KS50b0xvY2FsZVRpbWVTdHJpbmcoKSsnICAnK2UudGV4dH0pLmpvaW4oJ1xuJyl8fCdyaWVuIHBvdXIgbGUgbW9tZW50JzsKfSl9CmRvY3VtZW50LmFkZEV2ZW50TGlzdGVuZXIoJ0RPTUNvbnRlbnRMb2FkZWQnLGZ1bmN0aW9uKCl7bG9hZCgpO3RpbWVyPXNldEludGVydmFsKGxvYWQsNTAwMCl9KQpmdW5jdGlvbiByZW5hbWUoaWQpe3ZhciBuPXByb21wdCgnTm91dmVhdSBub20gZHUgYm90Jyk7aWYoIW4pcmV0dXJuO3Bvc3QoJy9hcGkvYm90cy8nK2lkKycvcmVuYW1lJyx7bmFtZTpufSkudGhlbihmdW5jdGlvbigpe2xvYWQoKX0pLmNhdGNoKGZ1bmN0aW9uKGUpe2FsZXJ0KGUubWVzc2FnZSl9KX0KZnVuY3Rpb24gcm90YXRlKGlkKXt2YXIgdD1wcm9tcHQoJ05vdXZlYXUgdG9rZW4gRGlzY29yZCAoaWwgcmVtcGxhY2UgbCBhbmNpZW4pJyk7aWYoIXQpcmV0dXJuO3Bvc3QoJy9hcGkvYm90cy8nK2lkKycvdG9rZW4nLHt0b2tlbjp0fSkudGhlbihmdW5jdGlvbigpe2FsZXJ0KCdUb2tlbiByZW1wbGFjZSwgYm90IHJlZGVtYXJyZScpO2xvYWQoKX0pLmNhdGNoKGZ1bmN0aW9uKGUpe2FsZXJ0KGUubWVzc2FnZSl9KX0=', 'base64').toString('utf8');

/** Identifiant d'application deduit du token : permet de fabriquer le lien d'invitation. */
function appIdFromToken(token: string): string | null {
  const first = token.split('.')[0] ?? '';
  try {
    const id = Buffer.from(first, 'base64').toString('utf8');
    return /^[0-9]{15,25}$/.test(id) ? id : null;
  } catch { return null; }
}

function inviteUrl(token: string): string | null {
  const id = appIdFromToken(token);
  if (!id) return null;
  return 'https://discord.com/oauth2/authorize?client_id=' + id + '&scope=bot%20applications.commands&permissions=8';
}

const attempts = new Map<string, { n: number; until: number }>();
function blocked(ip: string) {
  const a = attempts.get(ip);
  if (!a) return false;
  if (Date.now() > a.until) { attempts.delete(ip); return false; }
  return a.n >= 8;
}
function noteFail(ip: string) {
  const a = attempts.get(ip) ?? { n: 0, until: 0 };
  attempts.set(ip, { n: a.n + 1, until: Date.now() + 15 * 60 * 1000 });
}

function newLicence(): string {
  const hex = '0123456789ABCDEF';
  let out = 'NT-';
  for (let i = 0; i < 16; i++) {
    out += hex[Math.floor(Math.random() * 16)];
    if (i === 3 || i === 7 || i === 11) out += '-';
  }
  return out;
}

function cookies(req: IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of String(req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function sign(opts: ServerOptions) {
  return createHmac('sha256', opts.encryptionKey ?? 'nomite-dev').update('dashboard-session').digest('hex');
}
function same(a: string, b: string) {
  const x = Buffer.from(a); const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
function authed(req: IncomingMessage, opts: ServerOptions) {
  if (!opts.adminToken) return true;
  const c = cookies(req)['nt'];
  if (c && same(c, sign(opts))) return true;
  const url = new URL(req.url ?? '/', 'http://x');
  return req.headers['x-admin-token'] === opts.adminToken || url.searchParams.get('key') === opts.adminToken;
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>; }
  catch { throw new Error('JSON invalide'); }
}

function send(res: ServerResponse, code: number, body: unknown, type = 'application/json', extra: Record<string, string> = {}) {
  res.writeHead(code, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'SAMEORIGIN',
    'Permissions-Policy': 'geolocation=(), microphone=()',
    ...extra,
  });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

const SHELL = (title: string, body: string, script = '') => '<!doctype html><html lang="fr"><head><meta charset="utf-8">'
  + '<meta name="viewport" content="width=device-width,initial-scale=1"><title>' + title + '</title>'
  + '<link rel="stylesheet" href="/app.css"></head><body>' + body
  + (script ? '<script src="/app.js"></script>' : '') + '</body></html>';

const LOGIN = '<div class="login"><div class="card"><h1>Nomite</h1>'
  + '<p class="sub">Choisis un nom de session et colle la cle d administration (ADMIN_TOKEN).</p>'
  + '<form id="f"><input id="k" type="password" placeholder="Cle administrateur" autocomplete="current-password">'
  + '<div class="row"><button class="primary" type="submit">Entrer</button></div><div class="err" id="e"></div></form>'
  + '</div></div>'
  + '<script>document.getElementById("f").onsubmit=function(ev){ev.preventDefault();'
  + 'fetch("/api/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token:document.getElementById("k").value})})'
  + '.then(function(r){return r.json().then(function(j){if(r.ok){location.href="/"}else{document.getElementById("e").textContent=j.error||"refuse"}})})};</script>';

const DASH = '<header><h1>Nomite</h1><span class="pill" id="pill">...</span><span class="sp"></span>'
  + '<button onclick="deploy()">Deployer la derniere version</button>'
  + '<button onclick="logout()">Quitter</button></header><main>'
  + '<h2>Bots</h2><div class="grid" id="bots"></div>'
  + '<h2>Ajouter un bot</h2><div class="card"><form class="add" onsubmit="return addBot(this)">'
  + '<input name="name" placeholder="Nom du bot" required><input name="token" placeholder="Token Discord" required autocomplete="off">'
  + '<button class="primary">Ajouter et demarrer</button></form>'
  + '<p class="sub">Le token est chiffre en base (AES-256-GCM) et n est jamais renvoye au navigateur.</p></div>'
  + '<h2>Journal</h2><pre id="log"></pre></main>';

export function startServer(opts: ServerOptions) {
  const { bots } = opts;

  const state = async () => {
    const rows = await prisma.bot.findMany({ orderBy: { createdAt: 'asc' } });
    const live = new Map(bots.list().map((b) => [b.id, b]));
    const list = rows.map((b) => {
      const r = live.get(b.id);
      const invite = opts.encryptionKey && b.tokenEncrypted ? inviteUrl(decryptSecret(b.tokenEncrypted, opts.encryptionKey)) : null;
      return {
        id: b.id, name: b.name, mode: b.mode, version: b.version, invite,
        licence: b.licenceKey, plan: b.plan, prefix: b.prefix,
        online: Boolean(r && r.ready),
        tag: r?.tag ?? null,
        guilds: r?.guilds ?? 0,
        guildList: r?.guildList ?? [],
        uptimeSec: r ? Math.round((Date.now() - r.startedAt) / 1000) : 0,
        status: r ? 'online' : b.status,
      };
    });
    let history: Ev[] = events;
    try {
      const rows = await prisma.botEvent.findMany({ orderBy: { id: 'desc' }, take: 100 });
      history = rows.map((r) => ({ at: r.createdAt.getTime(), level: (r.kind as Ev['level']), text: r.message }));
    } catch { /* base indisponible : on garde la memoire */ }
    return { total: list.length, online: list.filter((b) => b.online).length, bots: list, events: history };
  };

  const startBot = async (id: string) => {
    const bot = await prisma.bot.findUnique({ where: { id } });
    if (!bot) throw new Error('bot inconnu');
    if (!bot.tokenEncrypted) throw new Error('aucun token enregistre');
    if (!opts.encryptionKey) throw new Error('cle de chiffrement absente');
    const token = decryptSecret(bot.tokenEncrypted, opts.encryptionKey);
    const info = await bots.start(bot.id, bot.name, token);
    await prisma.bot.update({ where: { id: bot.id }, data: { status: 'online' } });
    log('ok', bot.name + ' connecte (' + info.guilds + ' serveurs)');
    return info;
  };

  return createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const path = url.pathname;

    if (path === '/health') {
      const s = opts.health();
      return send(res, s.ok ? 200 : 503, s);
    }
    if (path === '/app.css') return send(res, 200, APP_CSS, 'text/css; charset=utf-8');
    if (path === '/app.js') return send(res, 200, APP_JS, 'application/javascript; charset=utf-8');

    if (path === '/login') return send(res, 200, SHELL('Nomite', LOGIN), 'text/html; charset=utf-8');

    if (path === '/api/login' && req.method === 'POST') {
      const ip = String(req.headers['x-forwarded-for'] ?? '').split(',')[0]!.trim() || 'inconnu';
      if (blocked(ip)) return send(res, 429, { error: 'trop de tentatives, reessayez dans 15 minutes' });
      const body = await readJson(req).catch(() => ({}));
      const token = String(body.token ?? '');
      if (opts.adminToken && token !== opts.adminToken) { noteFail(ip); return send(res, 401, { error: 'cle invalide' }); }
      attempts.delete(ip);
      const cookie = 'nt=' + sign(opts) + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800'
        + (req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '');
      log('info', 'connexion au tableau de bord');
      return send(res, 200, { ok: true }, 'application/json', { 'Set-Cookie': cookie });
    }

    if (path === '/api/logout' && req.method === 'POST') {
      return send(res, 200, { ok: true }, 'application/json', { 'Set-Cookie': 'nt=; Path=/; HttpOnly; Max-Age=0' });
    }

    const keyParam = url.searchParams.get('key');
    if (path === '/' && keyParam && opts.adminToken && keyParam === opts.adminToken) {
      const cookie = 'nt=' + sign(opts) + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800'
        + (req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '');
      res.writeHead(302, { Location: '/', 'Set-Cookie': cookie, 'Cache-Control': 'no-store' });
      return res.end();
    }

    if (!authed(req, opts)) {
      if (path === '/' || (req.method === 'GET' && !path.startsWith('/api/'))) {
        res.writeHead(302, { Location: '/login', 'Cache-Control': 'no-store' });
        return res.end();
      }
      return send(res, 401, { error: 'cle administrateur requise' });
    }

    try {
      if (path === '/' && req.method === 'GET') {
        return send(res, 200, SHELL('Nomite - bots', DASH, 'app.js'), 'text/html; charset=utf-8');
      }
      if (path === '/api/state') return send(res, 200, await state());

      if (path === '/api/bots' && req.method === 'POST') {
        if (!opts.encryptionKey) return send(res, 400, { error: 'BOT_ENCRYPTION_KEY manquante cote serveur' });
        const body = await readJson(req);
        const name = String(body.name ?? '').trim();
        const token = String(body.token ?? '').trim();
        if (!name || !token) return send(res, 400, { error: 'nom et token obligatoires' });
        const bot = await prisma.bot.create({ data: { name, mode: 'CUSTOM_TOKEN', licenceKey: newLicence(), tokenEncrypted: encryptSecret(token, opts.encryptionKey), status: 'starting' } });
        try {
          await startBot(bot.id);
          return send(res, 201, { id: bot.id, name: bot.name, status: 'online' });
        } catch (err) {
          await prisma.bot.update({ where: { id: bot.id }, data: { status: 'error' } }).catch(() => {});
          log('error', name + ' : connexion refusee (' + String(err).slice(0, 120) + ')');
          return send(res, 400, { id: bot.id, error: 'connexion Discord refusee : ' + String(err) });
        }
      }

      const m = path.match(/^\/api\/bots\/([^/]+)\/(start|stop|restart|delete)$/);
      if (m && req.method === 'POST') {
        const id = m[1]!; const action = m[2]!;
        const bot = await prisma.bot.findUnique({ where: { id } });
        if (!bot) return send(res, 404, { error: 'bot inconnu' });
        if (action === 'delete') {
          await bots.stop(id).catch(() => {});
          await prisma.bot.delete({ where: { id } });
          log('info', bot.name + ' supprime');
          return send(res, 200, { deleted: true });
        }
        if (action === 'stop') {
          const stopped = await bots.stop(id);
          await prisma.bot.update({ where: { id }, data: { status: 'offline' } });
          log('info', bot.name + ' arrete');
          return send(res, 200, { stopped });
        }
        if (action === 'restart') {
          await bots.stop(id).catch(() => {});
          const info = await startBot(id).catch((err) => { log('error', bot.name + ' : ' + String(err)); throw err; });
          return send(res, 200, { tag: info.tag });
        }
        const info = await startBot(id);
        return send(res, 200, { tag: info.tag });
      }

      const rn = path.match(/^\/api\/bots\/([^/]+)\/rename$/);
      if (rn && req.method === 'POST') {
        const body = await readJson(req);
        const name = String(body.name ?? '').trim();
        if (!name) return send(res, 400, { error: 'nom vide' });
        await prisma.bot.update({ where: { id: rn[1]! }, data: { name } });
        log('info', 'bot renomme en ' + name);
        return send(res, 200, { name });
      }

      const rt = path.match(/^\/api\/bots\/([^/]+)\/token$/);
      if (rt && req.method === 'POST') {
        if (!opts.encryptionKey) return send(res, 400, { error: 'cle de chiffrement absente' });
        const body = await readJson(req);
        const token = String(body.token ?? '').trim();
        if (!token) return send(res, 400, { error: 'token vide' });
        const id = rt[1]!;
        await prisma.bot.update({ where: { id }, data: { tokenEncrypted: encryptSecret(token, opts.encryptionKey), status: 'starting' } });
        await bots.stop(id).catch(() => {});
        try {
          await startBot(id);
          log('ok', 'token remplace et bot relance');
          return send(res, 200, { ok: true });
        } catch (err) {
          await prisma.bot.update({ where: { id }, data: { status: 'error' } }).catch(() => {});
          return send(res, 400, { error: 'connexion refusee : ' + String(err) });
        }
      }

      const rp = path.match(/^\/api\/bots\/([^/]+)\/plan$/);
      if (rp && req.method === 'POST') {
        const body = await readJson(req);
        const plan = String(body.plan ?? 'free') === 'premium' ? 'premium' : 'free';
        await prisma.bot.update({ where: { id: rp[1]! }, data: { plan } });
        log('info', 'plan du bot passe en ' + plan);
        return send(res, 200, { plan });
      }

      if (path === '/api/update' && req.method === 'POST') {
        if (!opts.deployHookUrl) return send(res, 400, { error: 'DEPLOY_HOOK_URL non configuree dans Render' });
        const r = await fetch(opts.deployHookUrl, { method: 'POST' });
        log(r.ok ? 'ok' : 'error', 'deploiement demande (' + r.status + ')');
        return send(res, r.ok ? 200 : 502, { message: r.ok ? 'Deploiement lance, le service redemarre dans deux minutes' : 'Render a refuse la demande' });
      }

      return send(res, 404, { error: 'route inconnue' });
    } catch (err) {
      log('error', String(err).slice(0, 200));
      return send(res, 500, { error: String(err) });
    }
  }).listen(opts.port);
}
