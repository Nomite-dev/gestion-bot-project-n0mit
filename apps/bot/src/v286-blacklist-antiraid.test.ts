import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';
import type { BotRunner } from './bots';
import { prisma } from '@nomite/database';
import { startServer } from './http';
import { resetCacheRegistryForTests } from './cache-policy';
import { CHANGELOG, VERSION } from './changelog';
import {
  BLACKLIST_API_HEADERS,
  BLACKLIST_ENABLED_BY_DEFAULT,
  BLACKLIST_EVIDENCE_MAX_FILES,
  BlacklistApiGuard,
  BlacklistBotGuard,
  BlacklistService,
  blacklistApiStatus,
  createPrismaBlacklistStore,
  handleBlacklistExternalRequest,
  loadPrismaBlacklistGuardState,
  maskBlacklistApiKey,
  maskTargetId,
  normaliseBlacklistState,
  parseBlacklistReportSubmission,
  readBlacklistBodyLimited,
  setBlacklistGuildOptIn,
  signBlacklistRequest,
  validateBlacklistEvidence,
  type BlacklistEvidence,
  type BlacklistPrismaLike,
  type BlacklistState,
  type BlacklistStore,
} from './blacklist-antiraid';

const dbState = vi.hoisted(() => ({ settings: new Map<string, { guildId: string; moduleId: string; enabled: boolean; settings: unknown }>() }));

vi.mock('@nomite/database', () => {
  const keyOf = (where: { guildId_moduleId?: { guildId: string; moduleId: string }; guildId?: string; moduleId?: string }) => {
    if (where?.guildId_moduleId) return where.guildId_moduleId.guildId + '|' + where.guildId_moduleId.moduleId;
    return (where?.guildId ?? '') + '|' + (where?.moduleId ?? '');
  };
  const table = {
    findMany: async () => [],
    findUnique: async (args: { where?: { guildId_moduleId?: { guildId: string; moduleId: string }; guildId?: string; moduleId?: string } }) => {
      if (!args?.where) return null;
      return dbState.settings.get(keyOf(args.where)) ?? null;
    },
    findFirst: async () => null,
    create: async () => ({}),
    upsert: async (args: { where: { guildId_moduleId?: { guildId: string; moduleId: string }; guildId?: string; moduleId?: string }; update?: Record<string, unknown>; create?: Record<string, unknown> }) => {
      const k = keyOf(args.where);
      const prev = dbState.settings.get(k);
      const create = args.create ?? {};
      const update = args.update ?? {};
      const row = {
        guildId: String(create.guildId ?? prev?.guildId ?? ''),
        moduleId: String(create.moduleId ?? prev?.moduleId ?? ''),
        enabled: Boolean(update.enabled ?? create.enabled ?? prev?.enabled ?? true),
        settings: update.settings ?? create.settings ?? prev?.settings ?? {},
      };
      dbState.settings.set(k, row);
      return row;
    },
    update: async () => ({}),
    delete: async () => true,
    count: async () => 0,
  };
  return { prisma: { botEvent: table, bot: table, moduleSettings: table, botModule: table, licence: table, auditLog: table, guildConfig: table } };
});

const TARGET = '123456789012345678';
const GUILD = '987654321098765432';
const OTHER = '223456789012345678';
const PROOF: BlacklistEvidence = { url: 'https://cdn.example.com/proof.png', mime: 'image/png', sizeBytes: 2048, fileName: '../../proof.png' };
const API_KEY = 'blk_test_key_sensitive_123456';
const HMAC_SECRET = 'hmac_secret_sensitive_123456';
const ADMIN = 'admin-token-v286-test';
const EXTERNAL_PATH = '/api/external/blacklist/reports';

function memoryStore(initial?: unknown): { store: BlacklistStore; state: () => BlacklistState } {
  let data: unknown = initial ?? { version: 1, reports: [], entries: [], whitelist: [] };
  return {
    store: {
      load: async () => JSON.parse(JSON.stringify(data)) as unknown,
      save: async (state) => { data = JSON.parse(JSON.stringify(state)) as unknown; },
    },
    state: () => normaliseBlacklistState(data),
  };
}

