import { describe, expect, it } from 'vitest';
import {
  addManagerAccessKey,
  createManagerAdminStore,
  listManagerAudit,
  parseManagerAdminKeys,
  performManagerAdminAction,
} from './manager-admin';

function seeded() {
  const store = createManagerAdminStore();
  addManagerAccessKey(store, { id: 'ops-1', rawKey: 'ops-secret-key', scopes: ['bots.manage', 'modules.manage', 'audit.read'] });
  addManagerAccessKey(store, { id: 'sec-1', rawKey: 'sec-secret-key', scopes: ['keys.revoke', 'audit.read'] });
  addManagerAccessKey(store, { id: 'bot-1', rawKey: 'bot-secret-key', scopes: ['bots.manage'] });
  return store;
}

describe('web — admin manager, permissions, clés révocables et audit masqué', () => {
  it('autorise une action sensible et masque les secrets dans l’audit', () => {
    const store = seeded();
    const out = performManagerAdminAction(store, {
      rawKey: 'ops-secret-key',
      action: 'bot.restart',
      target: 'srv-bot-1',
      guildId: '1234567890',
      metadata: { raison: 'redémarrage planifié', token: 'NE-JAMAIS-ECRIRE', nested: { password: 'hunter2', ok: true } },
      now: 1700000000000,
    });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.entry.actorId).toBe('ops-1');
    expect(out.entry.severity).toBe('warning');
    expect(out.entry.metadata.token).toBe('[masqué]');
    expect((out.entry.metadata.nested as Record<string, unknown>).password).toBe('[masqué]');
    expect((out.entry.metadata.nested as Record<string, unknown>).ok).toBe(true);
    expect(JSON.stringify(store.audit)).not.toContain('NE-JAMAIS-ECRIRE');
    expect(out.line).toContain('bot.restart');
  });

  it('refuse une permission manquante et journalise le refus', () => {
    const store = seeded();
    const out = performManagerAdminAction(store, { rawKey: 'bot-secret-key', action: 'key.revoke', target: 'sec-1', now: 1000 });
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.status).toBe(403);
    expect(out.reason).toBe('permission manquante');
    expect(out.missing).toEqual(['keys.revoke']);
    expect(store.audit).toHaveLength(1);
    expect(store.audit[0]?.metadata.outcome).toBe('refusé');
  });

  it('révoque une clé puis bloque toute action avec cette clé', () => {
    const store = seeded();
    const revoked = performManagerAdminAction(store, {
      rawKey: 'sec-secret-key',
      action: 'key.revoke',
      target: 'bot-1',
      metadata: { raison: 'départ collaborateur', apiKey: 'secret-en-clair' },
      now: 2000,
    });
    expect(revoked.ok).toBe(true);
    if (!revoked.ok) return;
    expect(revoked.result.keyId).toBe('bot-1');
    expect(revoked.entry.severity).toBe('critical');
    expect(JSON.stringify(revoked.entry)).not.toContain('secret-en-clair');
    const denied = performManagerAdminAction(store, { rawKey: 'bot-secret-key', action: 'bot.stop', now: 3000 });
    expect(denied.ok).toBe(false);
    if (denied.ok) return;
    expect(denied.status).toBe(401);
    expect(denied.reason).toBe('clé révoquée');
  });

  it('refuse clé absente, clé inconnue, action inconnue et protège la lecture audit', () => {
    const store = seeded();
    expect(performManagerAdminAction(store, { rawKey: '', action: 'bot.stop' })).toMatchObject({ ok: false, status: 401 });
    expect(performManagerAdminAction(store, { rawKey: 'mauvaise-cle', action: 'bot.stop' })).toMatchObject({ ok: false, status: 401, reason: 'empreinte invalide' });
    expect(performManagerAdminAction(store, { rawKey: 'ops-secret-key', action: 'action.inconnue' as never })).toMatchObject({ ok: false, status: 400 });
    expect(listManagerAudit(store, 'bot-secret-key')).toMatchObject({ ok: false, status: 403 });
    performManagerAdminAction(store, { rawKey: 'ops-secret-key', action: 'module.toggle', target: 'logs', metadata: { enabled: false }, now: 1000 });
    const listed = listManagerAudit(store, 'ops-secret-key', 10, 2000);
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    expect(listed.entries).toHaveLength(2);
    expect(listed.entries[0]?.action).toBe('module.toggle');
    expect(listed.entries[1]?.metadata.reason).toBe('empreinte invalide');
  });

  it('parse les clés d’environnement sans planter et ignore les entrées invalides', () => {
    expect(parseManagerAdminKeys(undefined)).toEqual([]);
    expect(parseManagerAdminKeys('{pas du json')).toEqual([]);
    expect(parseManagerAdminKeys(JSON.stringify([{ id: 'k1', fingerprint: 'a'.repeat(64), scopes: ['*'] }, { id: 'bad' }]))).toHaveLength(1);
  });
});
