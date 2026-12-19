// Usage (à la racine du dépôt, après npm install) : node tools/audit-commandes.cjs .
// Exécute chaque commande du catalogue avec un faux contexte (sans Discord ni base de données)
// et signale celles qui plantent, renvoient un résultat invalide ou n'ont aucun effet.
// Banc d'essai : exécute chaque commande du catalogue avec un faux contexte (sans Discord ni base réelle).
const Module = require('module');
const path = require('path');
const fs = require('fs');
const ts = require('typescript');

const ROOT = process.argv[2];
const SRC = path.join(ROOT, 'apps/bot/src');
process.chdir(ROOT);

let EFFECTS = [];
const MUTATING = /^(send|reply|followUp|ban|unban|kick|timeout|delete|edit|create|set[A-Z].*|bulkDelete|add|remove|pin|unpin|move|setNickname|lockPermissions|overwrite|createOverwrite|permissionOverwrites|startThread|react)$/;
function deep(name = '') {
  const t = function () {};
  return new Proxy(t, {
    get(_, p) {
      if (p === 'then') return undefined;
      if (p === Symbol.toPrimitive) return () => '';
      if (p === 'toString') return () => '';
      if (p === Symbol.iterator) return function* () {};
      if (p === 'length' || p === 'size') return 0;
      return deep(String(p));
    },
    apply: () => { if (MUTATING.test(name)) EFFECTS.push(name); return deep(name); },
    construct: () => deep(),
  });
}
const layer = (base) => new Proxy(base, { get: (o, p) => (p in o ? o[p] : p === 'then' ? undefined : deep()) });

const prismaStub = new Proxy({}, {
  get(_, model) {
    if (model === '$queryRaw') return async () => [{}];
    if (model === '$disconnect' || model === '$connect') return async () => {};
    return new Proxy({}, {
      get(_, m) {
        return async () => {
          if (['create','update','upsert','delete','deleteMany','updateMany','createMany'].includes(m)) EFFECTS.push('db.' + String(model) + '.' + String(m));
          if (['findMany', 'groupBy'].includes(m)) return [];
          if (['findUnique', 'findFirst'].includes(m)) return null;
          if (m === 'count') return 0;
          if (['deleteMany', 'updateMany'].includes(m)) return { count: 0 };
          return { id: 'x' };
        };
      },
    });
  },
});
const permBits = new Proxy({}, { get: () => 1n });
const discordStub = new Proxy({}, { get: (_, p) => (p === 'PermissionFlagsBits' ? permBits : p === '__esModule' ? false : deep()) });

const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, ...rest) {
  if (request.startsWith('.')) {
    const base = path.resolve(path.dirname(parent.filename), request);
    for (const c of [base + '.ts', path.join(base, 'index.ts'), base]) if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return origResolve.call(this, request, parent, ...rest);
};
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'discord.js') return discordStub;
  if (request === '@nomite/database') return { prisma: prismaStub, sanctionEvents: deep() };
  if (request === '@nomite/core' || request === 'zod' || request === '@prisma/client') return deep();
  return origLoad.call(this, request, parent, isMain);
};
require.extensions['.ts'] = function (module, filename) {
  const out = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { fileName: filename, compilerOptions: { module: 1, target: 9, esModuleInterop: true } });
  module._compile(out.outputText, filename);
};

const realLog = console.log;
console.log = () => {};
const { REGISTRY } = require(path.join(SRC, 'commands.ts'));
console.log = realLog;

const mkCtx = (args) => ({
  botId: 'b1', channelId: 'C1', prefix: '!', licence: 'free', plan: 'free', botName: 'Nomite',
  guildCount: 2, uptimeSec: 3600, pingMs: 100, args,
  guild: layer({ id: 'G1', name: 'Serveur test', memberCount: 42, ownerId: 'U0' }),
  member: layer({ id: 'U1', displayName: 'Testeur', user: layer({ id: 'U1', username: 'testeur', tag: 'testeur#0', bot: false }), permissions: layer({ has: () => true }) }),
});
const target = () => ({ user: 'U2', member: layer({ id: 'U2', user: layer({ id: 'U2', username: 'cible', bot: false }), moderatable: true, kickable: true, bannable: true, manageable: true }), role: 'R1', value: 'texte de test', number: 5 });
const timeout = (ms) => new Promise((_, rej) => setTimeout(() => rej(new Error('délai dépassé')), ms));

async function exec(cmd, withArgs) {
  const real = realLog; console.log = () => {}; EFFECTS = [];
  try {
    const r = await Promise.race([cmd.run(mkCtx(withArgs ? ['5', 'texte', 'de', 'test'] : []), withArgs ? target() : undefined), timeout(1500)]);
    const eff = EFFECTS.slice();
    if (!r || typeof r !== 'object' || typeof r.title !== 'string') return { state: 'invalide', detail: 'ne renvoie pas un embed avec un titre', eff };
    const text = [r.description, ...(r.fields ?? []).map((f) => f.value)].filter((x) => typeof x === 'string').join(' ');
    if (/undefined|\[object|NaN/.test(r.title + ' ' + text)) return { state: 'suspect', detail: (r.title + ' | ' + text).slice(0, 120), eff };
    return { state: 'ok', eff, title: r.title, text: text.slice(0, 160) };
  } catch (e) {
    return { state: 'plante', detail: String(e && e.message || e).split('\n')[0].slice(0, 140) };
  } finally { console.log = real; }
}

const isStatic = (cmd) => {
  const src = cmd.run.toString();
  const uses = (src.match(/\bctx\b/g) || []).length;
  return !/prisma|await/.test(src) && uses <= 1 && !/\btarget\b/.test(src.replace(/^[^{]*/, ''));
};

(async () => {
  const rows = [];
  for (const cmd of REGISTRY.all()) {
    const a = await exec(cmd, true);
    const b = await exec(cmd, false);
    rows.push({ name: cmd.name, cat: cmd.category, desc: cmd.description, statique: isStatic(cmd), avec: a, sans: b });
  }
  fs.writeFileSync(path.join(ROOT, 'audit-resultat.json'), JSON.stringify(rows, null, 1));
  const by = {};
  for (const r of rows) {
    const c = (by[r.cat] ??= { total: 0, statique: 0, plante_avec: 0, plante_sans: 0, suspect: 0 });
    c.total++; if (r.statique) c.statique++;
    if (r.avec.state === 'plante') c.plante_avec++;
    if (r.sans.state === 'plante') c.plante_sans++;
    if (r.avec.state === 'suspect' || r.sans.state === 'suspect' || r.avec.state === 'invalide') c.suspect++;
  }
  console.log('TOTAL', rows.length, 'doublons', REGISTRY.duplicates.length);
  console.table(by);
  const tot = (k) => rows.filter(k).length;
  console.log('statiques:', tot((r) => r.statique), '| plantent avec args:', tot((r) => r.avec.state === 'plante'), '| plantent sans args:', tot((r) => r.sans.state === 'plante'), '| suspects:', tot((r) => ['suspect', 'invalide'].includes(r.avec.state) || ['suspect', 'invalide'].includes(r.sans.state)));
  process.exit(0);
})();
