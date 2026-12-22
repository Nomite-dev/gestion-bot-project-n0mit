import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  PILOTAGE_LIMITS,
  PilotageAuditTrail,
  authorizePilotageAction,
  authorizePilotageKey,
  buildPilotageAuditList,
  buildPilotageAuditReport,
  fingerprintAccessKey,
  resolvePilotageActor,
  type AccessKeyRecord,
} from '@nomite/core';
import { BoundedCache, cacheHealthReport, resetCacheRegistryForTests } from './cache-policy';
import { ModuleHealthMonitor } from './module-health';
import { buildServerHealthSummary, formatServerHealthForPanel, healthSummaryFields } from './server-summary';
import { CHANGELOG, VERSION } from './changelog';
import { REGISTRY, SLASH_JSON } from './commands';
import { planSlashSync } from './slash-sync';

const ROOT = process.cwd();
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');
const rappelPayload = {
  name: 'rappel',
  description: 'Creer, lister ou annuler un rappel personnel borne.',
  options: [{ type: 3, name: 'action', description: 'Action', required: true, choices: [{ name: 'Creer', value: 'creer' }] }],
};
const autresModules = Array.from({ length: 19 }, (_, i) => ({ name: 'module-neutre-' + String(i + 1).padStart(2, '0'), description: 'Commande de module existante' }));
const plan = planSlashSync({ moduleCommands: [rappelPayload, ...autresModules], botCommands: SLASH_JSON });

beforeEach(() => resetCacheRegistryForTests());
afterEach(() => resetCacheRegistryForTests());

