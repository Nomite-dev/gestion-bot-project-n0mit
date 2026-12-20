import { describe, expect, it } from 'vitest';
import { EMBED_CHARTER, EMBED_DOMAINS, embedCharterColor, embedCharterTitle, resolveEmbedDomain } from './embed-charter';
import { toEmbed } from './commands';

describe('charte d’embeds V2-23', () => {
  it('résout les catégories et les domaines connus', () => {
    expect(resolveEmbedDomain('Administration')).toBe('administration');
    expect(resolveEmbedDomain('Moderation')).toBe('moderation');
    expect(resolveEmbedDomain('Tickets')).toBe('tickets');
    expect(resolveEmbedDomain('Accueil')).toBe('accueil');
    expect(resolveEmbedDomain('Automod')).toBe('automod');
    expect(resolveEmbedDomain('Membres')).toBe('membres');
    expect(resolveEmbedDomain('Serveur')).toBe('serveur');
    expect(resolveEmbedDomain('Activite')).toBe('activite');
    expect(resolveEmbedDomain('Outils')).toBe('outils');
    expect(resolveEmbedDomain('Utilite')).toBe('outils');
    expect(resolveEmbedDomain('Jeux')).toBe('jeux');
    expect(resolveEmbedDomain('Owner')).toBe('owner');
    expect(resolveEmbedDomain('inconnu')).toBe('general');
  });

  it('attribue une couleur et un pictogramme distincts à chaque domaine', () => {
    const colors = EMBED_DOMAINS.map((domain) => EMBED_CHARTER[domain].color);
    expect(new Set(colors).size).toBe(EMBED_DOMAINS.length);
    for (const domain of EMBED_DOMAINS) {
      expect(EMBED_CHARTER[domain].color).toBeGreaterThanOrEqual(0);
      expect(EMBED_CHARTER[domain].color).toBeLessThanOrEqual(0xffffff);
      expect(EMBED_CHARTER[domain].emoji.length).toBeGreaterThan(0);
    }
  });

  it('préfixe le titre sans doubler un pictogramme déjà présent', () => {
    expect(embedCharterTitle('moderation', 'Modération')).toBe('🛡️ Modération');
    expect(embedCharterTitle('moderation', '🛡️ Modération')).toBe('🛡️ Modération');
    expect(embedCharterColor('tickets')).toBe(EMBED_CHARTER.tickets.color);
  });

  it('applique la charte dans toEmbed tout en gardant le ton pour le domaine général', () => {
    const ticket = toEmbed({ title: 'Ticket ouvert', description: 'Une demande.' }, undefined, 'Tickets');
    expect(ticket.data.title).toBe('🎫 Ticket ouvert');
    expect(ticket.data.color).toBe(EMBED_CHARTER.tickets.color);
    const error = toEmbed({ title: 'resultat', tone: 'error', description: 'Erreur.' });
    expect(error.data.title).toBe('Résultat');
    expect(error.data.color).toBe(0xd93f3f);
  });
});
