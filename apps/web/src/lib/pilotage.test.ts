import { describe, expect, it } from 'vitest';
import { buildAutomationPanel, buildPilotageState, maskLicenceKey } from './pilotage';

describe('V2-13 — vue de pilotage licences', () => {
  it('masque les clés de licence et calcule actives, suspendues et bloquées', () => {
    const view = buildPilotageState({
      total: 3,
      online: 2,
      bots: [
        { id: 'b1', name: 'Alpha', plan: 'premium', status: 'online', online: true, guilds: 3, licence: 'NOMITE-ABCD-1234', licenceState: { state: 'ACTIVE', allowed: true, reason: 'licence active', message: 'Licence active.', until: null } },
        { id: 'b2', name: 'Beta', plan: 'free', status: 'offline', licence: 'SECRETKEY9', licenceStatus: 'SUSPENDED', licenceReason: 'impayé' },
        { id: 'b3', name: 'Gamma', plan: 'free', status: 'error', licence: 'REVOKED-KEY-0001', licenceStatus: 'REVOKED', licenceRevokedAt: '2026-12-01T00:00:00.000Z', licenceReason: 'fraude' },
      ],
    });
    expect(view.available).toBe(true);
    expect(view.total).toBe(3);
    expect(view.online).toBe(2);
    expect(view.activeLicences).toBe(1);
    expect(view.suspendedLicences).toBe(1);
    expect(view.blockedLicences).toBe(2);
    expect(view.bots[0]!.licenceMasked).toBe('••••1234');
    expect(view.bots[1]!.licenceMasked).toBe('••••KEY9');
    expect(JSON.stringify(view)).not.toContain('NOMITE-ABCD-1234');
    expect(JSON.stringify(view)).not.toContain('SECRETKEY9');
    expect(view.bots[1]!.licenceState).toMatchObject({ state: 'SUSPENDED', allowed: false, reason: 'impayé' });
    expect(view.bots[2]!.licenceState.state).toBe('REVOKED');
  });

  it('conserve une vue déjà résumée par /api/manager/state sans perdre le masque', () => {
    const once = buildPilotageState({ total: 1, online: 1, bots: [{ id: 'b1', name: 'Alpha', plan: 'free', status: 'online', online: true, licence: 'NOMITE-ABCD-1234', licenceState: { state: 'ACTIVE', allowed: true } }] });
    const twice = buildPilotageState({ ok: true, statusCode: 200, state: once });
    expect(twice.available).toBe(true);
    expect(twice.bots[0]!.licenceMasked).toBe('••••1234');
    expect(twice.bots[0]!.licenceState.state).toBe('ACTIVE');
  });

  it('signale un état indisponible sans inventer de bot', () => {
    const view = buildPilotageState({ ok: false, error: 'HTTP 502 — manager injoignable' });
    expect(view.available).toBe(false);
    expect(view.bots).toEqual([]);
    expect(view.error).toContain('HTTP 502');
    expect(maskLicenceKey(null)).toBe('—');
    expect(maskLicenceKey('abcd')).toBe('••••');
  });
});

describe('V2-13 — vue de pilotage automatisations', () => {
  it('déballe la réponse { ok, automations } et les compteurs réels', () => {
    const snapshot = {
      title: 'Centre admin — Automatisations', enabled: true, automationsLoaded: 2, updatedAt: '2026-12-20T15:00:00.000Z', botId: 'discord',
      status: { eventsReceived: 4, executed: 3, skipped: 1, failed: 0, lastEventAt: '2026-12-20T14:59:00.000Z', lastError: null },
      journal: [{ id: 'j1', at: '2026-12-20T14:59:00.000Z', automationId: 'auto-1', automationName: 'Alerte', guildId: 'g1', eventId: 'e1', actionId: 'a1', actionType: 'log', status: 'ok', detail: 'token=secret123', durationMs: 12 }],
    };
    const view = buildAutomationPanel({ ok: true, statusCode: 200, automations: snapshot });
    expect(view.available).toBe(true);
    expect(view.enabled).toBe(true);
    expect(view.automationsLoaded).toBe(2);
    expect(view.status).toMatchObject({ eventsReceived: 4, executed: 3, skipped: 1, failed: 0 });
    expect(view.status.lastEventAt).toBe('2026-12-20T14:59:00.000Z');
    expect(view.journal).toHaveLength(1);
    expect(view.journal[0]!).toMatchObject({ automationId: 'auto-1', status: 'ok', durationMs: 12 });
    expect(view.journal[0]!.detail).not.toContain('secret123');
  });

  it('accepte aussi un snapshot direct et gère une réponse en erreur', () => {
    const direct = buildAutomationPanel({ title: 'Centre', enabled: false, automationsLoaded: 0, status: null, journal: [] });
    expect(direct.available).toBe(true);
    expect(direct.status.eventsReceived).toBe(0);
    const failure = buildAutomationPanel({ ok: false, error: 'HTTP 502 — upstream', statusCode: 502 });
    expect(failure.available).toBe(false);
    expect(failure.error).toContain('HTTP 502');
    expect(buildAutomationPanel(null).available).toBe(false);
  });
});
