import { describe, expect, it } from 'vitest';
import {
  RESPONSE_TEMPLATES,
  TICKET_EXPERIENCE_PRESETS,
  TICKET_TEMPLATES,
  getResponseTemplate,
  getTicketExperiencePreset,
  getTicketTemplate,
  renderResponseTemplate,
  renderTicketTemplate,
} from './ticket-templates';
import { experienceColor } from './tone';

describe('V2-18 — gabarits de tickets et réponses', () => {
  it('expose des catalogues stables, uniques et cohérents', () => {
    expect(TICKET_TEMPLATES.length).toBeGreaterThanOrEqual(4);
    expect(RESPONSE_TEMPLATES.length).toBeGreaterThanOrEqual(6);
    const ticketIds = TICKET_TEMPLATES.map((template) => template.id);
    const responseIds = RESPONSE_TEMPLATES.map((template) => template.id);
    expect(new Set(ticketIds).size).toBe(ticketIds.length);
    expect(new Set(responseIds).size).toBe(responseIds.length);
    for (const template of TICKET_TEMPLATES) {
      expect(template.label.length).toBeGreaterThan(3);
      expect(template.description.length).toBeGreaterThan(10);
      expect(template.emoji.length).toBeGreaterThan(0);
      expect(template.welcomeTitle.length).toBeGreaterThan(3);
      expect(template.welcomeBody.length).toBeGreaterThan(20);
      expect(template.footer).toBe('n0mit GestionBot -Ext');
    }
    for (const template of RESPONSE_TEMPLATES) {
      expect(template.title.length).toBeGreaterThan(3);
      expect(template.body.length).toBeGreaterThan(20);
      expect(template.footer).toBe('n0mit GestionBot -Ext');
    }
    for (const preset of TICKET_EXPERIENCE_PRESETS) {
      expect(preset.ticketTemplateIds.length).toBeGreaterThan(0);
      expect(preset.ticketTemplateIds.every((id) => ticketIds.includes(id))).toBe(true);
      expect(preset.responseTemplateIds.every((id) => responseIds.includes(id))).toBe(true);
    }
  });

  it('rend un ticket avec variables, valeurs par défaut et couleur cohérente', () => {
    const view = renderTicketTemplate('support-technique', {
      user: '<@u1>', staff: '<@&staff>', ticket: 'T-42', subject: 'Connexion impossible', server: 'Atelier',
    });
    expect(view).not.toBeNull();
    expect(view?.title).toBe('Ticket technique ouvert');
    expect(view?.description).toContain('<@u1>');
    expect(view?.description).toContain('Connexion impossible');
    expect(view?.description).toContain('<@&staff>');
    expect(view?.color).toBe(experienceColor('info'));
    expect(view?.fields.find((field) => field.name === 'Sujet')?.value).toBe('Connexion impossible');
    expect(view?.footer).toBe('n0mit GestionBot -Ext');
    expect(renderTicketTemplate('inconnu')).toBeNull();
    expect(getTicketTemplate('support-technique')?.id).toBe('support-technique');
  });

  it('applique les valeurs par défaut et neutralise les mentions de masse', () => {
    const view = renderTicketTemplate('question-generale', { user: '@everyone' });
    expect(view?.description).toContain('Question générale');
    expect(view?.description).not.toContain('@everyone');
    expect(view?.description).toContain('l’équipe de support');

    const withSubject = renderTicketTemplate('question-generale', { user: '@everyone', subject: 'T-7' });
    expect(withSubject?.description).toContain('T-7');
    expect(withSubject?.description).not.toContain('@everyone');
    expect(withSubject?.description).toContain('l’équipe de support');
  });

  it('rend les réponses cohérentes et refuse les identifiants inconnus', () => {
    const response = renderResponseTemplate('fermeture', { user: 'Alice', ticket: 'T-42', reason: 'doublon' });
    expect(response?.title).toBe('Ticket fermé');
    expect(response?.description).toContain('Alice');
    expect(response?.description).toContain('T-42');
    expect(response?.description).toContain('doublon');
    expect(response?.color).toBe(experienceColor('neutral'));
    expect(renderResponseTemplate('inconnu')).toBeNull();
    expect(getResponseTemplate('fermeture')?.id).toBe('fermeture');
    const relance = renderResponseTemplate('relance');
    expect(relance?.description).toContain('le membre');
    expect(relance?.description).toContain('le ticket');
  });

  it('garde les presets RP compatibles sans toucher à school-rp', () => {
    const support = getTicketExperiencePreset('support');
    expect(support?.ticketTemplateIds).toEqual(['support-technique', 'question-generale']);
    expect(getTicketExperiencePreset('inconnu')).toBeUndefined();
    const rp = getTicketExperiencePreset('rp-scolaire');
    expect(rp?.description).toContain('sans effet sur school-rp');
    expect(rp?.ticketTemplateIds).not.toContain('school-rp');
    expect(rp?.responseTemplateIds.every((id) => getResponseTemplate(id) !== undefined)).toBe(true);
  });
});
