import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret, maskToken, reencryptSecret } from './crypto';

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

  it('re-chiffre avec une nouvelle cle sans exposer le token et reste idempotent', () => {
    const ancienne = 'ancienne-cle-de-rotation-2026';
    const nouvelle = 'nouvelle-cle-de-rotation-2026';
    const token = 'MTIzNDU2.Nzg5MDEy.token-a-proteger';
    const chiffre = encryptSecret(token, ancienne);
    const migre = reencryptSecret(chiffre, ancienne, nouvelle);
    expect(migre).not.toBe(chiffre);
    expect(migre).not.toContain(token);
    expect(decryptSecret(migre, nouvelle)).toBe(token);
    expect(() => decryptSecret(chiffre, nouvelle)).toThrow();
    expect(reencryptSecret(migre, ancienne, nouvelle)).toBe(migre);
  });

  it('refuse une rotation avec cle manquante, identique ou contenu corrompu', () => {
    const cle = 'cle-de-test-suffisamment-longue';
    const chiffre = encryptSecret('token-test', cle);
    expect(() => reencryptSecret(chiffre, '', 'nouvelle-cle-test')).toThrow();
    expect(() => reencryptSecret(chiffre, cle, cle)).toThrow();
    expect(() => reencryptSecret('pas-un-chiffre', cle, 'nouvelle-cle-test')).toThrow();
  });

  it('masque un token pour l’affichage', () => {
    expect(maskToken('abcdefghijklmnopqrstuvwxyz')).toBe('abcd****wxyz');
    expect(maskToken('court')).toBe('****');
  });
});
