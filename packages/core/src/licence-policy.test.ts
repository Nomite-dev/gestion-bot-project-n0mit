import { describe, expect, it } from 'vitest';
import { LICENCE_STATES, evaluateLicence, licenceAllows, licenceNotice } from './licence-policy';

const NOW = Date.parse('2026-12-20T10:00:00Z');

describe('licence — machine à états', () => {
  it('couvre les six états attendus', () => {
    expect([...LICENCE_STATES].sort()).toEqual(['ACTIVE', 'EXPIRED', 'GRACE_PERIOD', 'REVOKED', 'SUSPENDED', 'VALIDATION_UNAVAILABLE']);
  });
  it('active par défaut et refuse les états bloquants avec motif visible', () => {
    const active = evaluateLicence({}, NOW);
    expect(active.state).toBe('ACTIVE');
    expect(active.allowed).toBe(true);
    expect(licenceNotice(active)).toBeNull();
    const suspended = evaluateLicence({ status: 'SUSPENDED', reason: 'fraude détectée' }, NOW);
    expect(suspended.state).toBe('SUSPENDED');
    expect(suspended.allowed).toBe(false);
    expect(suspended.reason).toContain('fraude');
    expect(licenceNotice(suspended)).toContain('SUSPENDUE');
    expect(licenceNotice(suspended)).toContain('fraude');
    expect(licenceAllows(suspended)).toBe(false);
  });
  it('gère révocation, expiration et période de grâce', () => {
    expect(evaluateLicence({ status: 'ACTIVE', revokedAt: '2026-12-19T00:00:00Z' }, NOW).state).toBe('REVOKED');
    const expired = evaluateLicence({ validUntil: '2026-12-19T00:00:00Z' }, NOW);
    expect(expired.state).toBe('EXPIRED');
    expect(licenceNotice(expired)).toContain('EXPIRÉE');
    const grace = evaluateLicence({ validUntil: '2026-12-19T00:00:00Z', graceUntil: '2026-12-25T00:00:00Z' }, NOW);
    expect(grace.state).toBe('GRACE_PERIOD');
    expect(licenceAllows(grace)).toBe(true);
    expect(licenceNotice(grace)).toContain('grâce');
  });
  it('signale une validation indisponible sans effacer une suspension', () => {
    const unavailable = evaluateLicence({ status: 'ACTIVE', validationAvailable: false }, NOW);
    expect(unavailable.state).toBe('VALIDATION_UNAVAILABLE');
    expect(unavailable.allowed).toBe(false);
    expect(licenceNotice(unavailable)).toContain('INDISPONIBLE');
    expect(evaluateLicence({ status: 'SUSPENDED', validationAvailable: false }, NOW).state).toBe('SUSPENDED');
    expect(evaluateLicence({ status: 'REVOKED', validationAvailable: false }, NOW).state).toBe('REVOKED');
  });
});
