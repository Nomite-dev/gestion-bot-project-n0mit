import { describe, expect, it } from 'vitest';
import { RaidState, SlidingCounter, assess, effectiveAction, escalate, isExempt } from './detector';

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

describe('assess (seuils et urgence)', () => {
  it('ne déclenche pas sous le seuil (faux positifs exclus)', () => {
    const v = assess(2, 3);
    expect(v.hit).toBe(false);
    expect(v.urgency).toBe('calme');
    expect(assess(0, 8).hit).toBe(false);
    expect(assess(7, 8).hit).toBe(false);
    expect(assess(7, 8).urgency).toBe('vigilance');
  });

  it('déclenche exactement au seuil en alerte', () => {
    const v = assess(8, 8);
    expect(v.hit).toBe(true);
    expect(v.urgency).toBe('alerte');
    expect(v.ratio).toBe(1);
  });

  it('passe en critique à deux fois le seuil', () => {
    expect(assess(15, 8).urgency).toBe('alerte');
    const v = assess(16, 8);
    expect(v.hit).toBe(true);
    expect(v.urgency).toBe('critique');
  });

  it('tolère un seuil nul ou négatif sans planter', () => {
    const v = assess(1, 0);
    expect(v.limit).toBe(1);
    expect(v.hit).toBe(true);
    expect(assess(-4, 3).count).toBe(0);
  });
});

describe('actions graduées', () => {
  it('ne monte pas d’un cran en alerte simple', () => {
    expect(escalate('quarantine', 'alerte')).toBe('quarantine');
    expect(escalate('timeout', 'alerte')).toBe('timeout');
  });

  it('monte en critique : quarantaine vers exclusion, exclusion vers expulsion', () => {
    expect(escalate('quarantine', 'critique')).toBe('timeout');
    expect(escalate('timeout', 'critique')).toBe('kick');
    expect(escalate('kick', 'critique')).toBe('kick');
  });

  it('ne sanctionne jamais quand l’action configurée est alerte seule', () => {
    expect(escalate('alert', 'critique')).toBe('alert');
    expect(effectiveAction('alert', 'critique', { hasQuarantineRole: false })).toBe('alert');
  });

  it('sans rôle de quarantaine, retombe sur alerte seule', () => {
    expect(effectiveAction('quarantine', 'alerte', { hasQuarantineRole: false })).toBe('alert');
    expect(effectiveAction('quarantine', 'alerte', { hasQuarantineRole: true })).toBe('quarantine');
  });
});

describe('isExempt (cibles protégées)', () => {
  it('épargne les bots, le propriétaire, le bot lui-même et la liste de confiance', () => {
    const opts = { ownerId: 'owner', botId: 'bot', whitelist: ['ami'] };
    expect(isExempt({ id: 'x', isBot: true }, opts)).toBe(true);
    expect(isExempt({ id: 'owner' }, opts)).toBe(true);
    expect(isExempt({ id: 'bot' }, opts)).toBe(true);
    expect(isExempt({ id: 'ami' }, opts)).toBe(true);
  });

  it('n’épargne pas un membre ordinaire', () => {
    expect(isExempt({ id: 'inconnu' }, { ownerId: 'owner', botId: 'bot', whitelist: ['ami'] })).toBe(false);
  });
});

describe('RaidState.remaining', () => {
  it('renvoie le temps restant puis zéro', () => {
    const r = new RaidState();
    r.start('g', 10_000, 0);
    expect(r.remaining('g', 4_000)).toBe(6_000);
    expect(r.remaining('g', 10_000)).toBe(0);
  });
});
