import { describe, expect, it } from 'vitest';
import { buildPanelV220Snapshot, safePanelText } from './panel-v220';

describe('V2-20 — snapshot de supervision sûr', () => {
  it('masque secrets, clés de licence et tokens Discord dans les textes', () => {
    const text = safePanelText('Bearer abc-secret token=def-secret NT-1234-ABCD-5678-EF90');
    expect(text).toContain('Bearer [REDACTED]');
    expect(text).toContain('token=[REDACTED]');
    expect(text).toContain('NT-••••-••••-••••-EF90');
    expect(text).not.toContain('abc-secret');
    expect(text).not.toContain('def-secret');
    expect(text).not.toContain('NT-1234-ABCD-5678-EF90');
  });

  it('reste lisible quand les sources presets et automatisations sont absentes', () => {
    const snap = buildPanelV220Snapshot({ presetRows: null, automationAvailable: false, bots: [], diagnostics: [], health: null, now: new Date('2026-12-20T12:00:00.000Z') });
    expect(snap.at).toBe('2026-12-20T12:00:00.000Z');
    expect(snap.presets).toMatchObject({ available: false, catalogCount: 4, installedCount: 0, enabledCount: 0 });
    expect(snap.automations).toMatchObject({ available: false, enabled: false, loaded: 0, ready: false });
    expect(snap.licences).toMatchObject({ total: 0, premium: 0, rpUsed: 0 });
    expect(snap.diagnostics).toMatchObject({ ok: true, bots: 0, checks: { ok: 0, absent: 0, casse: 0 } });
  });

  it('masque une licence même si un appelant fournit une clé brute et compte les quotas RP', () => {
    const snap = buildPanelV220Snapshot({
      presetRows: [{ id: 'discord:*:preset:starter-accueil-membre', guildId: '*', enabled: true, createdBy: 'preset:starter-accueil-membre' }],
      automationAvailable: true,
      automations: { enabled: true, automationsLoaded: 1, status: { failed: 0, lastError: 'token=x-secret' }, journal: [] },
      bots: [{
        id: 'b1', name: 'Bot 1', plan: 'free', licenceKey: 'NT-AAAA-BBBB-CCCC-DDDD',
        licenceStatus: 'ACTIVE', licenceState: { state: 'ACTIVE' }, licenceReason: 'api_key=secret-value',
        rpQuota: { used: 1, limit: 1, remaining: 0, premium: false, enforced: true },
      }],
      diagnostics: [],
      health: { ok: true, statusLabel: 'Operationnel', alerts: [] },
    });
    expect(snap.licences.bots[0]?.licence).toBe('NT-••••-••••-••••-DDDD');
    expect(snap.licences.bots[0]?.reason).toBe('api_key=[REDACTED]');
    expect(snap.licences).toMatchObject({ total: 1, premium: 0, rpUsed: 1, rpRemaining: 0, rpLimitedBots: 1, rpUnlimitedBots: 0 });
    expect(snap.presets).toMatchObject({ installedCount: 1, enabledCount: 1 });
    expect(snap.automations.lastError).toBe('token=[REDACTED]');
  });
});
