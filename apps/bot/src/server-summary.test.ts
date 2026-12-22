import { describe, expect, it } from 'vitest';
import {
  buildServerHealthSummary,
  formatServerHealthForCommand,
  formatServerHealthForPanel,
  healthSummaryFields,
} from './server-summary';

describe('V2-17 — résumé d etat serveur / sante', () => {
  it('synthétise un service sain, ses modules et ses automatisations', () => {
    const summary = buildServerHealthSummary({
      ok: true, status: 'ok', guilds: 2, pingMs: 42, uptimeSec: 1830,
      version: '0.1.1', revision: '024f15efd8ebf7d86b4b45b25f1391026d2f7ef1',
      modules: [
        { id: 'school-rp', version: '2.0.0', cut: false },
        { id: 'logs', version: '1.2.0', cut: false },
      ],
      automations: { enabled: true, automationsLoaded: 4, status: { failed: 0, lastError: null } },
    });
    expect(summary).toMatchObject({
      ok: true, status: 'ok', statusLabel: 'Operationnel', guilds: 2, pingMs: 42, uptimeSec: 1830,
      modulesTotal: 2, modulesActive: 2, modulesCut: [], automationsAvailable: true,
      automationsEnabled: true, automationsLoaded: 4, automationFailures: 0, alerts: [],
    });
    const fields = healthSummaryFields(summary);
    expect(fields.find((field) => field.name === 'Sante')?.value).toBe('Operationnel');
    expect(fields.find((field) => field.name === 'Modules')?.value).toContain('2 / 2');
    expect(fields.find((field) => field.name === 'Automatisations')?.value).toContain('4 chargee(s)');
    const command = formatServerHealthForCommand(summary);
    expect(command.title).toBe('Sante du service');
    expect(command.fields.length).toBeGreaterThanOrEqual(6);
    const panel = formatServerHealthForPanel(summary);
    expect(panel).toMatchObject({ status: 'ok', label: 'Operationnel', guilds: 2 });
    expect(panel.modules).toEqual({ total: 2, active: 2, cut: [] });
  });

  it('signale les modules coupés, les échecs et masque les secrets dans la dernière erreur', () => {
    const summary = buildServerHealthSummary({
      ok: true, status: 'ok', guilds: 1, pingMs: 10, modules: [
        { id: 'school-rp', version: '2.0.0', cut: false },
        { id: 'tickets', version: '1.0.0', cut: true },
      ],
      automations: { enabled: true, automationsLoaded: 3, status: { failed: 2, lastError: 'Bearer secret-token-value token=other-secret' } },
    });
    expect(summary.status).toBe('ok');
    expect(summary.statusLabel).toBe('Operationnel avec avertissements');
    expect(summary.modulesCut).toEqual(['tickets']);
    expect(summary.automationFailures).toBe(2);
    expect(summary.lastError).toContain('[REDACTED]');
    expect(summary.lastError).not.toContain('secret-token-value');
    expect(summary.lastError).not.toContain('other-secret');
    expect(summary.alerts).toEqual(expect.arrayContaining(['module(s) coupe(s) : tickets', '2 echec(s) automatisation', 'derniere erreur automatisation presente']));
  });

  it('distingue démarrage, dégradé et automatisations non exposées', () => {
    const starting = buildServerHealthSummary({ ok: false, starting: true, status: 'starting', guilds: 0, pingMs: 0, modules: [] });
    expect(starting).toMatchObject({ ok: false, status: 'starting', statusLabel: 'Demarrage' });
    expect(starting.alerts).toContain('demarrage en cours');
    const degraded = buildServerHealthSummary({ ok: false, status: 'degraded', guilds: 0, pingMs: 0, modules: [] });
    expect(degraded).toMatchObject({ status: 'degraded', statusLabel: 'Indisponible' });
    const commandOnly = buildServerHealthSummary({ ok: true, status: 'ok', guilds: 1, modules: [{ id: 'logs', version: '1.2.0', cut: false }] });
    expect(commandOnly.automationsAvailable).toBe(false);
    expect(healthSummaryFields(commandOnly).find((field) => field.name === 'Automatisations')?.value).toContain('non expose');
  });

  it('tolère un payload incomplet sans lever', () => {
    const summary = buildServerHealthSummary({ ok: true, modules: [null, {}, { id: 'logs' }, { id: '', cut: true }] as unknown[] });
    expect(summary.modulesTotal).toBe(1);
    expect(summary.modulesActive).toBe(1);
    expect(summary.modulesCut).toEqual([]);
    expect(summary.guilds).toBe(0);
    expect(summary.alerts).toContain('aucun serveur connecte');
  });
});

describe('V2-72 — intents privilegies dans le resume /health partage panneau et commandes', () => {
  it('remonte une alerte claire et le statut avec avertissements quand un intent manque', () => {
    const summary = buildServerHealthSummary({
      ok: true, status: 'ok', guilds: 1, pingMs: 20, modules: [{ id: 'logs', version: '1.3.0', cut: false }],
      intents: { ok: false, missing: ['ServerMembers'], bots: [{ botId: 'b1', botName: 'Bot A', missing: ['ServerMembers'] }], alerts: ['ignore'] },
    });
    expect(summary.statusLabel).toBe('Operationnel avec avertissements');
    expect(summary.ok).toBe(true);
    expect(summary.intentsMissing).toEqual(['ServerMembers']);
    expect(summary.alerts).toEqual(['intents privilegies manquants : Server Members (arrivees et departs, accueil, autorole et anti-raid inactifs)']);
    const panel = formatServerHealthForPanel(summary);
    expect(panel.intents).toEqual({ missing: ['ServerMembers'] });
    expect(healthSummaryFields(summary).find((field) => field.name === 'Alertes')?.value).toContain('Server Members');
  });

  it('distingue les deux intents et ignore un etat inconnu ou mal forme', () => {
    const both = buildServerHealthSummary({ ok: true, status: 'ok', guilds: 1, modules: [], intents: { missing: ['MessageContent', 'ServerMembers'] } });
    expect(both.intentsMissing).toEqual(['MessageContent', 'ServerMembers']);
    expect(both.alerts[0]).toContain('Message Content (commandes prefixe');
    expect(both.alerts[0]).toContain('Server Members (arrivees et departs');
    const malformed = buildServerHealthSummary({ ok: true, status: 'ok', guilds: 1, modules: [], intents: { missing: ['Autre', 42, 'MessageContent', 'MessageContent'] } });
    expect(malformed.intentsMissing).toEqual(['MessageContent']);
    const invalid = buildServerHealthSummary({ ok: true, status: 'ok', guilds: 1, modules: [], intents: 'invalide' });
    expect(invalid.intentsMissing).toEqual([]);
    expect(invalid.alerts).toEqual([]);
    const absent = buildServerHealthSummary({ ok: true, status: 'ok', guilds: 1, modules: [] });
    expect(absent.intentsMissing).toEqual([]);
  });
});