function makeService(initial?: unknown, start = Date.parse('2026-12-22T12:00:00Z')) {
  let clock = start;
  let seq = 0;
  const mem = memoryStore(initial);
  const service = new BlacklistService(mem.store, { now: () => clock, id: (prefix) => prefix + '_' + String(++seq).padStart(8, '0') });
  return { service, mem, advance: (ms: number) => { clock += ms; }, now: () => clock };
}

function signedHeaders(body: string, options: { key?: string; secret?: string; timestamp?: string; nonce?: string; path?: string } = {}) {
  const timestamp = options.timestamp ?? String(Date.now());
  const nonce = options.nonce ?? 'nonce_' + Math.random().toString(36).slice(2).padEnd(20, 'x');
  const path = options.path ?? EXTERNAL_PATH;
  const signature = signBlacklistRequest({ method: 'POST', path, timestamp, nonce, body, secret: options.secret ?? HMAC_SECRET });
  return {
    'content-type': 'application/json',
    [BLACKLIST_API_HEADERS.key]: options.key ?? API_KEY,
    [BLACKLIST_API_HEADERS.timestamp]: timestamp,
    [BLACKLIST_API_HEADERS.nonce]: nonce,
    [BLACKLIST_API_HEADERS.signature]: signature,
  };
}

function validSubmission(overrides: Record<string, unknown> = {}) {
  return { targetId: TARGET, reason: 'Raids repetes avec comptes jetables', evidence: [PROOF], source: 'partner-api', ...overrides };
}

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise<void>((resolve) => s.close(() => resolve()))));
});

beforeEach(() => {
  resetCacheRegistryForTests();
  dbState.settings.clear();
});

