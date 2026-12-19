import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret, maskToken } from './crypto';

describe('chiffrement des tokens', () => {
  const cle = 'une-cle-de-test-assez-longue';

  it('chiffre puis déchiffre à l’identique', () => {
    const token = 'MTIzNDU2.Nzg5MDEy.secret-de-test';
    const chiffre = encryptSecret(token, cle);
    expect(chiffre).not.toContain(token);
    expect(decryptSecret(chiffre, cle)).toBe(token);
  });

  it('refuse une mauvaise clé', () => {
    const chiffre = encryptSecret('abc', cle);
    expect(() => decryptSecret(chiffre, 'une-autre-cle-de-test')).toThrow();
  });

  it('refuse un contenu modifié', () => {
    const [iv, tag, data] = encryptSecret('abc', cle).split(':');
    const abime = [iv, tag, Buffer.from('xyz').toString('base64') + data].join(':');
    expect(() => decryptSecret(abime, cle)).toThrow();
  });

  it('masque un token pour l’affichage', () => {
    expect(maskToken('abcdefghijklmnopqrstuvwxyz')).toBe('abcd****wxyz');
    expect(maskToken('court')).toBe('****');
  });
});
