import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@nomite/database', () => ({
  prisma: new Proxy({}, { get: () => ({ findMany: vi.fn(async () => []), findUnique: vi.fn(async () => null), findFirst: vi.fn(async () => null), create: vi.fn(async () => ({})), upsert: vi.fn(async () => ({})), update: vi.fn(async () => ({})), delete: vi.fn(async () => true), deleteMany: vi.fn(async () => ({ count: 0 })), count: vi.fn(async () => 0) }) }),
  sanctionEvents: { on: () => {} },
}));

import { buildServerHandoverReport, handleServerHandoverRequest, HANDOVER_CRITICAL_PERMISSIONS, type ServerDiscordFacts, type ServerHandoverPrismaLike, type ServerHandoverRuntime } from '../src/server-handover';
import {
  buildHandoverDiagnosticsExport,
  HANDOVER_EXPORT_ITEMS_MAX,
  HANDOVER_EXPORT_JSON_MAX,
  HANDOVER_EXPORT_MARKDOWN_MAX,
  normalizeHandoverExportFormat,
  renderHandoverDiagnosticsJson,
  renderHandoverDiagnosticsMarkdown,
} from '../src/diagnostics-export';
import {
  AUDIT_FILTER_ACTION_MAX,
  AUDIT_FILTER_LIMIT_MAX,
  AUDIT_FILTER_SEARCH_MAX,
  filterAuditEntries,
  normalizeAuditFilters,
} from '../src/audit-filter';
import { documentedSlashDiagnostic } from '../src/slash-report';
import { CHANGELOG, VERSION } from '../src/changelog';
import { REGISTRY, SLASH_JSON } from '../src/commands';
import { planSlashSync } from '../src/slash-sync';

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');
const ALL_PERMISSIONS = HANDOVER_CRITICAL_PERMISSIONS.map((p) => p.flag);
const SECRET_RE = /sk_live_[A-Za-z0-9]{6,}|gsk_[A-Za-z0-9]{6,}|Bearer\s+[A-Za-z0-9._-]{10,}|postgres:\/\/[^\s]+|NT-[0-9A-F]{4}(?:-[0-9A-F]{4}){3}|apiKeyEncrypted|encryptedApiKey/i;

function facts(overrides: Partial<ServerDiscordFacts> = {}): ServerDiscordFacts {
  return {
    botId: 'bot-1', botName: 'Bot test', guildId: '123456789012345678', guildName: 'Serveur test', memberCount: 42,
    permissions: [...ALL_PERMISSIONS], administrator: false, highestRolePosition: 8, highestRoleName: 'Bot test', highestRoleId: 'role-bot',
    roles: [
      { id: 'role-everyone', name: '@everyone', position: 0, managed: false, everyone: true },
      { id: 'role-bot', name: 'Bot test', position: 8, managed: false, everyone: false },
    ],
    channels: [
      { id: '111111111111111111', name: 'journaux', type: 0, parentId: null },
      { id: '222222222222222222', name: 'tickets', type: 0, parentId: null },
    ],
    ...overrides,
  };
}

const NOW = Date.UTC(2026, 11, 23, 9, 0, 0);
const REPORT = buildServerHandoverReport({
  discord: facts(),
  logChannelId: '111111111111111111',
  ticketChannelId: '222222222222222222',
  ticketCategoryId: null,
  blacklist: { available: true, enabled: true, entries: 3 },
  ai: { enabled: true, configured: true, provider: 'groq', model: 'llama-3.1-8b-instant', active: true },
}, NOW);

const MODULES = {
  ok: true,
  status: 'ok',
  totals: { modules: 21, cut: 0, faultsRecent: 0 },
  modules: [{ id: 'moderation', status: 'ok', cut: false, executions: 12, faultsRecent: 0 }],
  alerts: [],
};

const API_KEYS = {
  ok: true,
  ai: { configured: true, keyMasked: '****abcd', provider: 'groq', active: true, updatedAt: '2026-12-20T10:00:00.000Z', apiKeyEncrypted: 'enc:secret', hygiene: { status: 'ok', ageDays: 3, updatedAt: '2026-12-20T10:00:00.000Z', expiresAt: '2027-06-18T10:00:00.000Z', message: 'cle recente' } },
  blacklist: { configured: true, keyMasked: '****wxyz', updatedAt: '2026-12-18T10:00:00.000Z', hygiene: { status: 'warn', ageDays: 95, updatedAt: '2026-12-18T10:00:00.000Z', expiresAt: null, message: 'rotation conseillee' } },
  lastTests: { ai: { at: '2026-12-22T11:00:00.000Z', ok: true, summary: 'test ok' }, blacklist: null },
};

