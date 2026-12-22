import { describe, expect, it } from 'vitest';
import { buildPilotageAuditView } from './pilotage-audit';

describe('V2-81 - vue panneau du pilotage unifie', () => {
  it('authorise un admin et normalise le payload /health sans secret', () => {
    const view = buildPilotageAuditView({
      ok: true,
      status: 'ok',
      version: '0.3.17',
      revision: 'abc123',
      modules: [{ id: 'accueil', version: '1.0.0', cut: false }],
      moduleHealth: { ok: true, status: 'ok', modules: [{ id: 'accueil', status: 'ok', cut: false, executions: 2 }], totals: { modules: 1, cut: 0, faultsRecent: 0 }, alerts: [] },
      cacheHealth: { ok: true, caches: 1, totals: { entries: 2, maxEntries: 10, hits: 3, misses: 1, evictions: 0 }, items: [{ name: 'bot.cache', entries: 2, maxEntries: 10, utilization: 0.2 }] },
      pilotage: {
        ok: true,
        status: 'ok',
        generatedAt: '2026-12-22T10:00:00.000Z',
        version: '0.3.17',
        revision: 'abc123',
        moduleHealth: { ok: true, status: 'ok', modules: 1, cut: 0, faultsRecent: 0, alerts: [] },
        cacheHealth: { ok: true, caches: 1, entries: 2, maxEntries: 10, hits: 3, misses: 1, evictions: 0, top: [{ name: 'bot.cache', entries: 2, maxEntries: 10, utilization: 0.2 }] },
        modules: [{ id: 'accueil', version: '1.0.0', enabled: true, cut: false, configStatus: 'configured', configuredItems: 1, requiredItems: 1, healthStatus: 'ok', executions: 2, faultsRecent: 0, lastFaultAgeSec: null }],
        totals: { modules: 1, configured: 1, partial: 0, unconfigured: 0, disabled: 0, unknown: 0, cut: 0 },
        audit: { tracked: 4, denied: 1, lastAt: '2026-12-22T09:59:00.000Z' },
        unavailable: [],
        alerts: [],
      },
    }, { userId: 'u-admin', hasManageGuild: true });
    expect(view.available).toBe(true);
    expect(view.access).toMatchObject({ ok: true, status: 200, role: 'admin' });
    expect(view.report?.totals).toMatchObject({ modules: 1, configured: 1 });
    expect(view.report?.cacheHealth.caches).toBe(1);
    expect(JSON.stringify(view)).not.toContain('token');
  });

  it('refuse un lecteur sans permission et se replie sur un etat absent', () => {
    const denied = buildPilotageAuditView({ ok: true }, { userId: 'u-guest' });
    expect(denied.available).toBe(false);
    expect(denied.access.status).toBe(401);
    const allowed = buildPilotageAuditView(null, { panelAdmin: true });
    expect(allowed.available).toBe(false);
    expect(allowed.access.ok).toBe(true);
    expect(allowed.error).toBe('etat /health indisponible');
  });
});
