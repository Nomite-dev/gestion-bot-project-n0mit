import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLogger } from './logger';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('V2-73 — logger structure sans fuite de secrets', () => {
  it('masque message et metadonnees sans laisser ecraser les champs fixes', () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const logger = createLogger('debug', 'securite');
    logger.info('appel Bearer abc.def.ghi avec vhp_partner12345678', {
      token: 'jeton-en-clair',
      nested: { note: 'password=secret-nested' },
      level: 'faux-niveau',
      msg: 'faux-message',
      scope: 'faux-scope',
      t: 'fausse-date',
    });
    expect(spy).toHaveBeenCalledTimes(1);
    const line = String(spy.mock.calls[0]?.[0] ?? '');
    expect(line).not.toContain('abc.def');
    expect(line).not.toContain('vhp_partner');
    expect(line).not.toContain('jeton-en-clair');
    expect(line).not.toContain('secret-nested');
    const parsed = JSON.parse(line) as Record<string, unknown>;
    expect(parsed.level).toBe('info');
    expect(parsed.scope).toBe('securite');
    expect(parsed.msg).toBe('appel Bearer [REDACTED] avec [REDACTED]');
    expect(parsed.token).toBe('[REDACTED]');
    expect(parsed.t).not.toBe('fausse-date');
    expect(parsed.level).not.toBe('faux-niveau');
  });

  it('applique le meme masquage via un enfant et console.error', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const child = createLogger('debug', 'bot').child('audit');
    child.error('echec token=ultra-secret', { authorization: 'Bearer autre-secret' });
    const line = String(spy.mock.calls[0]?.[0] ?? '');
    expect(line).not.toContain('ultra-secret');
    expect(line).not.toContain('autre-secret');
    const parsed = JSON.parse(line) as Record<string, unknown>;
    expect(parsed.level).toBe('error');
    expect(parsed.scope).toBe('bot:audit');
  });
});