async function launch(service: BlacklistService) {
  const server = startServer({
    port: 0,
    adminToken: ADMIN,
    bots: {} as unknown as BotRunner,
    blacklist: service,
    blacklistApiKey: API_KEY,
    blacklistHmacSecret: HMAC_SECRET,
    health: () => ({ ok: true, guilds: 0, pingMs: 0, modules: [], blacklist: { enabledByDefault: false, api: blacklistApiStatus({ apiKey: API_KEY, hmacSecret: HMAC_SECRET }) } }),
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

describe('V2-86 - socle blacklist anti-raideurs', () => {
  it('valide strictement les preuves images et refuse les ajouts directs par API', () => {
    expect(BLACKLIST_ENABLED_BY_DEFAULT).toBe(false);
    const ok = validateBlacklistEvidence([PROOF]);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.evidence[0]?.fileName).toBe('proof.png');
    expect(validateBlacklistEvidence([]).ok).toBe(false);
    expect(validateBlacklistEvidence(Array.from({ length: BLACKLIST_EVIDENCE_MAX_FILES + 1 }, (_, i) => ({ ...PROOF, url: 'https://cdn.example.com/p' + i + '.png' }))).ok).toBe(false);
    expect(validateBlacklistEvidence([{ ...PROOF, mime: 'image/svg+xml' }]).ok).toBe(false);
    expect(validateBlacklistEvidence([{ ...PROOF, url: 'http://cdn.example.com/proof.png' }]).ok).toBe(false);
    expect(validateBlacklistEvidence([{ ...PROOF, url: 'https://user:pass@cdn.example.com/proof.png' }]).ok).toBe(false);
    expect(validateBlacklistEvidence([{ ...PROOF, sizeBytes: 5 * 1024 * 1024 + 1 }]).ok).toBe(false);
    expect(validateBlacklistEvidence(Array.from({ length: 4 }, (_, i) => ({ ...PROOF, url: 'https://cdn.example.com/t' + i + '.png', sizeBytes: 4 * 1024 * 1024 }))).ok).toBe(false);

    expect(parseBlacklistReportSubmission(validSubmission()).ok).toBe(true);
    const direct = parseBlacklistReportSubmission(validSubmission({ status: 'APPROVED' }));
    expect(direct.ok).toBe(false);
    if (!direct.ok) expect(direct.code).toBe('direct_management_forbidden');
    const unknown = parseBlacklistReportSubmission(validSubmission({ owner: 'x' }));
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.code).toBe('unknown_field');
    const badTarget = parseBlacklistReportSubmission(validSubmission({ targetId: 'abc' }));
    expect(badTarget.ok).toBe(false);
    if (!badTarget.ok) expect(badTarget.code).toBe('invalid_target');
  });

  it('cree un signalement PENDING et laisse le dry-run admin sans mutation', async () => {
    const { service, mem } = makeService();
    const submitted = parseBlacklistReportSubmission(validSubmission());
    expect(submitted.ok).toBe(true);
    if (!submitted.ok) return;
    const report = await service.submitReport(submitted.input);
    expect(report.status).toBe('PENDING');
    expect(String(report.targetIdMasked)).toBe('****' + TARGET.slice(-4));
    const before = await service.adminSnapshot();
    expect((before.reports as Array<Record<string, unknown>>)[0]?.status).toBe('PENDING');
    expect((before.entries as unknown[]).length).toBe(0);
    const dry = await service.decideReport({ reportId: String(report.id), decision: 'APPROVE', ttlDays: 30, dryRun: true, actor: 'admin-test' });
    expect(dry.ok).toBe(true);
    if (dry.ok) { expect(dry.dryRun).toBe(true); expect(dry.wouldCreateEntry).toBe(true); }
    const after = await service.adminSnapshot();
    expect((after.reports as Array<Record<string, unknown>>)[0]?.status).toBe('PENDING');
    expect((after.entries as unknown[]).length).toBe(0);
    expect(mem.state().reports[0]?.status).toBe('PENDING');
  });

  it('suit le flux admin PENDING vers APPROVED puis REJECTED avec TTL et revocation', async () => {
    const { service, advance } = makeService();
    const a = parseBlacklistReportSubmission(validSubmission());
    const b = parseBlacklistReportSubmission(validSubmission({ targetId: OTHER }));
    if (!a.ok || !b.ok) throw new Error('submission test invalide');
    const repA = await service.submitReport(a.input);
    const repB = await service.submitReport(b.input);
    const approved = await service.decideReport({ reportId: String(repA.id), decision: 'APPROVE', ttlDays: 7, reason: 'preuves confirmees' });
    expect(approved.ok).toBe(true);
    if (approved.ok) expect(approved.action).toBe('REPORT_APPROVED_ENTRY_CREATED');
    const state = await service.adminSnapshot();
    const reports = state.reports as Array<Record<string, unknown>>;
    const entries = state.entries as Array<Record<string, unknown>>;
    expect(reports[0]?.status).toBe('APPROVED');
    expect(reports[0]?.reviewedBy).toBe('panel-admin');
    expect(entries[0]?.active).toBe(true);
    expect(entries[0]?.targetId).toBe(TARGET);
    const rejectedDry = await service.decideReport({ reportId: String(repB.id), decision: 'REJECT', dryRun: true });
    expect(rejectedDry.ok).toBe(true);
    const rejected = await service.decideReport({ reportId: String(repB.id), decision: 'REJECT', reason: 'preuve insuffisante' });
    expect(rejected.ok).toBe(true);
    const snapshot2 = await service.adminSnapshot();
    expect((snapshot2.reports as Array<Record<string, unknown>>)[1]?.status).toBe('REJECTED');
    const entryId = String(entries[0]?.id);
    const revokeDry = await service.revokeEntry({ entryId, dryRun: true });
    expect(revokeDry.ok).toBe(true);
    const revoked = await service.revokeEntry({ entryId, reason: 'appel accepte' });
    expect(revoked.ok).toBe(true);
    expect((await service.adminSnapshot()).entries as Array<Record<string, unknown>>).toHaveLength(1);
    expect((await service.adminSnapshot()).entries).toContainEqual(expect.objectContaining({ status: 'REVOKED', active: false }));
    advance(8 * 24 * 3600 * 1000);
    const health = await service.healthSnapshot();
    expect((health.entries as Record<string, number>).active).toBe(0);
  });

  it('gere ajout direct, whitelist, exemption staff et expiration TTL', async () => {
    const { service, advance, now } = makeService();
    const dryAdd = await service.addEntry({ targetId: TARGET, reason: 'signalement admin', ttlDays: 2, dryRun: true });
    expect(dryAdd.ok).toBe(true);
    if (dryAdd.ok) expect(dryAdd.wouldCreate).toBe(true);
    expect((await service.adminSnapshot()).entries as unknown[]).toHaveLength(0);
    const added = await service.addEntry({ targetId: TARGET, reason: 'signalement admin', ttlDays: 2 });
    expect(added.ok).toBe(true);
    const conflict = await service.addWhitelist({ targetId: TARGET, reason: 'staff du serveur', staffExempt: true });
    expect(conflict.ok).toBe(true);
    const blockedAdd = await service.addEntry({ targetId: TARGET, reason: 'doublon', ttlDays: 2 });
    expect(blockedAdd.ok).toBe(false);
    if (!blockedAdd.ok) expect(blockedAdd.code).toBe('target_whitelisted');
    const wl = await service.adminSnapshot();
    const wlId = String((wl.whitelist as Array<Record<string, unknown>>)[0]?.id);
    expect((wl.whitelist as Array<Record<string, unknown>>)[0]?.staffExempt).toBe(true);
    const revokeWl = await service.revokeWhitelist({ whitelistId: wlId, dryRun: true });
    expect(revokeWl.ok).toBe(true);
    expect((await service.adminSnapshot()).whitelist as Array<Record<string, unknown>>).toContainEqual(expect.objectContaining({ id: wlId, status: 'ACTIVE' }));
    const revokedWl = await service.revokeWhitelist({ whitelistId: wlId });
    expect(revokedWl.ok).toBe(true);
    advance(3 * 24 * 3600 * 1000);
    const health = await service.healthSnapshot();
    expect((health.entries as Record<string, number>).expired).toBe(1);
    expect((health.entries as Record<string, number>).active).toBe(0);
    expect(now()).toBeGreaterThan(0);
  });

  it('authentifie l API par cle, HMAC, timestamp et nonce anti-replay', () => {
    let clock = 1_700_000_000_000;
    const guard = new BlacklistApiGuard({ apiKey: API_KEY, hmacSecret: HMAC_SECRET, now: () => clock, maxEntries: 10 });
    const raw = Buffer.from(JSON.stringify(validSubmission()));
    const make = (opts: { key?: string; secret?: string; timestamp?: string; nonce?: string } = {}) => {
      const timestamp = opts.timestamp ?? String(clock);
      const nonce = opts.nonce ?? 'nonce_abcdefghijklmnop';
      const signature = signBlacklistRequest({ method: 'POST', path: EXTERNAL_PATH, timestamp, nonce, body: raw, secret: opts.secret ?? HMAC_SECRET });
      return { headers: { [BLACKLIST_API_HEADERS.key]: opts.key ?? API_KEY, [BLACKLIST_API_HEADERS.timestamp]: timestamp, [BLACKLIST_API_HEADERS.nonce]: nonce, [BLACKLIST_API_HEADERS.signature]: signature }, method: 'POST', path: EXTERNAL_PATH, rawBody: raw, ip: '1.2.3.4' };
    };
    expect(guard.authenticate(make()).ok).toBe(true);
    const replay = guard.authenticate(make());
    expect(replay.ok).toBe(false);
    if (!replay.ok) expect(replay.status).toBe(409);
    const badKey = guard.authenticate(make({ key: 'blk_wrong_key_000000000', nonce: 'nonce_abcdefghijklmnop2' }));
    expect(badKey.ok).toBe(false);
    if (!badKey.ok) expect(badKey.status).toBe(401);
    const badSig = guard.authenticate(make({ secret: 'mauvais-secret', nonce: 'nonce_abcdefghijklmnop3' }));
    expect(badSig.ok).toBe(false);
    if (!badSig.ok) expect(badSig.status).toBe(401);
    const stale = guard.authenticate(make({ timestamp: String(clock - 600_000), nonce: 'nonce_abcdefghijklmnop4' }));
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.status).toBe(401);
    const statusText = JSON.stringify(guard.status());
    expect(statusText).not.toContain(API_KEY);
    expect(statusText).not.toContain(HMAC_SECRET);
    expect(statusText).toContain('blk_****');
  });

  it('borne le rate-limit de l API externe par IP', () => {
    let clock = 1_700_000_000_000;
    const guard = new BlacklistApiGuard({ apiKey: API_KEY, hmacSecret: HMAC_SECRET, now: () => clock, maxEntries: 20 });
    const raw = Buffer.from('{}');
    let last = guard.authenticate({ headers: {}, method: 'POST', path: EXTERNAL_PATH, rawBody: raw, ip: '9.9.9.9' });
    for (let i = 1; i < 30; i += 1) {
      const nonce = 'nonce_limit_' + String(i).padStart(8, '0');
      const timestamp = String(clock);
      const signature = signBlacklistRequest({ method: 'POST', path: EXTERNAL_PATH, timestamp, nonce, body: raw, secret: HMAC_SECRET });
      last = guard.authenticate({ headers: { [BLACKLIST_API_HEADERS.key]: API_KEY, [BLACKLIST_API_HEADERS.timestamp]: timestamp, [BLACKLIST_API_HEADERS.nonce]: nonce, [BLACKLIST_API_HEADERS.signature]: signature }, method: 'POST', path: EXTERNAL_PATH, rawBody: raw, ip: '9.9.9.9' });
    }
    expect(last.ok).toBe(true);
    const blocked = guard.authenticate({ headers: {}, method: 'POST', path: EXTERNAL_PATH, rawBody: raw, ip: '9.9.9.9' });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) { expect(blocked.status).toBe(429); expect(blocked.headers?.['Retry-After']).toBeTruthy(); }
  });

  it('rejette les corps trop volumineux et les methodes non POST', async () => {
    const big = await readBlacklistBodyLimited((async function* () { yield Buffer.alloc(33 * 1024); })(), 32 * 1024);
    expect(big.ok).toBe(false);
    if (!big.ok) expect(big.status).toBe(413);
    const guard = new BlacklistApiGuard({ apiKey: API_KEY, hmacSecret: HMAC_SECRET });
    const { service } = makeService();
    const get = await handleBlacklistExternalRequest({ method: 'GET', path: EXTERNAL_PATH, headers: {}, ip: '1.1.1.1', readBody: async () => ({ ok: true, raw: Buffer.from('{}') }) }, { service, guard });
    expect(get.status).toBe(405);
    const noService = await handleBlacklistExternalRequest({ method: 'POST', path: EXTERNAL_PATH, headers: {}, ip: '1.1.1.1', readBody: async () => ({ ok: true, raw: Buffer.from('{}') }) }, { guard });
    expect(noService.status).toBe(503);
  });

  it('active le bot uniquement en opt-in et masque les donnees de sante', async () => {
    const { service } = makeService();
    const sub = parseBlacklistReportSubmission(validSubmission());
    if (!sub.ok) throw new Error('submission invalide');
    const rep = await service.submitReport(sub.input);
    await service.decideReport({ reportId: String(rep.id), decision: 'APPROVE', ttlDays: 30 });
    const health = await service.healthSnapshot();
    expect(health.enabledByDefault).toBe(false);
    expect((health.entries as Record<string, number>).active).toBe(1);
    const raw = JSON.stringify(health);
    expect(raw).not.toContain(TARGET);
    expect(raw).not.toContain('cdn.example.com');
    expect(raw).not.toContain(API_KEY);
    expect(raw).not.toContain(HMAC_SECRET);
    expect(maskTargetId(TARGET)).toBe('****5678');
    expect(maskBlacklistApiKey(API_KEY)).toBe('blk_****');
    const apiStatus = JSON.stringify(blacklistApiStatus({ apiKey: API_KEY, hmacSecret: HMAC_SECRET }));
    expect(apiStatus).toContain('configured');
    expect(apiStatus).not.toContain(API_KEY);
    expect(apiStatus).not.toContain(HMAC_SECRET);
  });

  it('replie le bot en silence quand la blacklist est desactivee ou indisponible', async () => {
    let calls = 0;
    let clock = 1000;
    const disabled = new BlacklistBotGuard(async () => {
      calls += 1;
      return { enabled: false, entries: [{ id: 'bl_1', targetId: TARGET, status: 'ACTIVE', expiresAt: null }], whitelist: [] };
    }, { ttlMs: 100, maxEntries: 2, now: () => clock, register: false });
    expect(await disabled.check({ botId: 'bot1', guildId: GUILD, targetId: TARGET })).toEqual({ blocked: false, reason: 'disabled' });
    expect(calls).toBe(1);
    clock += 150;
    expect(await disabled.check({ botId: 'bot1', guildId: GUILD, targetId: TARGET })).toEqual({ blocked: false, reason: 'disabled' });
    expect(calls).toBe(2);
    const unavailable = new BlacklistBotGuard(async () => { throw new Error('db down'); }, { register: false });
    expect(await unavailable.check({ botId: 'bot1', guildId: GUILD, targetId: TARGET })).toEqual({ blocked: false, reason: 'unavailable' });
  });

  it('cache le resultat bot avec TTL borne et applique whitelist et exemption staff', async () => {
    let calls = 0;
    let clock = 1000;
    const loader = async () => {
      calls += 1;
      return {
        enabled: true,
        entries: [
          { id: 'bl_1', targetId: TARGET, status: 'ACTIVE' as const, expiresAt: null },
          { id: 'bl_2', targetId: OTHER, status: 'ACTIVE' as const, expiresAt: new Date(clock - 1).toISOString() },
        ],
        whitelist: [
          { id: 'wl_1', targetId: TARGET, status: 'ACTIVE' as const, staffExempt: true, expiresAt: null },
          { id: 'wl_2', targetId: OTHER, status: 'ACTIVE' as const, staffExempt: false, expiresAt: null },
        ],
      };
    };
    const guard = new BlacklistBotGuard(loader, { ttlMs: 100, maxEntries: 2, now: () => clock, register: false });
    expect(await guard.check({ botId: 'bot1', guildId: GUILD, targetId: TARGET, isStaff: false })).toMatchObject({ blocked: true, reason: 'blacklisted' });
    expect(await guard.check({ botId: 'bot1', guildId: GUILD, targetId: TARGET, isStaff: true })).toMatchObject({ blocked: false, reason: 'staff_exempt' });
    expect(await guard.check({ botId: 'bot1', guildId: GUILD, targetId: OTHER, isStaff: false })).toMatchObject({ blocked: false, reason: 'whitelisted' });
    expect(calls).toBe(1);
    expect(guard.cache.maxEntries).toBe(2);
    expect(guard.cache.ttlMs).toBe(100);
    clock += 101;
    expect(await guard.check({ botId: 'bot1', guildId: GUILD, targetId: TARGET, isStaff: false })).toMatchObject({ blocked: true, reason: 'blacklisted' });
    expect(calls).toBe(2);
  });

  it('persiste dans module_settings sans migration et gere opt-in, reserve et etat borne', async () => {
    const prismaLike = prisma as unknown as BlacklistPrismaLike;
    const store = createPrismaBlacklistStore(prismaLike);
    let seq = 0;
    const service = new BlacklistService(store, { id: (prefix) => prefix + '_' + String(++seq).padStart(8, '0') });
    const sub = parseBlacklistReportSubmission(validSubmission());
    if (!sub.ok) throw new Error('submission invalide');
    const rep = await service.submitReport(sub.input);
    expect(dbState.settings.has('__blacklist__|state')).toBe(true);
    const missingOptIn = await loadPrismaBlacklistGuardState(prismaLike, 'bot1', GUILD);
    expect(missingOptIn.enabled).toBe(false);
    const dryOptIn = await setBlacklistGuildOptIn(prismaLike, { botId: 'bot1', guildId: GUILD, enabled: true, dryRun: true });
    expect(dryOptIn.ok).toBe(true);
    expect((await loadPrismaBlacklistGuardState(prismaLike, 'bot1', GUILD)).enabled).toBe(false);
    const optIn = await setBlacklistGuildOptIn(prismaLike, { botId: 'bot1', guildId: GUILD, enabled: true });
    expect(optIn.ok).toBe(true);
    await service.decideReport({ reportId: String(rep.id), decision: 'APPROVE', ttlDays: 30 });
    const loaded = await loadPrismaBlacklistGuardState(prismaLike, 'bot1', GUILD);
    expect(loaded.enabled).toBe(true);
    expect(loaded.entries).toHaveLength(1);
    expect(loaded.entries[0]?.targetId).toBe(TARGET);
    expect(Object.keys(loaded.entries[0] ?? {}).sort()).toEqual(['expiresAt', 'id', 'status', 'targetId']);
    const row = dbState.settings.get('__blacklist__|state');
    expect(row?.guildId).toBe('__blacklist__');
    expect(row?.moduleId).toBe('state');
    expect(JSON.stringify(row)).not.toContain(API_KEY);
    expect(JSON.stringify(row)).not.toContain(HMAC_SECRET);
  });

  it('expose les routes externes isolees et le panneau admin avec CSRF', async () => {
    const mem = memoryStore();
    let seq = 0;
    const service = new BlacklistService(mem.store, { id: (prefix) => prefix + '_' + String(++seq).padStart(8, '0') });
    const base = await launch(service);
    const health = await fetch(base + '/health');
    expect(health.status).toBe(200);
    const healthText = await health.text();
    expect(healthText).toContain('enabledByDefault');
    expect(healthText).not.toContain(API_KEY);
    expect(healthText).not.toContain(HMAC_SECRET);

    const body = JSON.stringify(validSubmission());
    const nonce = 'nonce_http_replay_0001';
    const headers = signedHeaders(body, { nonce });
    const submitted = await fetch(base + EXTERNAL_PATH, { method: 'POST', headers: { ...headers, 'x-forwarded-for': '10.1.1.1' }, body });
    expect(submitted.status).toBe(201);
    const submittedText = await submitted.text();
    expect(submittedText).not.toContain(API_KEY);
    expect(submittedText).not.toContain(HMAC_SECRET);
    const submittedJson = JSON.parse(submittedText) as { ok: boolean; report: { id: string; status: string; targetIdMasked: string } };
    expect(submittedJson.ok).toBe(true);
    expect(submittedJson.report.status).toBe('PENDING');
    expect(submittedJson.report.targetIdMasked).toBe('****5678');

    const replay = await fetch(base + EXTERNAL_PATH, { method: 'POST', headers: { ...headers, 'x-forwarded-for': '10.1.1.2' }, body });
    expect(replay.status).toBe(409);
    await replay.text();

    const directBody = JSON.stringify(validSubmission({ status: 'APPROVED' }));
    const directRes = await fetch(base + EXTERNAL_PATH, { method: 'POST', headers: signedHeaders(directBody), body: directBody });
    expect(directRes.status).toBe(403);
    const directJson = await directRes.json() as { code: string };
    expect(directJson.code).toBe('direct_management_forbidden');

    const unknownExternal = await fetch(base + '/api/external/state', { headers: { 'x-admin-token': ADMIN } });
    expect(unknownExternal.status).toBe(404);
    await unknownExternal.text();
    const adminWithoutAuth = await fetch(base + '/api/blacklist/state');
    expect(adminWithoutAuth.status).toBe(401);
    await adminWithoutAuth.text();
    const stateWithoutAuth = await fetch(base + '/api/state');
    expect(stateWithoutAuth.status).toBe(401);
    await stateWithoutAuth.text();

    const login = await fetch(base + '/api/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.1.1.3' },
      body: JSON.stringify({ token: ADMIN }),
    });
    expect(login.status).toBe(200);
    const rawCookies = login.headers.get('set-cookie') ?? '';
    const parts = rawCookies.split(/,\s*(?=nt(?:_csrf)?=)/);
    const nt = parts.find((p) => p.startsWith('nt='));
    const csrfPart = parts.find((p) => p.startsWith('nt_csrf='));
    const sid = nt!.split(';')[0]!.slice(3);
    const csrf = csrfPart!.split(';')[0]!.slice(8);
    const cookie = 'nt=' + sid + '; nt_csrf=' + csrf;

    const adminState = await fetch(base + '/api/blacklist/state', { headers: { cookie } });
    expect(adminState.status).toBe(200);
    const adminJson = await adminState.json() as { reports: Array<{ id: string; status: string }>; entries: unknown[] };
    expect(adminJson.reports[0]?.status).toBe('PENDING');
    expect(adminJson.entries).toHaveLength(0);

    const noCsrf = await fetch(base + '/api/blacklist/reports/' + submittedJson.report.id + '/decision', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ decision: 'APPROVE', dryRun: true }),
    });
    expect(noCsrf.status).toBe(403);
    await noCsrf.text();

    const dryDecision = await fetch(base + '/api/blacklist/reports/' + submittedJson.report.id + '/decision', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie, 'x-csrf-token': csrf },
      body: JSON.stringify({ decision: 'APPROVE', dryRun: true, ttlDays: 7 }),
    });
    expect(dryDecision.status).toBe(200);
    const dryJson = await dryDecision.json() as { dryRun: boolean; wouldCreateEntry: boolean };
    expect(dryJson.dryRun).toBe(true);
    expect(dryJson.wouldCreateEntry).toBe(true);
    const afterDry = await (await fetch(base + '/api/blacklist/state', { headers: { cookie } })).json() as { reports: Array<{ status: string }>; entries: unknown[] };
    expect(afterDry.reports[0]?.status).toBe('PENDING');
    expect(afterDry.entries).toHaveLength(0);

    const approve = await fetch(base + '/api/blacklist/reports/' + submittedJson.report.id + '/decision', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie, 'x-csrf-token': csrf },
      body: JSON.stringify({ decision: 'APPROVE', ttlDays: 7 }),
    });
    expect(approve.status).toBe(200);
    const approvedJson = await approve.json() as { action: string; entry: { id: string; status: string } };
    expect(approvedJson.action).toBe('REPORT_APPROVED_ENTRY_CREATED');
    expect(approvedJson.entry.status).toBe('ACTIVE');

    const revoke = await fetch(base + '/api/blacklist/entries/' + approvedJson.entry.id + '/revoke', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie, 'x-csrf-token': csrf },
      body: JSON.stringify({ reason: 'verification terminee' }),
    });
    expect(revoke.status).toBe(200);
    await revoke.text();

    const optIn = await fetch(base + '/api/blacklist/opt-in', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie, 'x-csrf-token': csrf },
      body: JSON.stringify({ botId: 'bot1', guildId: GUILD, enabled: true }),
    });
    expect(optIn.status).toBe(200);
    const optInJson = await optIn.json() as { ok: boolean; enabled: boolean; moduleId: string };
    expect(optInJson.ok).toBe(true);
    expect(optInJson.enabled).toBe(true);
    expect(optInJson.moduleId).toBe('bot1:blacklist');
  });

  it('publie 0.3.22, documente la separation et garde slash et migrations', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const root = process.cwd();
    const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
    expect(VERSION).toBe(CHANGELOG[0]?.version);
    expect(CHANGELOG.some((entry) => entry.version === '0.3.22')).toBe(true);
    expect(CHANGELOG.some((entry) => entry.version === '0.3.21')).toBe(true);
    const doc = read('docs/v2-86-blacklist-anti-raideurs.md');
    expect(doc).toContain('PENDING');
    expect(doc).toContain('enabledByDefault: false');
    expect(doc).toContain('435 / 223 / 23');
    const migrations = fs.readdirSync(path.join(root, 'packages/database/prisma/migrations'), { withFileTypes: true }).filter((entry) => entry.isDirectory());
    expect(migrations).toHaveLength(25);
    const pkg = read('apps/bot/package.json');
    expect(pkg).toContain('"version"');
  });
});