const EXTENSIONS = [
  { id: 'tickets', name: 'Tickets', status: 'installed_default', protected: true, installed: true, active: true, unavailable: false, health: { status: 'ok', label: 'Pret' }, commands: ['ticket'], quotaExempt: false },
  { id: 'sondages', name: 'Sondages', status: 'installed', protected: false, installed: true, active: true, unavailable: false, health: { status: 'ok', label: 'Pret' }, commands: ['sondage'], quotaExempt: false },
];

function routeInput(overrides: Record<string, unknown> = {}) {
  return {
    method: 'POST',
    path: '/api/admin/handover/export',
    body: { botId: 'bot-1', guildId: '123456789012345678', format: 'json' },
    session: true,
    csrf: true,
    runtime: {
      serverFactsOf: () => facts(),
      slashDiagnostic: () => documentedSlashDiagnostic(),
      moduleHealthReport: () => MODULES,
    } as ServerHandoverRuntime,
    diagnostics: {
      apiKeys: () => API_KEYS,
      extensions: () => EXTENSIONS,
    },
    prisma: {} as ServerHandoverPrismaLike,
    now: () => NOW,
    ...overrides,
  };
}

describe('V2-102 export borne des diagnostics', () => {
  it('exporte JSON sans secret, avec slash, sante modules, cles masquees et extensions', () => {
    const bundle = buildHandoverDiagnosticsExport(REPORT, {
      slash: documentedSlashDiagnostic(),
      modules: MODULES,
      apiKeys: API_KEYS,
      extensions: EXTENSIONS,
    }, NOW);
    expect(bundle.ok).toBe(true);
    expect(bundle.partial).toBe(false);
    const jsonText = renderHandoverDiagnosticsJson(bundle);
    expect(jsonText.length).toBeLessThanOrEqual(HANDOVER_EXPORT_JSON_MAX);
    const parsed = JSON.parse(jsonText);
    expect(parsed.slash.counts.available).toBe(435);
    expect(parsed.slash.counts.unique).toBe(223);
    expect(parsed.slash.counts.ignored).toBe(23);
    expect(parsed.modules.total).toBe(21);
    expect(parsed.modules.active).toBe(21);
    expect(parsed.apiKeys.ai.keyMasked).toBe('****abcd');
    expect(parsed.apiKeys.blacklist.keyMasked).toBe('****wxyz');
    expect(parsed.apiKeys.ai.keyMasked).toBe('****abcd');
    expect(parsed.extensions.count).toBe(2);
    expect(parsed.extensions.items[0]).toMatchObject({ id: 'tickets', active: true, protected: true });
    expect(jsonText).not.toMatch(SECRET_RE);
  });

  it('produit un Markdown borne, lisible et sans secret', () => {
    const manyExtensions = Array.from({ length: 80 }, (_, i) => ({
      id: 'extension-' + i,
      name: 'Extension tres longue '.repeat(5) + i,
      status: 'installed', installed: true, active: i % 2 === 0, unavailable: false, protected: false,
      health: { status: 'ok', label: 'Pret' }, commands: ['cmd' + i], quotaExempt: false,
    }));
    const bundle = buildHandoverDiagnosticsExport(REPORT, {
      slash: documentedSlashDiagnostic(), modules: MODULES, apiKeys: API_KEYS, extensions: manyExtensions,
    }, NOW);
    expect((bundle.extensions.items as unknown[]).length).toBe(HANDOVER_EXPORT_ITEMS_MAX);
    expect(bundle.extensions.listTruncated).toBe(true);
    const md = renderHandoverDiagnosticsMarkdown(bundle);
    expect(md.length).toBeLessThanOrEqual(HANDOVER_EXPORT_MARKDOWN_MAX);
    expect(md).toContain('# Rapport de passation et diagnostics');
    expect(md).toContain('## Commandes slash');
    expect(md).toContain('435 disponibles');
    expect(md).toContain('23 ignorees');
    expect(md).toContain('## Sante des modules');
    expect(md).toContain('21/21 actifs');
    expect(md).toContain('## Cles API (statuts masques)');
    expect(md).toContain('****abcd');
    expect(md).not.toContain('sk_live_secret');
    expect(md).not.toMatch(SECRET_RE);
  });

  it('offre un repli propre quand des sources sont indisponibles', () => {
    const bundle = buildHandoverDiagnosticsExport(REPORT, {}, NOW);
    expect(bundle.partial).toBe(true);
    expect(bundle.unavailable).toEqual(['slash', 'modules', 'apiKeys', 'extensions']);
    expect(bundle.sources.slash).toBe('documented-snapshot');
    expect(bundle.slash.counts).toMatchObject({ available: 435, unique: 223, ignored: 23 });
    const md = renderHandoverDiagnosticsMarkdown(bundle);
    expect(md).toContain('PARTIEL - source indisponible');
    expect(md).toContain('indisponible');
    const parsed = JSON.parse(renderHandoverDiagnosticsJson(bundle));
    expect(parsed.partial).toBe(true);
    expect(parsed.apiKeys.status).toBe('indisponible');
  });

  it('allege le JSON avant troncature si le volume depasse la borne', () => {
    const modules = Array.from({ length: 80 }, (_, i) => ({ id: 'module-' + i, status: 'ok', cut: false, executions: 1, faultsRecent: 0 }));
    const extensions = Array.from({ length: 80 }, (_, i) => ({ id: 'ext-' + i, name: 'Extension '.repeat(20), status: 'installed', installed: true, active: true, health: { status: 'ok', label: 'Pret' }, commands: ['a', 'b', 'c'] }));
    const bundle = buildHandoverDiagnosticsExport(REPORT, { slash: documentedSlashDiagnostic(), modules: { ...MODULES, modules }, apiKeys: API_KEYS, extensions }, NOW);
    const jsonText = renderHandoverDiagnosticsJson(bundle);
    expect(jsonText.length).toBeLessThanOrEqual(HANDOVER_EXPORT_JSON_MAX);
    const parsed = JSON.parse(jsonText);
    expect(parsed.partial).toBe(true);
    expect(parsed.extensions.listTruncated).toBe(true);
  });

  it('normalise les formats et exige session + CSRF sur la route export', async () => {
    expect(normalizeHandoverExportFormat('MD')).toBe('markdown');
    expect(normalizeHandoverExportFormat(' JSON ')).toBe('json');
    expect(normalizeHandoverExportFormat('exe')).toBe('txt');
    const noSession = await handleServerHandoverRequest(routeInput({ session: false }) as never);
    expect(noSession?.status).toBe(403);
    const noCsrf = await handleServerHandoverRequest(routeInput({ csrf: false }) as never);
    expect(noCsrf?.status).toBe(403);
    const ok = await handleServerHandoverRequest(routeInput() as never);
    expect(ok?.status).toBe(200);
    expect(ok?.body).toMatchObject({ ok: true, format: 'json', mime: 'application/json' });
    expect(String(ok?.body.filename)).toMatch(/^passation-123456789012345678-2026-12-23\.json$/);
    const parsed = JSON.parse(String(ok?.body.text));
    expect(parsed.apiKeys.ai.keyMasked).toBe('****abcd');
    expect(String(ok?.body.text)).not.toMatch(SECRET_RE);
    const md = await handleServerHandoverRequest(routeInput({ body: { botId: 'bot-1', guildId: '123456789012345678', format: 'markdown' } }) as never);
    expect(md?.status).toBe(200);
    expect(md?.body).toMatchObject({ ok: true, format: 'markdown', mime: 'text/markdown' });
    expect(String(md?.body.filename)).toMatch(/\.md$/);
    expect(String(md?.body.text)).toContain('## Commandes slash');
  });

  it('reste disponible avec repli si un fournisseur de diagnostic echoue', async () => {
    const out = await handleServerHandoverRequest(routeInput({
      runtime: {
        serverFactsOf: () => facts(),
        slashDiagnostic: () => documentedSlashDiagnostic(),
        moduleHealthReport: () => { throw new Error('health down'); },
      } as ServerHandoverRuntime,
      diagnostics: { apiKeys: () => { throw new Error('vault down'); }, extensions: () => EXTENSIONS },
    }) as never);
    expect(out?.status).toBe(200);
    const parsed = JSON.parse(String(out?.body.text));
    expect(parsed.partial).toBe(true);
    expect(parsed.unavailable).toContain('modules');
    expect(parsed.unavailable).toContain('apiKeys');
    expect(String(out?.body.text)).not.toMatch(SECRET_RE);
  });
});

