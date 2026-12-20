import { describe, expect, it } from 'vitest';
import { AutomationEngine, type AutomationDefinition, type AutomationEvent } from './engine';
import {
  AutomationActionExecutor,
  InMemoryAutomationIdempotencyStore,
  InMemoryAutomationJournal,
  sanitizeAutomationMetadata,
  redactAutomationText,
} from './actions';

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
    payload: { content: 'hello world' },
    ...overrides,
  };
}

function automation(overrides: Partial<AutomationDefinition> = {}): AutomationDefinition {
  return {
    id: 'auto-actions',
    botId,
    guildId,
    name: 'Actions isolées',
    enabled: true,
    trigger: { type: 'message_create', contains: 'hello' },
    conditions: [],
    actions: [
      { id: 'a1', type: 'reply', config: { channelId: 'c1', token: 'supersecret' } },
      { id: 'a2', type: 'role', config: { roleId: 'r1' } },
      { id: 'a3', type: 'log', config: { channelId: 'c-logs', webhookSecret: 'abc' } },
    ],
    ...overrides,
  };
}

describe('V2-06 — actions d’automatisations isolées, idempotentes et auditées', () => {
  it('exécute chaque action de façon isolée malgré l’échec de l’une d’elles', async () => {
    const calls: string[] = [];
    const journal = new InMemoryAutomationJournal();
    const executor = new AutomationActionExecutor({
      journal,
      idempotency: new InMemoryAutomationIdempotencyStore(),
      clock: () => new Date('2026-12-20T12:00:00Z'),
      handlers: {
        reply: async () => { calls.push('reply'); return { ok: true, detail: 'Message envoyé', metadata: { token: 'hidden-token', channelId: 'c1' } }; },
        role: async () => { calls.push('role'); throw new Error('Discord indisponible Bearer tok123'); },
        log: async () => { calls.push('log'); return { ok: true, detail: 'Journalisé' }; },
      },
    });
    const res = await executor.execute({ automation: automation(), event: event() });
    expect(res.outcomes.map((o) => o.status)).toEqual(['ok', 'failed', 'ok']);
    expect(calls).toEqual(['reply', 'role', 'log']);
    expect(res.outcomes[1]?.error).toContain('[REDACTED]');
    const entries = journal.list(10);
    expect(entries.length).toBe(3);
    expect(entries.every((e) => e.automationId === 'auto-actions')).toBe(true);
    expect(entries.some((e) => e.status === 'failed')).toBe(true);
    const replyEntry = entries.find((e) => e.actionId === 'a1');
    expect(replyEntry?.metadata?.token).toBe('[REDACTED]');
    expect(replyEntry?.status).toBe('ok');
  });

  it('est idempotente pour une même action et un même événement, y compris avec une nouvelle instance', async () => {
    const calls: string[] = [];
    const journal = new InMemoryAutomationJournal();
    const idempotency = new InMemoryAutomationIdempotencyStore();
    const handlers = {
      reply: async () => { calls.push('reply'); return { ok: true, detail: 'Message envoyé' }; },
      role: async () => { calls.push('role'); return { ok: true }; },
      log: async () => { calls.push('log'); return { ok: true }; },
    };
    const first = new AutomationActionExecutor({ journal, idempotency, handlers, clock: () => new Date('2026-12-20T12:00:00Z') });
    const r1 = await first.execute({ automation: automation(), event: event() });
    expect(r1.outcomes.map((o) => o.status)).toEqual(['ok', 'ok', 'ok']);
    expect(calls.length).toBe(3);
    const second = new AutomationActionExecutor({ journal, idempotency, handlers, clock: () => new Date('2026-12-20T12:01:00Z') });
    const r2 = await second.execute({ automation: automation(), event: event() });
    expect(r2.outcomes.map((o) => o.status)).toEqual(['skipped', 'skipped', 'skipped']);
    expect(r2.outcomes.every((o) => o.detail === 'already_executed')).toBe(true);
    expect(calls.length).toBe(3);
    const entries = journal.list(20);
    expect(entries.length).toBe(6);
    expect(entries.filter((e) => e.status === 'skipped').length).toBe(3);
  });

  it('audite les actions dans le journal et la vue panel avec secrets masqués', async () => {
    const journal = new InMemoryAutomationJournal();
    const executor = new AutomationActionExecutor({
      journal,
      clock: () => new Date('2026-12-20T12:00:00Z'),
      handlers: {
        reply: async () => ({ ok: true, detail: 'ok avec Bearer xyz987', metadata: { authorization: 'Bearer xyz987', channelId: 'c1' } }),
        role: async () => ({ ok: false, detail: 'refusé' }),
        log: async () => ({ ok: true }),
      },
    });
    await executor.execute({ automation: automation(), event: event() });
    const panel = journal.panelView(10);
    expect(panel.title).toBe('Journal des automatisations');
    expect(panel.entries.length).toBe(3);
    const serialized = JSON.stringify(panel);
    expect(serialized).not.toContain('xyz987');
    expect(serialized).not.toContain('supersecret');
    expect(serialized).toContain('[REDACTED]');
    expect(redactAutomationText('token=abc123')).toContain('[REDACTED]');
    expect(sanitizeAutomationMetadata({ nested: { api_key: 'k' } })).toEqual({ nested: { api_key: '[REDACTED]' } });
  });

  it('s’intègre au moteur avec exécution isolée et anti-boucle', async () => {
    const journal = new InMemoryAutomationJournal();
    const calls: string[] = [];
    const executor = new AutomationActionExecutor({
      journal,
      clock: () => new Date('2026-12-20T12:00:00Z'),
      handlers: {
        reply: async () => { calls.push('reply'); return { ok: true, emit: [{ type: 'message_create', payload: { content: 'hello echo' } }] }; },
        role: async () => ({ ok: true }),
        log: async () => ({ ok: true }),
      },
    });
    const engine = new AutomationEngine({ runner: executor.run, clock: () => new Date('2026-12-20T12:00:00Z'), maxDepth: 3 });
    const report = await engine.dispatch(event(), [automation({ cooldownMs: 0, maxRunsPerWindow: 100 })]);
    expect(report.executed).toBe(1);
    expect(report.blockedLoops).toBeGreaterThanOrEqual(1);
    expect(report.results.some((r) => r.reason === 'self_loop')).toBe(true);
    expect(calls).toEqual(['reply']);
    expect(journal.list(10).length).toBe(3);
  });
});
