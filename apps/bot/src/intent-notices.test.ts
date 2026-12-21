import { describe, expect, it } from 'vitest';
import { buildIntentNoticeModel, mergeNotifiedIntents, missingPrivilegedIntents, newlyMissingPrivilegedIntents, notifiedPrivilegedIntents } from './intent-notices';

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