describe('V2-102 filtre audit admin', () => {
  const entries = [
    { id: '1', at: '2026-12-23T08:00:00.000Z', action: 'client.command.rappel', target: 'rappel', outcome: 'succeeded', detail: 'creation rappel', actorId: 'user-1', guildId: 'g1' },
    { id: '2', at: '2026-12-23T08:01:00.000Z', action: 'extension.lifecycle.toggle', target: 'sondages', outcome: 'denied', detail: 'extension protegee', actorId: 'admin-1', guildId: 'g1' },
    { id: '3', at: '2026-12-23T08:02:00.000Z', action: 'api.key.rotate', target: 'ai', outcome: 'error', detail: 'rotation refusee', actorId: 'admin-1', guildId: 'g1' },
    { id: '4', at: '2026-12-23T08:03:00.000Z', action: 'module.toggle', target: 'moderation', outcome: 'info', detail: 'etat change', actorId: 'admin-2', guildId: 'g1' },
  ];

  it('normalise et borne action, statut, recherche et limite', () => {
    expect(normalizeAuditFilters({ action: 'X'.repeat(120), status: 'success', q: 'Y'.repeat(200), limit: 999 })).toEqual({
      action: 'x'.repeat(AUDIT_FILTER_ACTION_MAX),
      status: 'succeeded',
      q: 'y'.repeat(AUDIT_FILTER_SEARCH_MAX),
      limit: AUDIT_FILTER_LIMIT_MAX,
    });
    expect(normalizeAuditFilters({ status: 'error', limit: 0 })).toMatchObject({ status: 'failed', limit: 1 });
    expect(normalizeAuditFilters({ status: 'refused', limit: 'abc' })).toMatchObject({ status: 'denied', limit: 20 });
  });

  it('filtre par action, statut et recherche sans exposer de secret', () => {
    const denied = filterAuditEntries(entries, { status: 'denied' });
    expect(denied.entries).toHaveLength(1);
    expect(denied.entries[0].action).toBe('extension.lifecycle.toggle');
    expect(denied.matched).toBe(1);
    expect(denied.total).toBe(4);
    const action = filterAuditEntries(entries, { action: 'API.KEY' });
    expect(action.entries.map((e) => e.id)).toEqual(['3']);
    const search = filterAuditEntries(entries, { q: 'ADMIN-2' });
    expect(search.entries.map((e) => e.id)).toEqual(['4']);
    const failed = filterAuditEntries(entries, { status: 'failed', action: 'key', q: 'rotation' });
    expect(failed.entries.map((e) => e.id)).toEqual(['3']);
    expect(JSON.stringify(filterAuditEntries(entries, { limit: 2 }))).not.toMatch(SECRET_RE);
    expect(filterAuditEntries(entries, { limit: 2 }).entries).toHaveLength(2);
  });

  it('filtre l audit sans casser les invariants et sans nouvelle migration', () => {
    expect(VERSION).toBe('0.6.0');
    expect(VERSION).toBe(CHANGELOG[0]?.version);
    const rappelPayload = { name: 'rappel', description: 'Creer, lister ou annuler un rappel personnel borne.', options: [{ type: 3, name: 'action', description: 'Action', required: true, choices: [{ name: 'Creer', value: 'creer' }] }] };
    const autresModules = Array.from({ length: 19 }, (_, i) => ({ name: 'module-neutre-' + String(i + 1).padStart(2, '0'), description: 'Commande de module existante' }));
    const plan = planSlashSync({ moduleCommands: [rappelPayload, ...autresModules], botCommands: SLASH_JSON });
    expect(REGISTRY.all()).toHaveLength(415);
    expect(SLASH_JSON).toHaveLength(415);
    expect(plan.counts.available).toBe(435);
    expect(plan.counts.unique).toBe(223);
    expect(plan.counts.skipped).toBe(23);
    const migrations = readdirSync(join(ROOT, 'packages/database/prisma/migrations'), { withFileTypes: true }).filter((entry) => entry.isDirectory() && readFileSync(join(ROOT, 'packages/database/prisma/migrations', entry.name, 'migration.sql'), 'utf8').length > 0).length;
    expect(migrations).toBe(25);
    expect(read('apps/bot/src/http.ts')).toContain('filterAuditEntries');
    expect(read('apps/bot/src/http.ts')).toContain('filters: filtered.filters');
    expect(read('apps/bot/src/http.ts')).toContain('AUDIT_FILTER_PANEL_JS');
    expect(read('apps/bot/src/server-handover.ts')).toContain('renderHandoverDiagnosticsJson');
    expect(read('apps/bot/src/server-handover.ts')).toContain('renderHandoverDiagnosticsMarkdown');
    expect(read('apps/bot/src/handover-panel.ts')).toContain('hoExportFormat');
    expect(read('apps/bot/src/handover-panel.ts')).toContain("hoExportFormat(\\'json\\')");
    expect(read('apps/bot/src/handover-panel.ts')).toContain("hoExportFormat(\\'markdown\\')");
    expect(read('apps/bot/src/audit-panel.ts')).toContain('aud_status');
    expect(read('apps/bot/src/audit-panel.ts')).toContain('aud_q');
    expect(read('apps/bot/src/audit-panel.ts')).toContain('/api/pilotage/audit');
  });
});
