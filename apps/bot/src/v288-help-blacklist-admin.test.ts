import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { BotRunner } from './bots';

const db = vi.hoisted(() => {
  const table = {
    findMany: vi.fn(async () => []),
    findUnique: vi.fn(async () => null),
    findFirst: vi.fn(async () => null),
    create: vi.fn(async () => ({})),
    upsert: vi.fn(async () => ({})),
    update: vi.fn(async () => ({})),
    delete: vi.fn(async () => true),
    deleteMany: vi.fn(async () => ({ count: 0 })),
    count: vi.fn(async () => 0),
  };
  return new Proxy({}, { get: () => table });
});

vi.mock('@nomite/database', () => ({ prisma: db, sanctionEvents: { on: () => {} } }));

import { BlacklistService, type BlacklistStore } from './blacklist-antiraid';
import { BLACKLIST_PANEL_JS } from './blacklist-panel';
import { buildHelp } from './help';
import { startServer } from './http';
import { resetCacheRegistryForTests } from './cache-policy';
import { CHANGELOG, VERSION } from './changelog';
import { REGISTRY, SLASH_JSON } from './commands';
import { planSlashSync } from './slash-sync';

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');
const ADMIN = 'admin-token-v288-test';
const API_KEY = 'blk_v288_sensitive_key_123456';
const HMAC_SECRET = 'hmac_v288_sensitive_secret_123456';
const TARGET_A = '123456789012345678';
const TARGET_B = '223456789012345678';
const TARGET_W = '323456789012345678';
const PROOF = { url: 'https://cdn.example.com/v288-proof.png', mime: 'image/png', sizeBytes: 2048, fileName: 'preuve-raid.png' };
const NOW = Date.parse('2026-12-22T12:00:00.000Z');
const servers: Server[] = [];

beforeEach(() => { resetCacheRegistryForTests(); });
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
  vi.restoreAllMocks();
});

function memoryStore(initial: unknown): { store: BlacklistStore; snapshot: () => Record<string, unknown> } {
  let data: unknown = JSON.parse(JSON.stringify(initial));
  return {
    store: {
      load: async () => JSON.parse(JSON.stringify(data)) as unknown,
      save: async (state) => { data = JSON.parse(JSON.stringify(state)) as unknown; },
    },
    snapshot: () => JSON.parse(JSON.stringify(data)) as Record<string, unknown>,
  };
}

function seedState() {
  return {
    version: 1,
    reports: [
      { id: 'rep_1001', targetId: TARGET_A, reason: 'Raids repetes avec comptes jetables', evidence: [PROOF], source: 'partner-api', status: 'PENDING', submittedAt: '2026-12-22T10:00:00.000Z', reviewedAt: null, reviewedBy: null, decisionReason: null, entryId: null },
      { id: 'rep_1002', targetId: TARGET_B, reason: 'Propos haineux et doxxing', evidence: [{ ...PROOF, url: 'https://cdn.example.com/v288-proof2.jpg', mime: 'image/jpeg', fileName: 'capture.jpg' }], source: 'partner-api', status: 'PENDING', submittedAt: '2026-12-22T10:30:00.000Z', reviewedAt: null, reviewedBy: null, decisionReason: null, entryId: null },
    ],
    entries: [],
    whitelist: [],
  };
}

async function launch(service: BlacklistService): Promise<string> {
  const server = startServer({
    port: 0,
    adminToken: ADMIN,
    bots: {} as unknown as BotRunner,
    blacklist: service,
    blacklistApiKey: API_KEY,
    blacklistHmacSecret: HMAC_SECRET,
    health: () => ({ ok: true, guilds: 0, pingMs: 0, modules: [] }),
  });
  servers.push(server);
  await new Promise<void>((resolve, reject) => {
    if (server.listening) { resolve(); return; }
    server.once('listening', () => resolve());
    server.once('error', reject);
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('adresse serveur indisponible');
  return 'http://127.0.0.1:' + addr.port;
}

async function login(base: string): Promise<{ cookie: string; csrf: string }> {
  const res = await fetch(base + '/api/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.88.0.1' },
    body: JSON.stringify({ token: ADMIN }),
  });
  expect(res.status).toBe(200);
  const raw = res.headers.get('set-cookie') ?? '';
  const parts = raw.split(/,\s*(?=nt(?:_csrf)?=)/);
  const sid = parts.find((p) => p.startsWith('nt='))!.split(';')[0]!.slice(3);
  const csrf = parts.find((p) => p.startsWith('nt_csrf='))!.split(';')[0]!.slice(8);
  return { cookie: 'nt=' + sid + '; nt_csrf=' + csrf, csrf };
}

