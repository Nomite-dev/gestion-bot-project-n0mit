import { describe, expect, it } from 'vitest';
import { AutomationActionExecutor, InMemoryAutomationJournal } from './actions';
import { AutomationEngine, type AutomationDefinition } from './engine';
import {
  AutomationRuntime,
  memberJoinToAutomationEvent,
  messageToAutomationEvent,
  roleAddToAutomationEvent,
  ticketOpenToAutomationEvent,
} from './discord-runtime';

const def = (over: Partial<AutomationDefinition> = {}): AutomationDefinition => ({
  id: 'a1', botId: 'bot-1', guildId: 'g1', name: 'Accueil', trigger: { type: 'message_create' }, conditions: [],
  actions: [{ id: 'act1', type: 'log', config: {} }], cooldownMs: 0, maxRunsPerWindow: 100, ...over,
});
const message = (over: Record<string, unknown> = {}) => ({ id: 'm1', guildId: 'g1', channelId: 'c1', content: 'bonjour', author: { id: 'u1', bot: false }, createdAt: new Date('2026-12-20T12:00:00Z'), ...over });

describe('V2-11 — runtime automatisations et centre admin', () => {
  it('adapte les événements Discord clés et ignore les messages de bots', () => {
    const ev = messageToAutomationEvent(message() as never, 'bot-1');
    expect(ev).toMatchObject({ id: 'discord:message:m1', type: 'message_create', botId: 'bot-1', guildId: 'g1', channelId: 'c1', actorId: 'u1', payload: { content: 'bonjour', messageId: 'm1' } });
    expect(messageToAutomationEvent(message({ author: { id: 'b', bot: true } }) as never, 'bot-1')).toBeNull();
    expect(messageToAutomationEvent(message({ guildId: null }) as never, 'bot-1')).toBeNull();
    expect(memberJoinToAutomationEvent({ guildId: 'g1', memberId: 'u2', joinedAt: 123 }, 'bot-1')).toMatchObject({ type: 'member_join', actorId: 'u2', payload: { memberId: 'u2' } });
    expect(roleAddToAutomationEvent({ guildId: 'g1', userId: 'u2', roleId: 'r1', at: 456 }, 'bot-1')).toMatchObject({ type: 'role_add', payload: { userId: 'u2', roleId: 'r1' } });
    expect(ticketOpenToAutomationEvent({ guildId: 'g1', channelId: 'c9', ticketId: 't1', userId: 'u2' }, 'bot-1')).toMatchObject({ type: 'ticket_open', channelId: 'c9', payload: { ticketId: 't1' } });
  });

  it('exécute une automatisation sur message humain, déduplique et alimente le centre admin', async () => {
    const journal = new InMemoryAutomationJournal();
    const executor = new AutomationActionExecutor({ journal, handlers: { log: () => ({ ok: true, detail: 'log ok' }) } });
    const engine = new AutomationEngine({ runner: executor.run, clock: () => new Date('2026-12-20T12:00:00Z'), maxDepth: 3 });
    const runtime = new AutomationRuntime({ botId: 'bot-1', engine, journal, definitions: () => [def()], clock: () => new Date('2026-12-20T12:00:00Z') });
    const report = await runtime.handleMessageCreate(message() as never);
    expect(report?.executed).toBe(1);
    expect(journal.list(10)).toHaveLength(1);
    expect(await runtime.handleMessageCreate(message() as never)).toBeNull();
    expect(await runtime.handleMessageCreate(message({ id: 'm2', author: { id: 'b', bot: true } }) as never)).toBeNull();
    const snap = runtime.panelSnapshot(10);
    expect(snap).toMatchObject({ title: 'Centre admin — Automatisations', botId: 'bot-1', enabled: true, automationsLoaded: 1 });
    expect(snap.status).toMatchObject({ eventsReceived: 1, dispatched: 1, executed: 1, ignoredDuplicates: 1, ignoredBotMessages: 1 });
    expect(snap.journal[0]).toMatchObject({ status: 'ok', detail: 'log ok' });
  });

  it('bloque les boucles auto-générées par le garde-fou du moteur', async () => {
    const journal = new InMemoryAutomationJournal();
    const executor = new AutomationActionExecutor({
      journal,
      handlers: { reply: () => ({ ok: true, emit: [{ type: 'message_create', payload: { content: 'echo' } }] }) },
    });
    const engine = new AutomationEngine({ runner: executor.run, clock: () => new Date('2026-12-20T12:00:00Z'), maxDepth: 3 });
    const runtime = new AutomationRuntime({ botId: 'bot-1', engine, journal, definitions: () => [def({ actions: [{ id: 'r1', type: 'reply', config: {} }] })] });
    const report = await runtime.handleMessageCreate(message() as never);
    expect(report?.executed).toBe(1);
    expect(report?.blockedLoops).toBeGreaterThanOrEqual(1);
    expect(report?.results.some((r) => r.reason === 'self_loop')).toBe(true);
    expect(journal.list(10)).toHaveLength(1);
  });

  it('couvre member_join, role_add et ticket_open puis isole une panne de chargement', async () => {
    const definitions: AutomationDefinition[] = [
      def({ id: 'welcome', trigger: { type: 'member_join' } }),
      def({ id: 'autorole', trigger: { type: 'role_add' } }),
      def({ id: 'ticket', trigger: { type: 'ticket_open' } }),
    ];
    const engine = new AutomationEngine({ clock: () => new Date('2026-12-20T12:00:00Z') });
    const runtime = new AutomationRuntime({ botId: 'bot-1', engine, definitions: () => definitions, clock: () => new Date('2026-12-20T12:00:00Z') });
    expect((await runtime.handleMemberJoin({ guildId: 'g1', memberId: 'u1' }))?.executed).toBe(1);
    expect((await runtime.handleRoleAdd({ guildId: 'g1', userId: 'u1', roleId: 'r1' }))?.executed).toBe(1);
    expect((await runtime.handleTicketOpen({ guildId: 'g1', channelId: 'c1', ticketId: 't1' }))?.executed).toBe(1);
    expect(runtime.status()).toMatchObject({ eventsReceived: 3, dispatched: 3, executed: 3 });

    const broken = new AutomationRuntime({ botId: 'bot-1', engine, definitions: () => { throw new Error('base indisponible'); } });
    await expect(broken.handleMessageCreate(message({ id: 'm9' }) as never)).resolves.toBeNull();
    expect(broken.status()).toMatchObject({ failed: 1, lastError: 'base indisponible' });
    broken.setEnabled(false);
    expect(broken.panelSnapshot().enabled).toBe(false);
    await broken.handleMessageCreate(message({ id: 'm10' }) as never);
    expect(broken.status().ignoredWhileDisabled).toBe(1);
  });

  it('précharge les définitions actives pour le centre admin sans attendre un événement', async () => {
    const runtime = new AutomationRuntime({ botId: 'bot-1', engine: new AutomationEngine(), definitions: () => [def()] });
    expect(runtime.panelSnapshot().automationsLoaded).toBe(0);
    await expect(runtime.refreshDefinitions()).resolves.toBe(1);
    expect(runtime.panelSnapshot().automationsLoaded).toBe(1);
  });
});
