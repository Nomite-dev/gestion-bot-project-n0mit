import { describe, expect, it } from 'vitest';
import { computeHealthState, healthHttpStatus, MODULE_SUPERSEDED_BY, RUNTIME_MODULES, visibleRuntimeModules } from './health-policy';

describe('politique de sante /health', () => {
  it('ne renvoie jamais ok:true pendant le demarrage et repond 503', () => {
    const state = computeHealthState({ starting: true, expectedBots: 2, readyBots: 0 });
    expect(state).toEqual({ ok: false, starting: true, status: 'starting' });
    expect(healthHttpStatus(state)).toBe(503);
    expect(healthHttpStatus({ ok: true, starting: true })).toBe(503);
  });

  it('passe ok:true et 200 quand la reprise est finie avec au moins un bot pret', () => {
    const state = computeHealthState({ starting: false, expectedBots: 2, readyBots: 1 });
    expect(state).toEqual({ ok: true, starting: false, status: 'ok' });
    expect(healthHttpStatus(state)).toBe(200);
  });

  it('signale degraded quand des bots sont attendus mais aucun pret', () => {
    const state = computeHealthState({ starting: false, expectedBots: 2, readyBots: 0 });
    expect(state).toEqual({ ok: false, starting: false, status: 'degraded' });
    expect(healthHttpStatus(state)).toBe(503);
  });

  it('reste ok sans bot attendu (mode manager seul)', () => {
    expect(computeHealthState({ starting: false, expectedBots: 0, readyBots: 0 })).toEqual({ ok: true, starting: false, status: 'ok' });
  });

  it('masque le module legacy niveaux quand le module niveau est charge', () => {
    expect(MODULE_SUPERSEDED_BY.niveaux).toBe('niveau');
    const withNiveau = visibleRuntimeModules(['niveau', 'logs']);
    expect(withNiveau).not.toContain('niveaux');
    expect(withNiveau).toEqual(expect.arrayContaining(['accueil', 'journal', 'tickets']));
    const withoutNiveau = visibleRuntimeModules(['logs']);
    expect(withoutNiveau).toContain('niveaux');
    expect(RUNTIME_MODULES.every((id) => typeof id === 'string')).toBe(true);
  });
});
