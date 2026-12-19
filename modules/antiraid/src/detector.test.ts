import { describe, expect, it } from 'vitest';
import { RaidState, SlidingCounter } from './detector';

describe('SlidingCounter', () => {
  it('compte les événements dans la fenêtre', () => {
    const c = new SlidingCounter(60_000);
    expect(c.hit('g', 0)).toBe(1);
    expect(c.hit('g', 10_000)).toBe(2);
    expect(c.hit('g', 59_999)).toBe(3);
  });

  it('oublie les événements trop anciens', () => {
    const c = new SlidingCounter(60_000);
    c.hit('g', 0);
    c.hit('g', 1_000);
    expect(c.hit('g', 60_500)).toBe(2); // t=0 est expiré (60,5 s), t=1000 est encore dans la minute
  });

  it('sépare les clés', () => {
    const c = new SlidingCounter(60_000);
    c.hit('a', 0);
    expect(c.hit('b', 0)).toBe(1);
  });

  it('repart de zéro après reset', () => {
    const c = new SlidingCounter(60_000);
    c.hit('g', 0);
    c.hit('g', 1);
    c.reset('g');
    expect(c.hit('g', 2)).toBe(1);
  });

  it('prune libère les clés expirées', () => {
    const c = new SlidingCounter(1_000);
    c.hit('g', 0);
    c.prune(5_000);
    expect(c.hit('g', 5_001)).toBe(1);
  });
});

describe('RaidState', () => {
  it('reste actif pendant la durée demandée puis s’éteint', () => {
    const r = new RaidState();
    r.start('g', 10_000, 0);
    expect(r.active('g', 9_999)).toBe(true);
    expect(r.active('g', 10_000)).toBe(false);
  });

  it('peut être levé à la main', () => {
    const r = new RaidState();
    r.start('g', 10_000, 0);
    r.end('g');
    expect(r.active('g', 1)).toBe(false);
  });

  it('est inactif par défaut', () => {
    expect(new RaidState().active('g')).toBe(false);
  });
});
