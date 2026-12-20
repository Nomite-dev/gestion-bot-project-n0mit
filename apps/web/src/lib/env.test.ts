import { describe, expect, it } from 'vitest';
import { fingerprintAccessKey } from '@nomite/core';
import { readManagerAdminConfig, readManagerClientConfig, webConfigReport } from './env';

const RAW_KEY = 'raw-admin-secret-key-0123456789';
const VALID_RECORD = {
  id: 'admin',
  fingerprint: fingerprintAccessKey(RAW_KEY),
  scopes: ['bots.manage', 'audit.read'],
  createdAt: '2026-01-01T00:00:00.000Z',
  expiresAt: null,
  revokedAt: null,
  revokedReason: null,
};

describe('configuration du panel web', () => {
  it('accepte une URL https et une clé API non vides', () => {
    const result = readManagerClientConfig({ MANAGER_URL: 'https://manager.example.test/', MANAGER_API_KEY: ' api-key-value ' });
    expect(result.ok).toBe(true);
    expect(result.config).toEqual({ baseUrl: 'https://manager.example.test', apiKey: 'api-key-value' });
  });

  it('refuse une URL absente, invalide, en clair hors localhost ou avec identifiants', () => {
    expect(readManagerClientConfig({ MANAGER_API_KEY: 'k' }).errors).toContain('MANAGER_URL manquant');
    expect(readManagerClientConfig({ MANAGER_URL: 'pas une url', MANAGER_API_KEY: 'k' }).errors).toContain('MANAGER_URL invalide');
    expect(readManagerClientConfig({ MANAGER_URL: 'http://manager.example.test', MANAGER_API_KEY: 'k' }).ok).toBe(false);
    expect(readManagerClientConfig({ MANAGER_URL: 'https://user:pass@manager.example.test', MANAGER_API_KEY: 'k' }).ok).toBe(false);
    expect(readManagerClientConfig({ MANAGER_URL: 'http://localhost:3100', MANAGER_API_KEY: 'k' }).ok).toBe(true);
    expect(readManagerClientConfig({ MANAGER_URL: 'https://manager.example.test' }).errors).toContain('MANAGER_API_KEY manquant');
  });

  it('valide MANAGER_ADMIN_KEYS_JSON et refuse les secrets en clair sans les recopier', () => {
    const ok = readManagerAdminConfig({ MANAGER_ADMIN_KEYS_JSON: JSON.stringify([VALID_RECORD]) });
    expect(ok.ok).toBe(true);
    expect(ok.keys).toHaveLength(1);

    expect(readManagerAdminConfig({}).ok).toBe(false);
    expect(readManagerAdminConfig({ MANAGER_ADMIN_KEYS_JSON: '{oops' }).errors[0]).toContain('JSON invalide');
    expect(readManagerAdminConfig({ MANAGER_ADMIN_KEYS_JSON: '{}' }).errors[0]).toContain('tableau attendu');
    expect(readManagerAdminConfig({ MANAGER_ADMIN_KEYS_JSON: '[]' }).errors[0]).toContain('aucune clé');

    const leaked = readManagerAdminConfig({
      MANAGER_ADMIN_KEYS_JSON: JSON.stringify([{ ...VALID_RECORD, rawKey: RAW_KEY }]),
    });
    expect(leaked.ok).toBe(false);
    expect(leaked.errors.join(' ')).toContain('secret en clair interdit');
    expect(leaked.errors.join(' ')).not.toContain(RAW_KEY);
    expect(JSON.stringify(leaked)).not.toContain(RAW_KEY);

    const badScopes = readManagerAdminConfig({ MANAGER_ADMIN_KEYS_JSON: JSON.stringify([{ ...VALID_RECORD, scopes: [42] }]) });
    expect(badScopes.ok).toBe(false);
    expect(badScopes.errors[0]).toContain('scopes invalides');
  });

  it('produit un rapport prêt ou listant les manques sans aucune valeur secrète', () => {
    const ready = webConfigReport({
      MANAGER_URL: 'https://manager.example.test',
      MANAGER_API_KEY: 'super-secret-api-key',
      MANAGER_ADMIN_KEYS_JSON: JSON.stringify([VALID_RECORD]),
    });
    expect(ready).toEqual({ ready: true, errors: [] });

    const incomplete = webConfigReport({ MANAGER_API_KEY: 'super-secret-api-key' });
    expect(incomplete.ready).toBe(false);
    expect(incomplete.errors).toEqual(expect.arrayContaining(['MANAGER_URL manquant', 'MANAGER_ADMIN_KEYS_JSON manquant']));
    expect(JSON.stringify(incomplete)).not.toContain('super-secret-api-key');
  });
});
