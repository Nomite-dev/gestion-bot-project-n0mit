import { describe, expect, it } from 'vitest';
import { DEFAULT_WELCOME_MESSAGE, normalizeWelcomeMessage, parseHexColor, renderWelcomeMessage, welcomeStatusLabel } from './helpers';

describe('module welcome — fonctions pures', () => {
  it('valide le message d’accueil', () => {
    expect(normalizeWelcomeMessage('  Salut {user}  ')).toEqual({ ok: true, value: 'Salut {user}' });
    expect(normalizeWelcomeMessage('   ').ok).toBe(false);
    expect(normalizeWelcomeMessage('x'.repeat(1501)).ok).toBe(false);
  });
  it('remplace les variables du message', () => {
    const text = renderWelcomeMessage(DEFAULT_WELCOME_MESSAGE, { userId: '42', username: 'N0mit', guildName: 'Nomite', memberCount: 7 });
    expect(text).toContain('<@42>');
    expect(text).toContain('Nomite');
    expect(text).toContain('7');
  });
  it('accepte une couleur hexadécimale valide', () => {
    expect(parseHexColor('#5865f2')).toBe(0x5865f2);
    expect(parseHexColor('ff0000')).toBe(0xff0000);
    expect(parseHexColor('rouge')).toBeNull();
  });
  it('traduit l’état du module', () => {
    expect(welcomeStatusLabel(true)).toBe('activé');
    expect(welcomeStatusLabel(false)).toBe('désactivé');
  });
});
