import { describe, expect, it } from 'vitest';
import { describeHttpError, extractConfigIssues, extractErrorDetails, parseAdminMetadata, parseAuditEntries } from './panel-state';

describe('état du panel web', () => {
  it('formate les erreurs HTTP avec les détails de configuration sans inventer de message', () => {
    expect(describeHttpError(503, { ok: false, error: 'panel_non_configure', details: ['MANAGER_URL manquant', 'MANAGER_ADMIN_KEYS_JSON manquant'] }))
      .toBe('HTTP 503 — panel_non_configure — MANAGER_URL manquant · MANAGER_ADMIN_KEYS_JSON manquant');
    expect(describeHttpError(403, { ok: false, error: 'refusé', reason: 'permission manquante' })).toBe('HTTP 403 — refusé — permission manquante');
    expect(describeHttpError(502, null)).toBe('HTTP 502 — erreur HTTP 502');
    expect(extractErrorDetails({ details: ['a', 'a', '', 42], configIssues: ['b'] })).toEqual(['a', 'b']);
  });

  it('valide les métadonnées JSON d une action admin', () => {
    expect(parseAdminMetadata('')).toEqual({ ok: true, metadata: {} });
    expect(parseAdminMetadata('{"enabled":true}')).toEqual({ ok: true, metadata: { enabled: true } });
    const bad = parseAdminMetadata('{"a":');
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toContain('Métadonnées JSON invalides');
    const array = parseAdminMetadata('[1,2]');
    expect(array.ok).toBe(false);
    if (!array.ok) expect(array.error).toContain('objet JSON attendu');
  });

  it('expose les problèmes de configuration seulement quand le panel n est pas prêt', () => {
    expect(extractConfigIssues({ ready: true, configIssues: [] })).toEqual([]);
    expect(extractConfigIssues({ ready: false, configIssues: ['MANAGER_API_KEY manquant', 3] })).toEqual(['MANAGER_API_KEY manquant']);
    expect(extractConfigIssues(null)).toEqual([]);
  });

  it('lit les entrées d audit sans casser sur une réponse inattendue', () => {
    expect(parseAuditEntries({ ok: true, entries: [{ action: 'bot.restart' }] })).toEqual([{ action: 'bot.restart' }]);
    expect(parseAuditEntries({ ok: false, error: 'refusé' })).toEqual([]);
    expect(parseAuditEntries(null)).toEqual([]);
  });
});
