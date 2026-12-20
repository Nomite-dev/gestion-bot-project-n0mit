import { describe, expect, it } from 'vitest';
import { readManagerAdminConfig, readManagerClientConfig, webConfigReport } from './env';
import { describeHttpError } from './panel-state';

describe('controle des secrets et des messages du panel', () => {
  it('ne recopie jamais une cle en clair refusee dans MANAGER_ADMIN_KEYS_JSON', () => {
    const sentinel = 'sk_sentinel_9f2a7c';
    const res = readManagerAdminConfig({
      MANAGER_ADMIN_KEYS_JSON: JSON.stringify([{ id: 'k1', fingerprint: 'fp1', scopes: ['audit.read'], rawKey: sentinel }]),
    });
    expect(res.ok).toBe(false);
    expect(res.errors.join(' ')).toContain('secret en clair interdit');
    expect(JSON.stringify(res)).not.toContain(sentinel);
  });

  it('ne recopie pas les identifiants presents dans MANAGER_URL', () => {
    const sentinel = 'motdepasseultrasecret';
    const res = readManagerClientConfig({ MANAGER_URL: 'https://admin:' + sentinel + '@manager.example.com', MANAGER_API_KEY: 'x' });
    expect(res.ok).toBe(false);
    expect(res.errors.join(' ')).toContain('identifiants');
    expect(JSON.stringify(res)).not.toContain(sentinel);
  });

  it('le rapport de configuration n expose que des noms de variables et des raisons', () => {
    const report = webConfigReport({});
    expect(report.ready).toBe(false);
    expect(report.errors.join(' ')).toContain('MANAGER_URL manquant');
    expect(report.errors.join(' ')).not.toMatch(/https?:\/\//);
  });

  it('describeHttpError rend un refus de permission lisible sans ajouter de secret', () => {
    const text = describeHttpError(403, { ok: false, error: 'action manager refusée', reason: 'permission manquante' });
    expect(text).toBe('HTTP 403 — action manager refusée — permission manquante');
    expect(text).not.toContain('Bearer');
  });
});
