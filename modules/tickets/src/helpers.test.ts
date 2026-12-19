import { describe, expect, it } from 'vitest';
import { canCloseTicket, cleanTicketSubject, ticketChannelName, ticketStatusLabel, ticketWelcomeText } from './helpers';

describe('module tickets — fonctions pures', () => {
  it('nettoie et borne le sujet', () => {
    expect(cleanTicketSubject('  Bug   de rôle  ')).toBe('Bug de rôle');
    expect(cleanTicketSubject(null)).toBe('Demande sans sujet');
    expect(cleanTicketSubject('x'.repeat(300)).length).toBe(120);
  });
  it('génère un nom de salon sûr et unique', () => {
    const name = ticketChannelName('1234567890', 'Échec de connexion !', 'ABCD');
    expect(name).toBe('ticket-echec-de-connexion-7890-abcd');
    expect(name.length).toBeLessThanOrEqual(100);
    expect(ticketChannelName('1234567890', '???', 42)).toContain('ticket-demande-7890');
  });
  it('autorise l’auteur, le staff ou un rôle support à fermer', () => {
    const base = { actorId: 'u1', authorId: 'u1', hasManageChannels: false, supportRoleId: 'staff', actorRoleIds: [] as string[] };
    expect(canCloseTicket(base)).toBe(true);
    expect(canCloseTicket({ ...base, actorId: 'u2' })).toBe(false);
    expect(canCloseTicket({ ...base, actorId: 'u2', actorRoleIds: ['staff'] })).toBe(true);
    expect(canCloseTicket({ ...base, actorId: 'u2', hasManageChannels: true })).toBe(true);
  });
  it('produit un accueil lisible et les libellés de statut', () => {
    expect(ticketWelcomeText({ userId: 'u1', subject: 'Aide', supportRoleId: 'r1' })).toContain('<@u1>');
    expect(ticketWelcomeText({ userId: 'u1', subject: 'Aide', supportRoleId: 'r1' })).toContain('<@&r1>');
    expect(ticketStatusLabel('open')).toBe('ouvert');
    expect(ticketStatusLabel('closed')).toBe('fermé');
  });
});
