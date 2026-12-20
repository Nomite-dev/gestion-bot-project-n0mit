import { describe, expect, it } from 'vitest';
import { formatConnectors, isTestConnector, visibleConnectors } from './connector-display';

describe('affichage des connecteurs V2-23', () => {
  it('reconnaît un connecteur de test sans dépendre de la casse ni des espaces', () => {
    expect(isTestConnector('test', 'test')).toBe(true);
    expect(isTestConnector(' Test ', ' TEST ')).toBe(true);
    expect(isTestConnector('twitch', 'test')).toBe(false);
    expect(isTestConnector('test', 'actif')).toBe(false);
  });

  it('exclut le connecteur test de la liste affichée au staff', () => {
    const items = { test: 'test', twitch: 'https://twitch.tv/nomite', api: 'actif' };
    expect(visibleConnectors(items)).toEqual([
      { name: 'twitch', value: 'https://twitch.tv/nomite' },
      { name: 'api', value: 'actif' },
    ]);
    expect(formatConnectors(items)).toBe('- **twitch** : https://twitch.tv/nomite\n- **api** : actif');
    expect(formatConnectors({ test: 'test' })).toBe('Aucun connecteur.');
    expect(formatConnectors({ test: 'test' }, 'Liste vide.')).toBe('Liste vide.');
  });
});
