import { describe, expect, it } from 'vitest';
import { createPlatformEvent, maskEventText, resolveCorrelationId, sanitizePlatformPayload } from './platform-event';

describe('PlatformEvent — contrat unifié', () => {
  it('génère un événement corrélé, typé et daté', () => {
    const event = createPlatformEvent({ type: 'guild.config.update', correlationId: 'corr-42', source: 'manager', status: 'succeeded', actorId: 'ops-1', target: 'g-1', guildId: 'g-1', payload: { enabled: true } }, 1700000000000);
    expect(event.correlationId).toBe('corr-42');
    expect(event.source).toBe('manager');
    expect(event.status).toBe('succeeded');
    expect(event.occurredAt).toBe(new Date(1700000000000).toISOString());
    expect(event.payload.enabled).toBe(true);
    expect(resolveCorrelationId('  corr-x  ')).toBe('corr-x');
    expect(resolveCorrelationId()).toMatch(/^corr-/);
  });
  it('masque les clés sensibles, les Bearer et les secrets en texte libre', () => {
    const event = createPlatformEvent({ type: 'module.toggle', payload: { token: 'NE-PAS-ECRIRE', nested: { apiKey: 'sk-live', note: 'Bearer abc.def.ghi' }, raison: 'password: hunter2' }, error: 'échec Authorization: Bearer zzz' });
    const text = JSON.stringify(event);
    expect(text).not.toContain('NE-PAS-ECRIRE');
    expect(text).not.toContain('sk-live');
    expect(text).not.toContain('abc.def.ghi');
    expect(text).not.toContain('hunter2');
    expect(text).not.toContain('Bearer zzz');
    expect(event.payload.token).toBe('[masqué]');
    expect((event.payload.nested as Record<string, unknown>).apiKey).toBe('[masqué]');
    expect(maskEventText('token: secret-value')).not.toContain('secret-value');
    expect(sanitizePlatformPayload({ ok: true })).toEqual({ ok: true });
  });
  it('refuse un type vide', () => {
    expect(() => createPlatformEvent({ type: '  ' })).toThrow();
  });
});
