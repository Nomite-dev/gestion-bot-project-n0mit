import { describe, expect, it } from 'vitest';
import { addManagerAccessKey, createManagerAdminStore, listManagerAudit, performManagerAdminAction } from './manager-admin';
import { parseManagerHealth } from './manager-client';
import { normalizeManagerModules } from './module-health';
import { describeDeployment, parseAuditEntries, parsePlatformEvents } from './panel-state';

describe('V1.1-B — événements unifiés et audit panel', () => {
  it('remonte une mutation licence corrélée et masque les secrets côté audit et événement', () => {
    const store = createManagerAdminStore();
    addManagerAccessKey(store, { id: 'ops-1', rawKey: 'ops-key', scopes: ['licences.manage', 'audit.read'] });
    const out = performManagerAdminAction(store, {
      rawKey: 'ops-key',
      correlationId: 'corr-licence-1',
      action: 'licence.suspend',
      target: 'lic-9',
      metadata: { reason: 'fraude', token: 'NE-JAMAIS-ECRIRE', note: 'Bearer abc.def.ghi' },
      now: 1700000000000,
    });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.result.state).toBe('SUSPENDED');
    expect(out.event.correlationId).toBe('corr-licence-1');
    expect(out.event.source).toBe('manager');
    expect(out.event.status).toBe('succeeded');
    expect(out.event.type).toBe('admin.licence.suspend');
    expect(out.entry.metadata.token).toBe('[masqué]');
    const serialized = JSON.stringify({ audit: store.audit, events: store.events });
    expect(serialized).not.toContain('NE-JAMAIS-ECRIRE');
    expect(serialized).not.toContain('abc.def.ghi');
    const listed = listManagerAudit(store, 'ops-key');
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    expect(listed.events).toHaveLength(1);
    expect(listed.events[0]?.correlationId).toBe('corr-licence-1');
    const resumed = performManagerAdminAction(store, { rawKey: 'ops-key', action: 'licence.resume', target: 'lic-9' });
    expect(resumed.ok && resumed.result.state).toBe('ACTIVE');
  });

  it('journalise aussi les refus en événement masqué', () => {
    const store = createManagerAdminStore();
    addManagerAccessKey(store, { id: 'bot-1', rawKey: 'bot-key', scopes: ['bots.manage'] });
    const denied = performManagerAdminAction(store, { rawKey: 'bot-key', action: 'licence.suspend', target: 'lic-9', metadata: { token: 'SECRET-REFUS' } });
    expect(denied.ok).toBe(false);
    expect(store.events).toHaveLength(1);
    expect(store.events[0]?.status).toBe('denied');
    expect(JSON.stringify(store.events)).not.toContain('SECRET-REFUS');
  });

  it('conserve version, révision et modules réels dans la santé manager', () => {
    const parsed = parseManagerHealth(200, {
      ok: true, connected: true, guilds: 2, pingMs: 80, status: 'ok',
      version: '0.1.1', revision: 'abc123def', startedAt: '2026-12-20T09:00:00.000Z', uptimeSec: 3600,
      modules: [{ id: 'logs', version: '1.2.0', cut: false }, { id: 'tickets', version: '1.0.0', cut: true, error: 'permission manquante' }],
      errors: ['tickets : permission manquante'],
    });
    expect(parsed.ok).toBe(true);
    expect(parsed.version).toBe('0.1.1');
    expect(parsed.revision).toBe('abc123def');
    expect(parsed.uptimeSec).toBe(3600);
    expect(parsed.modules).toHaveLength(2);
    const view = normalizeManagerModules(parsed);
    expect(view.cutCount).toBe(1);
    expect(view.errors).toContain('tickets : permission manquante');
    const deployment = describeDeployment(parsed, { ready: true, version: '1.0.0' });
    expect(deployment.bot.version).toBe('0.1.1');
    expect(deployment.bot.revision).toBe('abc123def');
    expect(deployment.bot.status).toBe('ok');
    expect(deployment.panel.status).toBe('ready');
  });

  it('masque à l’affichage les entrées d’audit et événements hérités', () => {
    const data = {
      entries: [{ action: 'x', metadata: { token: 'abc', note: 'Bearer zzz.yyy' } }],
      events: [{ type: 'admin.x', correlationId: 'c1', payload: { secret: 's', note: 'password: p' } }],
    };
    const entries = JSON.stringify(parseAuditEntries(data));
    expect(entries).not.toContain('abc');
    expect(entries).not.toContain('zzz.yyy');
    const events = parsePlatformEvents(data);
    expect(events).toHaveLength(1);
    expect(events[0]?.correlationId).toBe('c1');
    expect(JSON.stringify(events)).not.toContain('password: p');
  });
});
