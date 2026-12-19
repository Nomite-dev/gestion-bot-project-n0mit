import { describe, expect, it } from 'vitest';
import { diagnoseLogs, type LogHealthInput } from './health';

const base: LogHealthInput = {
  moduleEnabled: true,
  channelId: '123456789012345678',
  channelFound: true,
  channelText: true,
  missingPermissions: [],
  flags: { messages: true, members: true, salons: true, moderation: true },
  voice: true,
  ignoredCount: 2,
};

describe('diagnostic du journal', () => {
  it('signale un journal opérationnel quand tout est prêt', () => {
    const d = diagnoseLogs(base);
    expect(d.state).toBe('ok');
    expect(d.title).toBe('Journal opérationnel');
    expect(d.summary).toContain('<#123456789012345678>');
    expect(d.advice).toBeNull();
    expect(d.fields.find((f) => f.name === 'Module')?.value).toBe('activé');
    expect(d.fields.find((f) => f.name === 'Catégories')?.value).toContain('Modération oui');
  });

  it('explique comment réactiver le module coupé', () => {
    const d = diagnoseLogs({ ...base, moduleEnabled: false });
    expect(d.state).toBe('erreur');
    expect(d.title).toBe('Journal désactivé');
    expect(d.advice).toContain('/config');
  });

  it('demande un salon quand aucun n’est configuré', () => {
    const d = diagnoseLogs({ ...base, channelId: null, channelFound: false });
    expect(d.state).toBe('erreur');
    expect(d.title).toBe('Salon de journal manquant');
    expect(d.advice).toBe('Utilise /logs configurer salon:#salon-journal.');
  });

  it('distingue un salon supprimé ou invisible', () => {
    const d = diagnoseLogs({ ...base, channelFound: false });
    expect(d.state).toBe('erreur');
    expect(d.title).toBe('Salon introuvable');
    expect(d.summary).toContain('<#123456789012345678>');
  });

  it('refuse un salon non textuel', () => {
    const d = diagnoseLogs({ ...base, channelText: false });
    expect(d.state).toBe('erreur');
    expect(d.title).toBe('Salon incompatible');
  });

  it('liste les permissions manquantes avec une action concrète', () => {
    const d = diagnoseLogs({ ...base, missingPermissions: ['Voir le salon', 'Envoyer des messages'] });
    expect(d.state).toBe('erreur');
    expect(d.title).toBe('Permissions manquantes');
    expect(d.summary).toContain('Voir le salon, Envoyer des messages');
    expect(d.advice).toContain('/logs configurer');
  });

  it('alerte quand toutes les catégories sont coupées', () => {
    const d = diagnoseLogs({
      ...base,
      flags: { messages: false, members: false, salons: false, moderation: false },
      voice: false,
    });
    expect(d.state).toBe('attention');
    expect(d.title).toBe('Tout est désactivé');
  });

  it('signale un journal partiellement actif', () => {
    const d = diagnoseLogs({
      ...base,
      flags: { messages: true, members: true, salons: false, moderation: false },
      voice: false,
    });
    expect(d.state).toBe('attention');
    expect(d.title).toBe('Journal partiellement actif');
    expect(d.summary).toContain('2 catégorie(s) sur 5');
  });
});
