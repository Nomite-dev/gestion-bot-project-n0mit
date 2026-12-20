import { describe, expect, it } from 'vitest';
import { AutomationEngine, conditionsMatch, evaluateCondition, triggerMatches, type AutomationDefinition, type AutomationEvent, type AutomationRunner } from './engine';

const botId = 'bot-1';
const guildId = 'guild-1';

function event(overrides: Partial<AutomationEvent> = {}): AutomationEvent {
  return {
    id: 'evt-1',
    type: 'message_create',
    botId,
    guildId,
    occurredAt: new Date('2026-12-20T12:00:00Z'),
    actorId: 'u1',
    channelId: 'c1',
    payload: { content: 'Bonjour tout le monde', level: 5, roles: ['membre'], user: { admin: true } },
    ...overrides,
  };
}

function auto(overrides: Partial<AutomationDefinition> = {}): AutomationDefinition {
  return {
    id: 'auto-1',
    botId,
    guildId,
    name: 'Auto test',
    enabled: true,
    trigger: { type: 'message_create', contains: 'bonjour' },
    conditions: [{ field: 'user.admin', operator: 'equals', value: true }],
    actions: [{ id: 'a1', type: 'log', config: {} }],
    ...overrides,
  };
}

describe('V2-05 — moteur d’automatisations', () => {
  it('déclenche une automatisation dont le déclencheur et les conditions correspondent', async () => {
    const calls: string[] = [];
    const runner: AutomationRunner = ({ automation }) => {
      calls.push(automation.id);
      return { outcomes: [{ actionId: 'a1', type: 'log', status: 'ok' }] };
    };
    const engine = new AutomationEngine({ runner, clock: () => new Date('2026-12-20T12:00:00Z') });
    const report = await engine.dispatch(event(), [auto()]);
    expect(report.executed).toBe(1);
    expect(calls).toEqual(['auto-1']);
    expect(report.results[0]?.outcomes?.[0]?.status).toBe('ok');
    expect(triggerMatches(auto().trigger, event())).toBe(true);
    expect(triggerMatches({ type: 'message_create', contains: 'absent' }, event())).toBe(false);
    expect(triggerMatches({ type: 'member_join' }, event())).toBe(false);
  });

  it('évalue les conditions avancées sans déclencher si une condition échoue', async () => {
    const source = { content: 'Bonjour monde', level: 5, roles: ['membre', 'vip'], user: { admin: true } };
    expect(evaluateCondition({ field: 'content', operator: 'contains', value: 'monde' }, source)).toBe(true);
    expect(evaluateCondition({ field: 'content', operator: 'starts_with', value: 'Bonjour' }, source)).toBe(true);
    expect(evaluateCondition({ field: 'level', operator: 'gt', value: 4 }, source)).toBe(true);
    expect(evaluateCondition({ field: 'level', operator: 'in', value: [4, 5] }, source)).toBe(true);
    expect(evaluateCondition({ field: 'user.admin', operator: 'exists' }, source)).toBe(true);
    expect(evaluateCondition({ field: 'missing', operator: 'exists' }, source)).toBe(false);
    const definitions = [auto({ conditions: [{ field: 'user.admin', operator: 'equals', value: true }, { field: 'level', operator: 'gt', value: 10 }] })];
    const engine = new AutomationEngine({ clock: () => new Date('2026-12-20T12:00:00Z') });
    const report = await engine.dispatch(event(), definitions);
    expect(report.executed).toBe(0);
    expect(report.skipped).toBe(1);
    expect(report.results[0]?.reason).toBe('conditions');
    expect(conditionsMatch(auto().conditions, event())).toBe(true);
  });

  it('bloque les boucles par auto-déclenchement et par profondeur maximale', async () => {
    const runner: AutomationRunner = () => ({
      outcomes: [{ actionId: 'a1', type: 'log', status: 'ok' }],
      followUps: [{ type: 'message_create', payload: { content: 'bonjour boucle', user: { admin: true } } }],
    });
    const engine = new AutomationEngine({ runner, clock: () => new Date('2026-12-20T12:00:00Z'), maxDepth: 2 });
    const report = await engine.dispatch(event(), [auto({ cooldownMs: 0, maxRunsPerWindow: 100 })]);
    expect(report.executed).toBe(1);
    expect(report.blockedLoops).toBeGreaterThanOrEqual(1);
    expect(report.results.some((r) => r.reason === 'self_loop')).toBe(true);
    const tooDeep = await engine.dispatch(event({ id: 'deep', depth: 3 }), [auto({ cooldownMs: 0, maxRunsPerWindow: 100 })]);
    expect(tooDeep.blockedLoops).toBe(1);
    expect(tooDeep.results[0]?.reason).toBe('max_depth');
  });

  it('applique le cooldown et la limite de débit', async () => {
    let now = new Date('2026-12-20T12:00:00Z').getTime();
    const ran: string[] = [];
    const engine = new AutomationEngine({
      clock: () => new Date(now),
      runner: ({ event: evt }) => { ran.push(evt.id); return { outcomes: [] }; },
    });
    const definition = auto({ id: 'auto-cd', cooldownMs: 1000, maxRunsPerWindow: 2, windowMs: 5000 });
    const first = await engine.dispatch(event({ id: 'e1' }), [definition]);
    expect(first.executed).toBe(1);
    now += 500;
    const second = await engine.dispatch(event({ id: 'e2' }), [definition]);
    expect(second.executed).toBe(0);
    expect(second.results[0]?.reason).toBe('cooldown');
    now += 600;
    const third = await engine.dispatch(event({ id: 'e3' }), [definition]);
    expect(third.executed).toBe(1);
    now += 1000;
    const fourth = await engine.dispatch(event({ id: 'e4' }), [definition]);
    expect(fourth.executed).toBe(0);
    expect(fourth.results[0]?.reason).toBe('rate_limited');
    now += 4000;
    const fifth = await engine.dispatch(event({ id: 'e5' }), [definition]);
    expect(fifth.executed).toBe(1);
    expect(ran).toEqual(['e1', 'e3', 'e5']);
  });

  it('ignore les automatisations désactivées et déduplique les événements identiques', async () => {
    const engine = new AutomationEngine({ clock: () => new Date('2026-12-20T12:00:00Z') });
    const disabled = await engine.dispatch(event(), [auto({ enabled: false })]);
    expect(disabled.executed).toBe(0);
    expect(disabled.results.length).toBe(0);
    const runner: AutomationRunner = () => ({ outcomes: [], followUps: [{ id: 'evt-1', type: 'message_create', payload: { content: 'bonjour', user: { admin: true } } }] });
    const looping = new AutomationEngine({ runner, clock: () => new Date('2026-12-20T12:00:00Z') });
    const report = await looping.dispatch(event(), [auto({ cooldownMs: 0, maxRunsPerWindow: 100 })]);
    expect(report.results.some((r) => r.reason === 'duplicate_event')).toBe(true);
  });
});
