import { describe, expect, it } from 'vitest';
import { defineModule } from './module';
import { resolveLoadOrder } from './resolve';

const mod = (id: string, dependsOn: string[] = []) => defineModule({ id, name: id, version: '1.0.0', dependsOn });

describe('defineModule', () => {
  it('applique les valeurs par défaut', () => {
    const m = mod('logs');
    expect(m.premium).toBe(false);
    expect(m.defaultEnabled).toBe(true);
    expect(m.commands).toEqual([]);
  });
  it('rejette un manifeste invalide', () => {
    expect(() => defineModule({ id: 'Bad Id', name: 'x', version: '1' })).toThrow(/invalide/);
  });
});

describe('resolveLoadOrder', () => {
  it('charge les dépendances en premier', () => {
    const { order } = resolveLoadOrder([mod('moderation', ['logs']), mod('logs')]);
    expect(order.map((m) => m.id)).toEqual(['logs', 'moderation']);
  });
  it('écarte un module à dépendance manquante sans bloquer les autres', () => {
    const { order, rejected } = resolveLoadOrder([mod('aa', ['absent']), mod('bb')]);
    expect(order.map((m) => m.id)).toEqual(['bb']);
    expect(rejected[0]?.id).toBe('aa');
  });
  it('détecte les cycles', () => {
    const { order, rejected } = resolveLoadOrder([mod('aa', ['bb']), mod('bb', ['aa']), mod('cc')]);
    expect(order.map((m) => m.id)).toEqual(['cc']);
    expect(rejected.map((r) => r.id).sort()).toEqual(['aa', 'bb']);
  });
});