describe('V2-81 - contrat de pilotage unifie et auditabilite', () => {
  it('agrege moduleHealth, cacheHealth et le statut de configuration par module', () => {
    const monitor = new ModuleHealthMonitor({ maxModules: 8, windowMs: 1000 });
    monitor.track('accueil');
    monitor.track('journal');
    monitor.recordExecution('accueil', 25, 1000);
    monitor.recordFault('journal', 1000);
    const moduleHealth = monitor.snapshot(1000, ['journal']);
    const cache = new BoundedCache<string>({ name: 'test.pilotage', ttlMs: 10_000, maxEntries: 4, now: () => 1000, register: true });
    cache.set('a', 'A', 1000);
    cache.set('b', 'B', 1000);
    const audit = new PilotageAuditTrail({ now: () => 1000 });
    audit.record({ actorId: 'u1', actorRole: 'owner', action: 'client.command.couper-module', guildId: 'g1', outcome: 'succeeded', detail: 'Administration' });
    const report = buildPilotageAuditReport({
      moduleHealth,
      cacheHealth: cacheHealthReport(1000),
      modules: [{ id: 'accueil', version: '1.0.0', cut: false }, { id: 'journal', version: '1.0.0', cut: true }],
      configuration: [
        { id: 'accueil', enabled: true, requiredItems: 3, configuredItems: 3 },
        { id: 'journal', enabled: false, cut: true, requiredItems: 1, configuredItems: 0 },
        { id: 'tickets', enabled: true, requiredItems: 2, configuredItems: 1 },
        { id: 'niveaux', enabled: true, requiredItems: 2, configuredItems: 0 },
      ],
      audit: audit.summary(),
      version: '0.3.17',
      revision: 'abc123',
      generatedAt: 1000,
    });
    expect(report.status).toBe('degraded');
    expect(report.ok).toBe(false);
    expect(report.totals).toMatchObject({ modules: 4, configured: 1, partial: 1, unconfigured: 1, disabled: 1, cut: 1 });
    expect(report.modules.find((mod) => mod.id === 'accueil')).toMatchObject({ version: '1.0.0', configStatus: 'configured', healthStatus: 'ok', executions: 1 });
    expect(report.modules.find((mod) => mod.id === 'journal')).toMatchObject({ cut: true, configStatus: 'disabled', healthStatus: 'cut' });
    expect(report.modules.find((mod) => mod.id === 'tickets')?.configStatus).toBe('partial');
    expect(report.modules.find((mod) => mod.id === 'niveaux')?.configStatus).toBe('unconfigured');
    expect(report.cacheHealth.caches).toBe(1);
    expect(report.cacheHealth.top[0]).toMatchObject({ name: 'test.pilotage', entries: 2, maxEntries: 4 });
    expect(report.audit).toMatchObject({ tracked: 1, denied: 0 });
  });

  it('borne strictement modules, caches, alertes, textes, compteurs et audit', () => {
    const manyModules = Array.from({ length: 200 }, (_, i) => ({ id: 'module-' + i + '-' + 'x'.repeat(200), version: 'v'.repeat(200), executions: Number.MAX_SAFE_INTEGER, faults: Number.MAX_SAFE_INTEGER }));
    const manyAlerts = Array.from({ length: 100 }, (_, i) => 'alerte ' + i + ' ' + 'y'.repeat(300));
    const report = buildPilotageAuditReport({
      moduleHealth: { ok: true, status: 'ok', modules: manyModules, alerts: manyAlerts, totals: { modules: 999 } },
      cacheHealth: {
        ok: true,
        caches: 200,
        totals: { entries: Number.MAX_SAFE_INTEGER, maxEntries: Number.MAX_SAFE_INTEGER, hits: Number.MAX_SAFE_INTEGER, misses: Number.MAX_SAFE_INTEGER, evictions: Number.MAX_SAFE_INTEGER },
        items: Array.from({ length: 100 }, (_, i) => ({ name: 'cache-' + i, entries: 1, maxEntries: 2, utilization: 50 })),
      },
      configuration: Array.from({ length: 200 }, (_, i) => ({ id: 'config-' + i, enabled: true, configured: true })),
      version: 'v'.repeat(200),
      revision: 'r'.repeat(200),
    });
    expect(report.modules.length).toBeLessThanOrEqual(PILOTAGE_LIMITS.maxModules);
    expect(report.cacheHealth.top.length).toBeLessThanOrEqual(PILOTAGE_LIMITS.maxCaches);
    expect(report.alerts.length).toBeLessThanOrEqual(PILOTAGE_LIMITS.maxAlerts);
    expect(report.moduleHealth.alerts.length).toBeLessThanOrEqual(PILOTAGE_LIMITS.maxAlerts);
    for (const alert of report.alerts) expect(alert.length).toBeLessThanOrEqual(PILOTAGE_LIMITS.maxText);
    for (const mod of report.modules) {
      expect(mod.id.length).toBeLessThanOrEqual(PILOTAGE_LIMITS.maxId);
      expect(mod.executions).toBeLessThanOrEqual(PILOTAGE_LIMITS.maxCounter);
      expect(mod.faultsRecent).toBeLessThanOrEqual(PILOTAGE_LIMITS.maxCounter);
    }
    expect(report.version?.length).toBeLessThanOrEqual(40);
    expect(report.revision?.length).toBeLessThanOrEqual(64);
    expect(report.cacheHealth.entries).toBeLessThanOrEqual(PILOTAGE_LIMITS.maxCounter);
    const trail = new PilotageAuditTrail({ maxEntries: 3, now: () => 1000 });
    for (let i = 0; i < 10; i += 1) trail.record({ actorId: 'u' + i, action: 'client.command.test', detail: 'd'.repeat(300), metadata: { ['k' + i]: i } });
    expect(trail.summary().tracked).toBe(3);
    expect(trail.list(50)).toHaveLength(3);
    const list = buildPilotageAuditList(Array.from({ length: 2000 }, (_, i) => ({ actorId: 'u' + i, action: 'client.command.test', at: 1000 + i, detail: 'd'.repeat(300), metadata: { a: 1, b: 2, c: 3, d: 4, e: 5, f: 6, g: 7, h: 8, i: 9, j: 10, k: 11, l: 12, m: 13, n: 14 } })), 500);
    expect(list.length).toBeLessThanOrEqual(PILOTAGE_LIMITS.maxAuditRead);
    for (const entry of list) {
      expect((entry.detail ?? '').length).toBeLessThanOrEqual(PILOTAGE_LIMITS.maxText);
      expect(Object.keys(entry.metadata).length).toBeLessThanOrEqual(PILOTAGE_LIMITS.maxMetadataKeys);
    }
  });

  it('masque les secrets dans le rapport, les alertes, les identifiants et les metadonnees audit', () => {
    const trail = new PilotageAuditTrail({ now: () => 1000 });
    const entry = trail.record({
      actorId: 'vhp_SECRET_ACTOR',
      action: 'client.command.token=SECRET_ACTION',
      target: 'token=SECRET_TARGET',
      guildId: 'g1',
      detail: 'Bearer SECRET_DETAIL',
      metadata: { token: 'SECRET_TOKEN', nested: { password: 'SECRET_PASSWORD', visible: 'ok' }, list: [{ secretValue: 'SECRET_LIST' }] },
    });
    const serialized = JSON.stringify({ entry, report: buildPilotageAuditReport({
      moduleHealth: { ok: true, status: 'ok', modules: [{ id: 'vhp_SECRET_MODULE', status: 'ok', cut: false }], alerts: ['Bearer SECRET_ALERT token=SECRET_ALERT2'] },
      cacheHealth: { ok: true, caches: 1, totals: { entries: 1, maxEntries: 2 }, items: [{ name: 'vhp_SECRET_CACHE', entries: 1, maxEntries: 2 }] },
      configuration: [{ id: 'vhp_SECRET_CONFIG', enabled: true, configured: true, version: 'token=SECRET_VERSION' }],
      audit: trail.summary(),
    }) });
    for (const secret of ['SECRET_ACTOR', 'SECRET_ACTION', 'SECRET_TARGET', 'SECRET_DETAIL', 'SECRET_TOKEN', 'SECRET_PASSWORD', 'SECRET_LIST', 'SECRET_MODULE', 'SECRET_ALERT', 'SECRET_ALERT2', 'SECRET_CACHE', 'SECRET_CONFIG', 'SECRET_VERSION']) {
      expect(serialized).not.toContain(secret);
    }
    expect(entry.metadata).toMatchObject({ token: expect.stringContaining('masqu'), nested: { visible: 'ok' } });
    const report = buildPilotageAuditReport({
      moduleHealth: { ok: true, status: 'ok', modules: [{ id: 'vhp_SECRET_MODULE', status: 'ok', cut: false }] },
      cacheHealth: { ok: true, caches: 1, totals: { entries: 1, maxEntries: 2 }, items: [{ name: 'vhp_SECRET_CACHE', entries: 1, maxEntries: 2 }] },
      configuration: [{ id: 'vhp_SECRET_CONFIG', enabled: true, configured: true }],
    });
    expect(report.modules.some((mod) => mod.id === 'module-masque')).toBe(true);
    expect(report.cacheHealth.top[0]?.name).toBe('cache-masque');
  });

  it('valide les roles, les permissions et les cles manager avec refus 401/403', () => {
    const owner = resolvePilotageActor({ userId: 'u-owner', guildOwnerId: 'u-owner' });
    expect(owner).toMatchObject({ role: 'owner', via: 'discord' });
    expect(authorizePilotageAction(owner, 'pilotage.config.update').status).toBe(200);
    const admin = resolvePilotageActor({ userId: 'u-admin', hasManageGuild: true });
    expect(admin.role).toBe('admin');
    expect(authorizePilotageAction(admin, 'pilotage.audit.read').ok).toBe(true);
    const viewer = resolvePilotageActor({ userId: 'u-view', roleHint: 'viewer' });
    expect(viewer.role).toBe('viewer');
    expect(authorizePilotageAction(viewer, 'pilotage.read').ok).toBe(true);
    expect(authorizePilotageAction(viewer, 'pilotage.audit.read')).toMatchObject({ ok: false, status: 403, reason: 'permission manquante' });
    const anonymous = resolvePilotageActor({});
    expect(anonymous.role).toBe('anonymous');
    expect(authorizePilotageAction(anonymous, 'pilotage.read').status).toBe(401);
    expect(resolvePilotageActor({ panelAdmin: true }).role).toBe('owner');
    expect(resolvePilotageActor({ scopes: ['audit.read'] })).toMatchObject({ role: 'moderator', via: 'panel' });
    expect(resolvePilotageActor({ scopes: ['modules.manage'] }).role).toBe('admin');
    const record: AccessKeyRecord = {
      id: 'ops-1',
      fingerprint: fingerprintAccessKey('ops-secret-key'),
      scopes: ['audit.read', 'modules.manage'],
      createdAt: '2026-01-01T00:00:00.000Z',
      expiresAt: null,
      revokedAt: null,
    };
    const records = [record];
    expect(authorizePilotageKey(records, '', 'pilotage.read', 1000)).toMatchObject({ ok: false, status: 401 });
    expect(authorizePilotageKey(records, 'mauvaise-cle', 'pilotage.read', 1000)).toMatchObject({ ok: false, status: 401 });
    expect(authorizePilotageKey(records, 'ops-secret-key', 'pilotage.read', 1000)).toMatchObject({ ok: true, status: 200 });
    const forbidden = authorizePilotageKey(records, 'ops-secret-key', 'pilotage.config.update', 1000);
    expect(forbidden).toMatchObject({ ok: false, status: 403, reason: 'permission manquante' });
    expect(forbidden.missing).toContain('pilotage.config.update');
    const revoked = { ...record, id: 'rev-1', revokedAt: '2026-01-02T00:00:00.000Z', revokedReason: 'test' };
    expect(authorizePilotageKey([revoked], 'ops-secret-key', 'pilotage.read', 3000)).toMatchObject({ ok: false, status: 401 });
  });

  it('se replie proprement en cas de source absente, invalide ou en erreur', () => {
    const throwing = buildPilotageAuditReport({
      moduleHealth: () => { throw new Error('boom module'); },
      cacheHealth: () => { throw new Error('boom cache'); },
      configuration: () => { throw new Error('boom config'); },
      version: '0.3.17',
    });
    expect(throwing.ok).toBe(false);
    expect(throwing.status).toBe('degraded');
    expect(throwing.modules).toEqual([]);
    expect(throwing.unavailable).toEqual(expect.arrayContaining(['moduleHealth', 'cacheHealth', 'configuration']));
    expect(JSON.stringify(throwing)).not.toContain('boom');
    expect(throwing.alerts.length).toBeLessThanOrEqual(PILOTAGE_LIMITS.maxAlerts);
    const malformed = buildPilotageAuditReport(null as never);
    expect(malformed).toMatchObject({ ok: false, status: 'degraded' });
    expect(malformed.modules).toEqual([]);
    expect(buildPilotageAuditList(null)).toEqual([]);
    expect(new PilotageAuditTrail({ maxEntries: 0 }).summary().tracked).toBe(0);
  });

  it('expose la synthese pilotage au resume panneau et aux commandes', () => {
    const report = buildPilotageAuditReport({
      moduleHealth: { ok: true, status: 'ok', modules: [{ id: 'accueil', status: 'ok', cut: false }], totals: { modules: 1 } },
      cacheHealth: { ok: true, caches: 2, totals: { entries: 3, maxEntries: 10 }, items: [] },
      configuration: [{ id: 'accueil', enabled: true, configured: true }],
      audit: { tracked: 2, denied: 1, lastAt: '2026-12-22T10:00:00.000Z' },
    });
    const summary = buildServerHealthSummary({ ok: true, status: 'ok', guilds: 1, pingMs: 12, modules: [{ id: 'accueil', version: '1.0.0', cut: false }], pilotage: report });
    expect(summary.pilotage).toMatchObject({ ok: true, status: 'ok', modules: 1, configured: 1, caches: 2, auditTracked: 2 });
    expect(healthSummaryFields(summary).find((field) => field.name === 'Pilotage')?.value).toContain('modules 1/1');
    expect(formatServerHealthForPanel(summary).pilotage).toMatchObject({ caches: 2 });
    expect(read('apps/bot/src/http.ts')).toContain('pilotage?: unknown;');
    expect(read('apps/bot/src/http.ts')).toContain("path === '/api/pilotage/audit'");
    expect(read('apps/bot/src/index.ts')).toContain('buildPilotageAuditReport');
    expect(read('apps/bot/src/bots.ts')).toContain('PilotageAuditTrail');
    expect(read('apps/web/src/lib/manager-client.ts')).toContain('pilotage?: unknown;');
    expect(read('apps/web/src/lib/pilotage-audit.ts')).toContain('buildPilotageAuditView');
  });

  it('publie 0.3.17, documente la livraison et garde les compteurs et migrations', () => {
    expect(VERSION).toBe(CHANGELOG[0]?.version);
    expect(CHANGELOG.some((entry) => entry.version === '0.3.17')).toBe(true);
    expect(read('apps/bot/src/changelog.ts')).toContain("version: '0.3.17'");
    expect(CHANGELOG.some((entry) => entry.version === '0.3.16')).toBe(true);
    expect(CHANGELOG.some((entry) => entry.version === '0.3.15')).toBe(true);
    const note = read('docs/v2-81-pilotage-audit.md');
    expect(note).toContain('V2-81');
    expect(note).toContain('435 / 223 / 23');
    expect(note).toContain('25 migrations');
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
