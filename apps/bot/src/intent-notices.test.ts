import { describe, expect, it } from 'vitest';
import { buildIntentNoticeModel, intentAlertText, intentJournalWarning, mergeNotifiedIntents, missingPrivilegedIntents, newlyMissingPrivilegedIntents, notifiedPrivilegedIntents, summarizePrivilegedIntents } from './intent-notices';

describe('intents privilegies V2-55', () => {
  it('detecte Message Content et Server Members manquants', () => {
    expect(missingPrivilegedIntents({ content: true, members: true })).toEqual([]);
    expect(missingPrivilegedIntents({ content: false, members: true })).toEqual(['MessageContent']);
    expect(missingPrivilegedIntents({ content: true, members: false })).toEqual(['ServerMembers']);
    expect(missingPrivilegedIntents({ content: false, members: false })).toEqual(['MessageContent', 'ServerMembers']);
  });

  it('relit le drapeau historique et la nouvelle liste', () => {
    expect(notifiedPrivilegedIntents({ notified: true })).toEqual(['MessageContent']);
    expect(notifiedPrivilegedIntents({ notifiedIntents: ['ServerMembers', 'inconnu'] })).toEqual(['ServerMembers']);
    expect(notifiedPrivilegedIntents(null)).toEqual([]);
  });

  it('ne notifie que les intents nouvellement manquants', () => {
    const settings = { notified: true };
    expect(newlyMissingPrivilegedIntents({ content: false, members: false }, settings)).toEqual(['ServerMembers']);
    expect(newlyMissingPrivilegedIntents({ content: true, members: false }, settings)).toEqual(['ServerMembers']);
    const merged = mergeNotifiedIntents(settings, ['ServerMembers']);
    expect(merged.notified).toBe(true);
    expect(merged.notifiedIntents).toEqual(['MessageContent', 'ServerMembers']);
    expect(newlyMissingPrivilegedIntents({ content: false, members: false }, merged)).toEqual([]);
  });

  it('produit un message clair avec un champ par intent', () => {
    const model = buildIntentNoticeModel(['MessageContent', 'ServerMembers']);
    expect(model.title).toContain('reglages Discord');
    expect(model.fields).toHaveLength(2);
    expect(model.fields[0]!.name).toContain('Message Content Intent');
    expect(model.fields[1]!.name).toContain('Server Members Intent');
    expect(model.fields.map((f) => f.value).join(' ')).toContain('Portail developpeur Discord');
    const single = buildIntentNoticeModel(['ServerMembers']);
    expect(single.title).toContain('Un reglage');
    expect(single.fields).toHaveLength(1);
  });
});

describe('intents privilegies V2-72 — synthese journal, /health et panneau', () => {
  it('reste sain quand tous les intents sont accordes', () => {
    const s = summarizePrivilegedIntents([{ id: 'b1', name: 'Bot A', ready: true, prefixEnabled: true, membersEnabled: true }]);
    expect(s).toEqual({ ok: true, missing: [], bots: [], alerts: [] });
  });

  it('signale clairement chaque intent manquant, ses consequences et les bots concernes', () => {
    const s = summarizePrivilegedIntents([
      { id: 'b1', name: 'Bot A', ready: true, prefixEnabled: false, membersEnabled: true },
      { id: 'b2', name: 'Bot B', ready: true, prefixEnabled: true, membersEnabled: false },
    ]);
    expect(s.ok).toBe(false);
    expect(s.missing).toEqual(['MessageContent', 'ServerMembers']);
    expect(s.bots).toEqual([
      { botId: 'b1', botName: 'Bot A', missing: ['MessageContent'] },
      { botId: 'b2', botName: 'Bot B', missing: ['ServerMembers'] },
    ]);
    expect(s.alerts).toHaveLength(1);
    expect(s.alerts[0]).toContain('Message Content');
    expect(s.alerts[0]).toContain('commandes prefixe');
    expect(s.alerts[0]).toContain('Server Members');
    expect(s.alerts[0]).toContain('anti-raid');
    expect(s.alerts[0]).toContain('Bot A, Bot B');
  });

  it('ignore les bots non prets et ne dedouble pas les intents', () => {
    const s = summarizePrivilegedIntents([
      { id: 'b1', name: 'Bot A', ready: false, prefixEnabled: false, membersEnabled: false },
      { id: 'b2', name: 'Bot B', ready: true, prefixEnabled: false, membersEnabled: false },
      { id: 'b3', name: 'Bot C', ready: true, prefixEnabled: false, membersEnabled: true },
    ]);
    expect(s.missing).toEqual(['MessageContent', 'ServerMembers']);
    expect(s.bots).toHaveLength(2);
    expect(s.alerts[0]).toContain('Bot B, Bot C');
    expect(s.alerts[0]).not.toContain('Bot A');
    expect(summarizePrivilegedIntents([])).toEqual({ ok: true, missing: [], bots: [], alerts: [] });
  });

  it('produit des lignes de journal et un texte d alerte explicites', () => {
    expect(intentJournalWarning('MessageContent')).toContain('Message Content refuse');
    expect(intentJournalWarning('MessageContent')).toContain('commandes prefixe');
    expect(intentJournalWarning('MessageContent')).toContain('Portail developpeur Discord');
    expect(intentJournalWarning('ServerMembers')).toContain('Server Members refuse');
    expect(intentJournalWarning('ServerMembers')).toContain('accueil');
    expect(intentAlertText(['ServerMembers'])).toContain('Server Members');
    expect(intentAlertText([])).toBe('');
  });
});
