import { describe, expect, it } from 'vitest';
import { bootFailureLog, isBotDisabledForInvalidToken, selectBotsToResume, statusForStartFailure } from './boot-errors';
import { InvalidTokenGuard, tokenFingerprint } from './token-guard';

const invalidTokenError = Object.assign(new Error('An invalid token was provided.'), { name: 'TokenInvalid' });

describe('garde-fou jeton Discord invalide V2-57', () => {
  it('reconnait un jeton marque invalide et le classe comme desactive', () => {
    expect(isBotDisabledForInvalidToken({ status: 'invalid_token' })).toBe(true);
    expect(isBotDisabledForInvalidToken({ status: 'offline' })).toBe(false);
    expect(isBotDisabledForInvalidToken({ status: null })).toBe(false);
  });

  it('saute Ethan bot sans bloquer les autres bots a reprendre', () => {
    const rows = [
      { id: 'ethan', name: 'Ethan bot', status: 'invalid_token', tokenEncrypted: 'v1:abc' },
      { id: 'principal', name: 'Bot principal', status: 'online', tokenEncrypted: 'v1:def' },
      { id: 'secondaire', name: 'Secondaire', status: 'offline', tokenEncrypted: 'v1:ghi' },
      { id: 'sans-token', name: 'Sans token', status: 'starting', tokenEncrypted: null },
    ];
    expect(selectBotsToResume(rows).map((row) => row.id)).toEqual(['principal', 'secondaire']);
  });

  it('distingue jeton invalide et erreur generique dans le diagnostic et le statut', () => {
    expect(bootFailureLog(invalidTokenError)).toEqual({
      level: 'warn',
      message: 'Jeton Discord invalide : bot ignore au demarrage',
      invalidToken: true,
    });
    expect(statusForStartFailure(invalidTokenError)).toBe('invalid_token');
    expect(statusForStartFailure(new Error('gateway ferme 4014'))).toBe('error');
  });

  it('memorise une empreinte de jeton refuse et reautorise seulement un nouveau jeton', () => {
    const guard = new InvalidTokenGuard();
    expect(guard.isMarkedInvalid('ethan', 'ancien-token')).toBe(false);
    guard.markInvalid('ethan', 'ancien-token');
    expect(guard.isMarkedInvalid('ethan', 'ancien-token')).toBe(true);
    expect(guard.isMarkedInvalid('ethan', 'nouveau-token')).toBe(false);
    expect(guard.isMarkedInvalid('autre', 'ancien-token')).toBe(false);
    guard.clear('ethan');
    expect(guard.isMarkedInvalid('ethan', 'ancien-token')).toBe(false);
    expect(tokenFingerprint('secret')).not.toContain('secret');
    expect(tokenFingerprint('secret')).toHaveLength(24);
  });
});
