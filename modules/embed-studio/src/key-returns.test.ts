import { describe, expect, it } from 'vitest';
import { EMBED_GUARD_LIMITS, EXPERIENCE_FOOTER, experienceColor } from '../../../packages/experience/src/index';
import { draftFromAlerts, draftFromOwnerReminder, draftFromTicket } from './key-returns';

describe('embed-studio — retours clés et garde-fous', () => {
  it('convertit un rappel propriétaire prêt en embed vert', () => {
    const result = draftFromOwnerReminder({
      title: 'Tout est prêt sur RP Scolaire',
      description: 'Le bot est configuré pour RP Scolaire.',
      ready: true,
      fields: [
        { name: 'Préfixe', value: '! (confirmé)', inline: true },
        { name: 'Licence et plan', value: 'NT-••••-••••-••••-DEF0 - plan Premium', inline: false },
      ],
    });
    expect(result.source).toBe('owner-reminder');
    expect(result.draft.title).toBe('Tout est prêt sur RP Scolaire');
    expect(result.draft.color).toBe(experienceColor('success'));
    expect(result.draft.footer).toBe(EXPERIENCE_FOOTER);
    expect(result.draft.fields).toHaveLength(2);
    expect(result.truncated).toBe(false);
  });

  it('signale un rappel incomplet et fabrique le champ À faire depuis missing', () => {
    const result = draftFromOwnerReminder({
      title: 'Il reste 2 éléments à régler',
      description: 'Le bot fonctionne déjà.',
      ready: false,
      missing: ['le préfixe', 'le salon de journal'],
    });
    expect(result.draft.color).toBe(experienceColor('warn'));
    expect(result.draft.fields).toHaveLength(1);
    expect(result.draft.fields[0]?.name).toBe('À faire');
    expect(result.draft.fields[0]?.value).toContain('le préfixe');
    expect(result.draft.fields[0]?.value).toContain('le salon de journal');
  });

  it('borne titre, description, champs et total pour un rappel surdimensionné', () => {
    const manyFields = Array.from({ length: 30 }, (_, index) => ({
      name: 'Champ ' + index,
      value: index === 0 ? 'v'.repeat(5000) : 'valeur',
      inline: false,
    }));
    const result = draftFromOwnerReminder({
      title: 'T'.repeat(300),
      description: 'D'.repeat(5000),
      ready: false,
      fields: manyFields,
    });
    const codes = result.issues.map((issue) => issue.code);
    expect(codes).toEqual(expect.arrayContaining(['title_truncated', 'description_truncated', 'field_value_truncated', 'fields_limited']));
    expect(result.draft.title.length).toBeLessThanOrEqual(EMBED_GUARD_LIMITS.title);
    expect(result.draft.description.length).toBeLessThanOrEqual(EMBED_GUARD_LIMITS.description);
    expect(result.draft.fields.length).toBeLessThanOrEqual(EMBED_GUARD_LIMITS.fields);
    expect(result.characterCount).toBeLessThanOrEqual(EMBED_GUARD_LIMITS.totalCharacters);
    expect(result.truncated).toBe(true);
  });

  it('applique aussi la limite globale de 6000 caractères', () => {
    const heavyFields = Array.from({ length: 25 }, (_, index) => ({
      name: 'Champ ' + index,
      value: 'x'.repeat(1000),
      inline: false,
    }));
    const result = draftFromOwnerReminder({
      title: 'Rappel volumineux',
      description: 'd'.repeat(3000),
      ready: false,
      fields: heavyFields,
    });
    expect(result.characterCount).toBeLessThanOrEqual(EMBED_GUARD_LIMITS.totalCharacters);
    expect(result.issues.some((issue) => issue.code === 'total_characters_trimmed')).toBe(true);
    expect(result.truncated).toBe(true);
  });

  it('neutralise les mentions de masse dans les rappels', () => {
    const result = draftFromOwnerReminder({
      title: 'Rappel @everyone',
      description: 'Bonjour @everyone et @here',
      ready: false,
      missing: ['le salon d accueil'],
    });
    expect(result.draft.title).not.toContain('@everyone');
    expect(result.draft.description).not.toContain('@everyone');
    expect(result.draft.description).not.toContain('@here');
    expect(result.changed).toBe(true);
  });

  it('convertit un ticket ouvert ou fermé avec ses champs utiles', () => {
    const open = draftFromTicket({
      ticketId: 'TICKET-ABCDEF123456',
      subject: 'Problème de rôle',
      userId: '1234567890',
      userName: 'Alice',
      status: 'open',
      supportRoleId: '99887766',
    });
    expect(open.source).toBe('ticket');
    expect(open.draft.title).toBe('Ticket ouvert');
    expect(open.draft.color).toBe(experienceColor('info'));
    expect(open.draft.description).toContain('Problème de rôle');
    expect(open.draft.description).toContain('<@1234567890>');
    expect(open.draft.fields).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'Statut', value: 'ouvert' }),
      expect.objectContaining({ name: 'Sujet', value: 'Problème de rôle' }),
      expect.objectContaining({ name: 'Demandeur', value: 'Alice' }),
      expect.objectContaining({ name: 'Référence', value: 'TICKET-ABCDEF123456' }),
    ]));
    expect(open.draft.footer).toContain(EXPERIENCE_FOOTER);

    const closed = draftFromTicket({ subject: 'Doublon', status: 'closed' });
    expect(closed.draft.title).toBe('Ticket fermé');
    expect(closed.draft.color).toBe(experienceColor('success'));
    expect(closed.draft.description).toContain('Doublon');
  });

  it('tronque un retour ticket excessif sans dépasser les limites Discord', () => {
    const result = draftFromTicket({
      ticketId: 'T-42',
      subject: 'Demande',
      userId: '1234',
      userName: 'n'.repeat(1500),
      status: 'open',
    });
    const demandeur = result.draft.fields.find((field) => field.name === 'Demandeur');
    expect(demandeur?.value.length).toBeLessThanOrEqual(EMBED_GUARD_LIMITS.fieldValue);
    expect(result.issues.some((issue) => issue.code === 'field_value_truncated')).toBe(true);
    expect(result.truncated).toBe(true);
    expect(result.characterCount).toBeLessThanOrEqual(EMBED_GUARD_LIMITS.totalCharacters);
  });

  it('convertit les alertes /health, y compris vide, volumineuse et mention', () => {
    const empty = draftFromAlerts({ alerts: [], statusLabel: 'Operationnel' });
    expect(empty.draft.title).toBe('Aucune alerte');
    expect(empty.draft.color).toBe(experienceColor('success'));
    expect(empty.draft.fields).toHaveLength(0);

    const summary = draftFromAlerts({
      alerts: ['service degrade', 'module(s) coupe(s) : school-rp', '@everyone'],
      statusLabel: 'Degrade',
    });
    expect(summary.source).toBe('alert');
    expect(summary.draft.title).toBe('Alertes du service');
    expect(summary.draft.color).toBe(experienceColor('warn'));
    expect(summary.draft.description).toContain('État : Degrade');
    expect(summary.draft.fields).toHaveLength(3);
    expect(summary.draft.fields.map((field) => field.value).join(' | ')).not.toContain('@everyone');
    expect(summary.draft.fields.some((field) => field.value.includes('school-rp'))).toBe(true);

    const fromArray = draftFromAlerts(['alerte brute']);
    expect(fromArray.draft.fields[0]?.value).toBe('alerte brute');

    const many = draftFromAlerts({ alerts: Array.from({ length: 30 }, (_, index) => 'Alerte ' + (index + 1)) });
    expect(many.draft.fields).toHaveLength(EMBED_GUARD_LIMITS.fields);
    expect(many.issues.some((issue) => issue.code === 'fields_limited')).toBe(true);
    expect(many.truncated).toBe(true);

    const huge = draftFromAlerts({ alerts: ['z'.repeat(5000)] });
    expect(huge.draft.fields[0]?.value.length).toBeLessThanOrEqual(EMBED_GUARD_LIMITS.fieldValue);
    expect(huge.truncated).toBe(true);
    expect(huge.characterCount).toBeLessThanOrEqual(EMBED_GUARD_LIMITS.totalCharacters);
  });
});