function postJson(base: string, path: string, body: unknown, headers: Record<string, string> = {}) {
  return fetch(base + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

describe('V2-88 - Help synchronise et vue Admin Blacklist', () => {
  it('synchronise le help avec V2-76, V2-77, V2-82 a V2-85, Blacklist et /blacklist-doc', () => {
    const ctx = {
      prefix: '!',
      plan: 'free',
      licence: 'NT-TEST',
      member: null,
      enabledCategories: new Set(['Outils', 'Jeux', 'Moderation', 'Tickets', 'Administration', 'Activite', 'Automod', 'Tirages', 'Membres', 'Serveur', 'Accueil', 'Owner']),
      publicUrl: 'https://bot.example.test/',
    };
    const home = buildHelp(ctx) as any;
    const description = String(home.embeds[0].toJSON().description);
    for (const term of [
      'Menus contextuels', 'V2-76', 'Autocompletion', 'V2-77', 'V2-82', 'V2-85',
      'bannir', 'ticket-ajouter', 'ticket-renommer', 'sanctions-recentes', 'giveaway',
      'Blacklist n0mit API', '/blacklist-doc', 'dry-run', 'TTL', 'whitelist',
    ]) expect(description, term).toContain(term);
    const buttons = JSON.stringify(home.components.map((row: any) => row.toJSON()));
    expect(buttons).toContain('https://bot.example.test/blacklist-doc');
    expect(buttons).toContain('Doc Blacklist');

    const extensions = buildHelp(ctx, 'extensions') as any;
    const extText = JSON.stringify({ embeds: extensions.embeds.map((e: any) => e.toJSON()), components: extensions.components.map((c: any) => c.toJSON()) });
    expect(extText).toContain('Blacklist n0mit API');
    expect(extText).toContain('/blacklist-doc');
    expect(extText).toContain('https://bot.example.test/blacklist-doc');
    expect(extText).not.toContain(ADMIN);
    expect(extText).not.toContain(API_KEY);
  });

  it('expose la vue Blacklist ciblee, preuves bornees et aucune fuite de secret dans app.js', () => {
    for (const term of [
      'Blacklist', 'File PENDING', 'blEvidence', 'slice(0,5)', '/api/blacklist/state',
      '/api/blacklist/entries', '/api/blacklist/whitelist/', 'dryRun', 'REVOKED', 'TTL (jours, 1-180)',
      '/blacklist-doc', 'href="#blacklist"', 'onclick="blDecide', 'blRevokeEntry', 'blRevokeWhitelist',
      'blAddEntry', 'blAddWhitelist', 'maskText', 'blPost',
    ]) expect(BLACKLIST_PANEL_JS, term).toContain(term);
    expect(BLACKLIST_PANEL_JS).not.toContain(ADMIN);
    expect(BLACKLIST_PANEL_JS).not.toContain(API_KEY);
    expect(BLACKLIST_PANEL_JS).not.toContain('localStorage');
    expect(BLACKLIST_PANEL_JS).toContain('/api/blacklist/whitelist/');
    expect(BLACKLIST_PANEL_JS).not.toContain('/api/blacklist/whitelists/');
  });

  it('refuse les acces non autorises puis enchaine dry-run, APPROVED, REJECTED, REVOKED, TTL et whitelist', async () => {
    const mem = memoryStore(seedState());
    let seq = 0;
    const service = new BlacklistService(mem.store, { now: () => NOW, id: (prefix) => prefix + '_' + String(++seq).padStart(8, '0') });
    const base = await launch(service);

    const appjs = await fetch(base + '/app.js');
    expect(appjs.status).toBe(200);
    const appText = await appjs.text();
    expect(appText).toContain('blEvidence');
    expect(appText).toContain('/api/blacklist/state');
    expect(appText).toContain('href="#blacklist"');
    expect(appText).not.toContain(ADMIN);
    expect(appText).not.toContain(API_KEY);
    expect(appText).not.toContain(HMAC_SECRET);

    const dashboard = await fetch(base + '/', { headers: { 'x-admin-token': ADMIN } });
    expect(dashboard.status).toBe(200);
    const dashText = await dashboard.text();
    expect(dashText).toContain('href="/blacklist-doc"');
    expect(dashText).not.toContain(ADMIN);

    const noAuthState = await fetch(base + '/api/blacklist/state');
    expect(noAuthState.status).toBe(401);
    await noAuthState.text();
    const noAuthPost = await postJson(base, '/api/blacklist/reports/rep_1001/decision', { decision: 'APPROVE', dryRun: true });
    expect(noAuthPost.status).toBe(401);
    await noAuthPost.text();
    const badLogin = await postJson(base, '/api/login', { token: 'mauvais-token' }, { 'x-forwarded-for': '10.88.0.2' });
    expect(badLogin.status).toBe(401);
    await badLogin.text();

    const { cookie, csrf } = await login(base);
    const stateRes = await fetch(base + '/api/blacklist/state', { headers: { cookie } });
    expect(stateRes.status).toBe(200);
    const stateText = await stateRes.text();
    expect(stateText).not.toContain(ADMIN);
    expect(stateText).not.toContain(API_KEY);
    expect(stateText).not.toContain(HMAC_SECRET);
    const stateJson = JSON.parse(stateText) as { reports: Array<{ id: string; status: string }>; entries: unknown[] };
    expect(stateJson.reports.map((r) => r.status)).toEqual(['PENDING', 'PENDING']);
    expect(stateJson.entries).toHaveLength(0);

    const noCsrf = await postJson(base, '/api/blacklist/reports/rep_1001/decision', { decision: 'APPROVE', dryRun: true }, { cookie });
    expect(noCsrf.status).toBe(403);
    await noCsrf.text();
    const badCsrf = await postJson(base, '/api/blacklist/reports/rep_1001/decision', { decision: 'APPROVE', dryRun: true }, { cookie, 'x-csrf-token': 'mauvais-csrf' });
    expect(badCsrf.status).toBe(403);
    await badCsrf.text();

    const dryApprove = await postJson(base, '/api/blacklist/reports/rep_1001/decision', { decision: 'APPROVE', ttlDays: 7, dryRun: true, reason: 'preuves verifiees' }, { cookie, 'x-csrf-token': csrf });
    expect(dryApprove.status).toBe(200);
    const dryJson = await dryApprove.json() as { dryRun: boolean; wouldCreateEntry: boolean };
    expect(dryJson).toMatchObject({ dryRun: true, wouldCreateEntry: true });
    let state: any = mem.snapshot();
    expect(state.reports[0]?.status).toBe('PENDING');
    expect(state.entries).toHaveLength(0);

    const approve = await postJson(base, '/api/blacklist/reports/rep_1001/decision', { decision: 'APPROVE', ttlDays: 7, reason: 'preuves verifiees' }, { cookie, 'x-csrf-token': csrf });
    expect(approve.status).toBe(200);
    const approved = await approve.json() as { action: string; entry: { id: string; status: string; expiresAt: string } };
    expect(approved.action).toBe('REPORT_APPROVED_ENTRY_CREATED');
    expect(approved.entry.status).toBe('ACTIVE');
    expect(Date.parse(approved.entry.expiresAt) - NOW).toBe(7 * 24 * 3600 * 1000);

    const reject = await postJson(base, '/api/blacklist/reports/rep_1002/decision', { decision: 'REJECT', reason: 'preuve insuffisante' }, { cookie, 'x-csrf-token': csrf });
    expect(reject.status).toBe(200);
    await reject.text();
    state = mem.snapshot() as { reports: Array<{ id: string; status: string }>; entries: Array<{ id: string; status: string }> };
    expect(state.reports.find((r: any) => r.id === 'rep_1001')?.status).toBe('APPROVED');
    expect(state.reports.find((r: any) => r.id === 'rep_1002')?.status).toBe('REJECTED');

    const dryRevoke = await postJson(base, '/api/blacklist/entries/' + approved.entry.id + '/revoke', { dryRun: true, reason: 'appel' }, { cookie, 'x-csrf-token': csrf });
    expect(dryRevoke.status).toBe(200);
    expect(await dryRevoke.json()).toMatchObject({ dryRun: true, wouldChangeStatus: 'REVOKED' });
    state = mem.snapshot() as any;
    expect(state.entries[0]?.status).toBe('ACTIVE');
    const revoke = await postJson(base, '/api/blacklist/entries/' + approved.entry.id + '/revoke', { reason: 'appel accepte' }, { cookie, 'x-csrf-token': csrf });
    expect(revoke.status).toBe(200);
    await revoke.text();
    state = mem.snapshot() as any;
    expect(state.entries).toContainEqual(expect.objectContaining({ id: approved.entry.id, status: 'REVOKED' }));
    const afterRevoke = await fetch(base + '/api/blacklist/state', { headers: { cookie } });
    const afterRevokeJson = await afterRevoke.json() as { entries: Array<{ id: string; status: string; active: boolean }> };
    expect(afterRevokeJson.entries).toContainEqual(expect.objectContaining({ id: approved.entry.id, status: 'REVOKED', active: false }));

    const dryWl = await postJson(base, '/api/blacklist/whitelist', { targetId: TARGET_W, reason: 'staff serveur', staffExempt: true, ttlDays: 10, dryRun: true }, { cookie, 'x-csrf-token': csrf });
    expect(dryWl.status).toBe(200);
    expect(await dryWl.json()).toMatchObject({ dryRun: true, wouldCreate: true });
    state = mem.snapshot() as any;
    expect(state.whitelist).toHaveLength(0);
    const wl = await postJson(base, '/api/blacklist/whitelist', { targetId: TARGET_W, reason: 'staff serveur', staffExempt: true, ttlDays: 10 }, { cookie, 'x-csrf-token': csrf });
    expect(wl.status).toBe(200);
    const wlJson = await wl.json() as { whitelist: { id: string; status: string; staffExempt: boolean } };
    expect(wlJson.whitelist).toMatchObject({ status: 'ACTIVE', staffExempt: true });

    const blockedByWl = await postJson(base, '/api/blacklist/entries', { targetId: TARGET_W, reason: 'contournement', ttlDays: 5 }, { cookie, 'x-csrf-token': csrf });
    expect(blockedByWl.status).toBe(409);
    expect(await blockedByWl.json()).toMatchObject({ code: 'target_whitelisted' });

    const wlDryRevoke = await postJson(base, '/api/blacklist/whitelist/' + wlJson.whitelist.id + '/revoke', { dryRun: true }, { cookie, 'x-csrf-token': csrf });
    expect(wlDryRevoke.status).toBe(200);
    expect(await wlDryRevoke.json()).toMatchObject({ dryRun: true, wouldChangeStatus: 'REVOKED' });
    state = mem.snapshot() as any;
    expect(state.whitelist[0]?.status).toBe('ACTIVE');
    const wlRevoke = await postJson(base, '/api/blacklist/whitelist/' + wlJson.whitelist.id + '/revoke', {}, { cookie, 'x-csrf-token': csrf });
    expect(wlRevoke.status).toBe(200);
    await wlRevoke.text();
    state = mem.snapshot() as any;
    expect(state.whitelist).toContainEqual(expect.objectContaining({ id: wlJson.whitelist.id, status: 'REVOKED' }));
  });

  it('publie la version courante, documente V2-88 et garde slash, migrations et tests help inchanges', () => {
    expect(VERSION).toBe('0.3.29');
    expect(VERSION).toBe(CHANGELOG[0]?.version);
    expect(CHANGELOG.some((entry) => entry.version === '0.3.24')).toBe(true);
    expect(CHANGELOG.some((entry) => entry.version === '0.3.23')).toBe(true);
    const note = read('docs/v2-88-help-admin-blacklist.md');
    expect(note).toContain('V2-88');
    expect(note).toContain('435 / 223 / 23');
    expect(note).toContain('25 inchangees');
    expect(note).toContain('/blacklist-doc');

    const rappelPayload = {
      name: 'rappel', description: 'Creer, lister ou annuler un rappel personnel borne.',
      options: [{ type: 3, name: 'action', description: 'Action', required: true, choices: [{ name: 'Creer', value: 'creer' }] }],
    };
    const autresModules = Array.from({ length: 19 }, (_, i) => ({ name: 'module-neutre-' + String(i + 1).padStart(2, '0'), description: 'Commande de module existante' }));
    const plan = planSlashSync({ moduleCommands: [rappelPayload, ...autresModules], botCommands: SLASH_JSON });
    expect(REGISTRY.all()).toHaveLength(415);
    expect(SLASH_JSON).toHaveLength(415);
    expect(plan.counts.available).toBe(435);
    expect(plan.counts.unique).toBe(223);
    expect(plan.counts.skipped).toBe(23);
    const migrations = readdirSync(join(ROOT, 'packages/database/prisma/migrations'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && readFileSync(join(ROOT, 'packages/database/prisma/migrations', entry.name, 'migration.sql'), 'utf8').length > 0).length;
    expect(migrations).toBe(25);
  });
});
