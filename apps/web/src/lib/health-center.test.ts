import { describe, expect, it } from 'vitest';
import { HEALTH_LATENCY, buildHealthCenter, classifyLatency, isColdStart, normalizeDeployment } from './health-center';

const baseHealth = {
  ok: true,
  state: 'ready',
  version: '0.6.0',
  revision: 'abc1234def',
  uptimeSec: 900,
  pingMs: 120,
  guilds: { count: 2 },
  modules: [
    { id: 'moderation', cut: false },
    { id: 'tickets', cut: false },
  ],
  slash: { counts: { available: 435, unique: 223, ignored: 23, groupedSubcommands: 228, duplicates: 0 } },
};

describe('centre de sante 0.6.0', () => {
  it('rend un service sain quand la sante, les slash et les emojis sont conformes', () => {
    const view = buildHealthCenter({ health: baseHealth, emojisSynced: 12, now: '2026-12-23T18:00:00.000Z' });
    expect(view.status).toBe('ok');
    expect(view.headline).toBe('Service sain');
    expect(view.incidents).toEqual([]);
    expect(view.slash.consistent).toBe(true);
    expect(view.emojis.consistent).toBe(true);
    expect(view.sources).toEqual({ health: 'live', deployments: 'absent' });
    expect(view.readOnly).toBe(true);
    expect(view.masking).toBe('strict');
    expect(view.generatedAt).toBe('2026-12-23T18:00:00.000Z');
  });

  it('signale une sante indisponible sans inventer de valeurs', () => {
    const view = buildHealthCenter({ health: null });
    expect(view.status).toBe('critical');
    expect(view.service.ok).toBeNull();
    expect(view.service.version).toBeNull();
    expect(view.incidents[0]?.id).toBe('health_indisponible');
    expect(view.sources.health).toBe('absent');
  });

  it('masque les secrets presents dans un message d erreur', () => {
    const view = buildHealthCenter({ health: { ok: false, error: 'echec Bearer sk_live_42 et token: abcdef' } });
    const detail = view.incidents.find((item) => item.id === 'service_degrade')?.detail ?? '';
    expect(detail).not.toContain('sk_live_42');
    expect(detail).not.toContain('abcdef');
    expect(detail).toContain('\u2022');
  });

  it('classe la latence et ouvre un incident critique au-dela de 800 ms', () => {
    expect(classifyLatency(0)).toBe('ok');
    expect(classifyLatency(HEALTH_LATENCY.goodMs)).toBe('ok');
    expect(classifyLatency(HEALTH_LATENCY.goodMs + 1)).toBe('warn');
    expect(classifyLatency(HEALTH_LATENCY.warnMs)).toBe('warn');
    expect(classifyLatency(HEALTH_LATENCY.warnMs + 1)).toBe('critical');
    expect(classifyLatency(null)).toBe('warn');
    const view = buildHealthCenter({ health: { ...baseHealth, pingMs: 1500 } });
    expect(view.status).toBe('critical');
    expect(view.incidents.some((item) => item.id === 'latence_critique')).toBe(true);
  });

  it('detecte un demarrage a froid uniquement sous 120 s de fonctionnement', () => {
    expect(isColdStart(120, 400)).toBe(true);
    expect(isColdStart(121, 400)).toBe(false);
    expect(isColdStart(30, 100)).toBe(false);
    expect(isColdStart(null, 900)).toBe(false);
    const view = buildHealthCenter({ health: { ...baseHealth, uptimeSec: 40, pingMs: 500 } });
    const cold = view.incidents.find((item) => item.id === 'cold_start');
    expect(cold?.severity).toBe('info');
    expect(view.latency.coldStart).toBe(true);
  });

  it('remonte les modules coupes et leurs erreurs', () => {
    const view = buildHealthCenter({
      health: { ...baseHealth, modules: [{ id: 'moderation', cut: true, error: 'token: zzz' }, { id: 'tickets' }] },
    });
    expect(view.modules.cut).toBe(1);
    expect(view.modules.total).toBe(2);
    expect(view.incidents.some((item) => item.id === 'modules_coupes')).toBe(true);
    const erreurs = view.incidents.find((item) => item.id === 'erreurs_modules')?.detail ?? '';
    expect(erreurs).not.toContain('zzz');
  });

  it('alerte sur toute derive des invariants slash', () => {
    const view = buildHealthCenter({
      health: { ...baseHealth, slash: { counts: { available: 434, unique: 223, ignored: 23, groupedSubcommands: 228, duplicates: 0 } } },
    });
    expect(view.slash.consistent).toBe(false);
    expect(view.status).toBe('warn');
    expect(view.incidents.some((item) => item.id === 'invariants_slash')).toBe(true);
  });

  it('alerte sur une synchronisation d emojis incomplete', () => {
    const view = buildHealthCenter({ health: baseHealth, emojisSynced: 11 });
    expect(view.emojis.consistent).toBe(false);
    expect(view.incidents.some((item) => item.id === 'emojis_desynchronises')).toBe(true);
  });

  it('trie l historique de deploiements et signale un dernier deploiement non live', () => {
    const view = buildHealthCenter({
      health: baseHealth,
      deployments: [
        { id: 'dep-1', commit: 'aaa111', status: 'live', startedAt: '2026-12-23T17:00:00Z', finishedAt: '2026-12-23T17:02:00Z' },
        { id: 'dep-2', commit: 'bbb222', status: 'build_failed', startedAt: '2026-12-23T18:00:00Z' },
      ],
    });
    expect(view.deployments.map((item) => item.id)).toEqual(['dep-2', 'dep-1']);
    expect(view.deployments[1]?.durationSec).toBe(120);
    expect(view.sources.deployments).toBe('fourni');
    expect(view.incidents.some((item) => item.id === 'deploiement_non_live')).toBe(true);
  });

  it('normalise une ligne de deploiement inconnue sans casser', () => {
    expect(normalizeDeployment(null, 0)).toBeNull();
    const entry = normalizeDeployment({ ok: true }, 3);
    expect(entry?.id).toBe('deploiement-4');
    expect(entry?.status).toBe('live');
    expect(entry?.durationSec).toBeNull();
  });
});
