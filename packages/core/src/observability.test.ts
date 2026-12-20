import { describe, expect, it } from 'vitest';
import { buildObservabilityReport, detailedHealthComponents, healthAlertTransitions, redactSecrets, sanitizeErrorText } from './observability';

describe('V1.1-14 — observabilité et alertes sans fuite de secrets', () => {
  it('masque les secrets dans les objets et les messages d’erreur', () => {
    const redacted = redactSecrets({
      token: 'abc', nested: { apiKey: 'secret', url: 'postgresql://user:motdepasse@host/db' },
      message: 'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload',
      github: 'ghp_abcdefgh12345678',
      partner: 'vhp_partner12345678',
    });
    expect(JSON.stringify(redacted)).not.toContain('motdepasse');
    expect(JSON.stringify(redacted)).not.toContain('eyJhbGci');
    expect(JSON.stringify(redacted)).not.toContain('ghp_abcdef');
    expect(JSON.stringify(redacted)).not.toContain('vhp_partner');
    expect(sanitizeErrorText(new Error('refus vhp_partner12345678'))).not.toContain('vhp_partner');
    expect(JSON.stringify(redacted)).toContain('[REDACTED]');
    expect(sanitizeErrorText(new Error('échec postgres://a:secret@b/db'))).not.toContain('secret');
  });

  it('agrège la santé détaillée bot, web, PostgreSQL et migrations', () => {
    const components = detailedHealthComponents({ bot: true, web: true, database: true, migrations: { applied: true, count: 15 } });
    const report = buildObservabilityReport({ components, version: '0.1.1', revision: 'abc123', now: new Date('2026-12-20T12:00:00Z') });
    expect(report.ok).toBe(true);
    expect(report.status).toBe('ok');
    expect(report.components.map((c) => c.name)).toEqual(['bot', 'web', 'postgresql', 'migrations']);
    expect(report.alerts).toEqual([]);
    expect(report.checkedAt).toBe('2026-12-20T12:00:00.000Z');
  });

  it('signale les états dégradés et produit des alertes de transition', () => {
    const components = detailedHealthComponents({ bot: 'degraded', web: true, database: true, migrations: { applied: false } });
    const report = buildObservabilityReport({ components, errors: [{ component: 'web', message: 'Erreur Bearer abc.def.ghi' }], now: new Date('2026-12-20T12:00:00Z') });
    expect(report.ok).toBe(false);
    expect(report.status).toBe('degraded');
    expect(report.alerts.some((a) => a.component === 'bot' || a.component === 'migrations')).toBe(true);
    expect(JSON.stringify(report)).not.toContain('abc.def.ghi');
    expect(healthAlertTransitions('ok', 'degraded')[0]?.level).toBe('warning');
    expect(healthAlertTransitions('degraded', 'down')[0]?.level).toBe('critical');
    expect(healthAlertTransitions('down', 'ok')[0]?.level).toBe('info');
    expect(healthAlertTransitions('ok', 'ok')).toEqual([]);
  });
});
