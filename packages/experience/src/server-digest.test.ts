import { describe, expect, it } from 'vitest';
import { buildServerDigest } from './server-digest';
import { experienceColor } from './tone';

describe('V2-18 — digest serveur exploitable', () => {
  it('synthétise un serveur sain avec santé, communauté et activité', () => {
    const digest = buildServerDigest({
      guildName: 'Atelier Nomite',
      generatedAt: new Date('2026-12-20T12:00:00.000Z'),
      memberCount: 120, onlineCount: 35, channelCount: 14, roleCount: 9,
      ticketsOpen: 3, ticketsClosed: 18, newMembers24h: 4, messages24h: 210,
      health: {
        ok: true, status: 'ok', statusLabel: 'Operationnel', guilds: 2,
        pingMs: 42, uptimeSec: 3660, modulesTotal: 17, modulesActive: 17, modulesCut: [],
        automationsEnabled: true, automationsLoaded: 4, automationFailures: 0, alerts: [],
      },
    });
    expect(digest.tone).toBe('success');
    expect(digest.color).toBe(experienceColor('success'));
    expect(digest.title).toBe('Digest serveur — Atelier Nomite');
    expect(digest.statusLine).toContain('Operationnel');
    expect(digest.statusLine).toContain('42 ms');
    expect(digest.statusLine).toContain('en ligne depuis 1 h 1 min');
    expect(digest.modulesLine).toContain('17 / 17');
    expect(digest.automationsLine).toContain('activées');
    expect(digest.automationsLine).toContain('4 chargée(s)');
    expect(digest.communityLine).toContain('120 membre(s)');
    expect(digest.communityLine).toContain('35 en ligne');
    expect(digest.activityLine).toContain('tickets : 3 ouvert(s), 18 fermé(s)');
    expect(digest.highlights).toContain('Tous les modules sont actifs (17/17).');
    expect(digest.fields.map((field) => field.name)).toEqual(expect.arrayContaining(['Statut', 'Communauté', 'Modules', 'Automatisations', 'Activité']));
    expect(digest.generatedAt).toBe('2026-12-20T12:00:00.000Z');
    expect(digest.text).toContain('Généré le 2026-12-20T12:00:00.000Z');
  });

  it('signale les modules coupés, échecs et alertes en ton dégradé', () => {
    const digest = buildServerDigest({
      guildName: 'Serveur test',
      health: {
        ok: false, status: 'degraded', statusLabel: 'Degrade',
        modulesTotal: 2, modulesActive: 1, modulesCut: ['tickets'],
        automationsEnabled: true, automationsLoaded: 3, automationFailures: 2,
        alerts: ['module(s) coupe(s) : tickets', '2 echec(s) automatisation'],
      },
    });
    expect(digest.tone).toBe('error');
    expect(digest.color).toBe(experienceColor('error'));
    expect(digest.warnings).toEqual(expect.arrayContaining(['module(s) coupe(s) : tickets', '2 echec(s) automatisation', 'Module coupé : tickets']));
    expect(digest.modulesLine).toContain('1 / 2');
    expect(digest.modulesLine).toContain('coupés : tickets');
    expect(digest.automationsLine).toContain('2 échec(s)');
    expect(digest.fields.find((field) => field.name === 'Alertes')?.value).toContain('tickets');
    expect(digest.text).toContain('Points de vigilance');
  });

  it('tolère un digest minimal sans health ni métriques', () => {
    const digest = buildServerDigest();
    expect(digest.tone).toBe('info');
    expect(digest.color).toBe(experienceColor('info'));
    expect(digest.title).toBe('Digest serveur — Serveur Discord');
    expect(digest.statusLine).toBe('Santé non renseignée');
    expect(digest.modulesLine).toBe('non exposé');
    expect(digest.automationsLine).toBe('non exposées');
    expect(digest.communityLine).toBe('non renseignée');
    expect(digest.highlights).toEqual(['Aucun signalement particulier.']);
    expect(digest.warnings).toEqual([]);
    expect(digest.fields.map((field) => field.name)).toEqual(['Statut', 'Communauté', 'Modules', 'Automatisations']);
  });

  it('gère démarrage, date invalide et automatisations désactivées', () => {
    const digest = buildServerDigest({
      guildName: 'RP Scolaire',
      generatedAt: 'pas-une-date',
      health: {
        ok: true, status: 'starting', statusLabel: 'Demarrage', pingMs: 0, uptimeSec: 0,
        modulesTotal: 1, modulesActive: 1, modulesCut: [],
        automationsEnabled: false, automationsLoaded: 0, automationFailures: 0, alerts: [],
      },
    });
    expect(digest.generatedAt).toBe('');
    expect(digest.tone).toBe('warn');
    expect(digest.color).toBe(experienceColor('warn'));
    expect(digest.statusLine).toContain('Demarrage');
    expect(digest.statusLine).toContain('0 ms');
    expect(digest.modulesLine).toBe('1 / 1 module(s) actif(s)');
    expect(digest.automationsLine).toContain('désactivées');
    expect(digest.highlights).toContain('Tous les modules sont actifs (1/1).');
    expect(digest.text).not.toContain('Généré le');
  });
});
