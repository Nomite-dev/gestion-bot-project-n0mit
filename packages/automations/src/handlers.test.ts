import { describe, expect, it, vi } from 'vitest';
import type { AutomationDefinition, AutomationEvent } from './engine';
import {
  AutomationActionExecutor,
  InMemoryAutomationIdempotencyStore,
  InMemoryAutomationJournal,
  type AutomationActionContext,
} from './actions';
import {
  createAutomationActionHandlers,
  createPrismaAutomationAuditWriter,
  evaluateAutomationRoleHierarchy,
  renderAutomationTemplate,
  type AutomationAuditRecord,
  type AutomationAuditWriter,
  type AutomationDiscordPort,
  type AutomationRoleAssignmentResult,
} from './handlers';

const botId = 'bot-1';
const guildId = 'guild-1';

function baseEvent(overrides: Partial<AutomationEvent> = {}): AutomationEvent {
  return {
    id: 'evt-1',
    type: 'message_create',
    botId,
    guildId,
    occurredAt: new Date('2026-12-20T15:00:00Z'),
    actorId: 'u1',
    channelId: 'c1',
    payload: { content: 'bonjour' },
    ...overrides,
  };
}

function baseAutomation(actions: AutomationDefinition['actions']): AutomationDefinition {
  return {
    id: 'auto-v212',
    botId,
    guildId,
    name: 'Veille',
    enabled: true,
    trigger: { type: 'message_create', contains: 'bonjour' },
    conditions: [],
    actions,
    cooldownMs: 0,
    maxRunsPerWindow: 100,
  };
}

function fakeDiscord() {
  const channelAlerts: { guildId: string; channelId: string; content: string }[] = [];
  const dmAlerts: { guildId: string; userId: string; content: string }[] = [];
  const roleAssignments: { guildId: string; userId: string; roleId: string }[] = [];
  let roleResult: AutomationRoleAssignmentResult = { ok: true, alreadyAssigned: false, roleName: 'Membre' };
  const gateway: AutomationDiscordPort = {
    async sendChannelAlert(input) {
      channelAlerts.push(input);
      return { messageId: 'msg-' + channelAlerts.length };
    },
    async sendDirectAlert(input) {
      dmAlerts.push(input);
      return { messageId: 'dm-' + dmAlerts.length };
    },
    async assignRole(input) {
      roleAssignments.push(input);
      return roleResult;
    },
  };
  return { gateway, channelAlerts, dmAlerts, roleAssignments, setRoleResult(result: AutomationRoleAssignmentResult) { roleResult = result; } };
}

function fakeAudit() {
  const records: AutomationAuditRecord[] = [];
  const auditWriter: AutomationAuditWriter = { write(record) { records.push(record); } };
  return { auditWriter, records };
}

describe('V2-12 — handlers d’actions, hiérarchie et audit', () => {
  it('applique le garde-fou de hiérarchie avant toute attribution de rôle', () => {
    expect(evaluateAutomationRoleHierarchy({ rolePosition: 2, botHighestPosition: 5, targetHighestPosition: 3 })).toEqual({ allowed: true });
    expect(evaluateAutomationRoleHierarchy({ rolePosition: 5, botHighestPosition: 5, targetHighestPosition: 1 })).toEqual({ allowed: false, reason: 'role_not_below_bot' });
    expect(evaluateAutomationRoleHierarchy({ rolePosition: 2, botHighestPosition: 5, targetHighestPosition: 5 })).toEqual({ allowed: false, reason: 'target_not_below_bot' });
    expect(evaluateAutomationRoleHierarchy({ rolePosition: 2, botHighestPosition: 5, targetHighestPosition: 1, roleManaged: true })).toEqual({ allowed: false, reason: 'role_managed' });
    expect(evaluateAutomationRoleHierarchy({ rolePosition: 2, botHighestPosition: 5, targetHighestPosition: 1, isEveryoneRole: true })).toEqual({ allowed: false, reason: 'role_everyone' });
  });

  it('envoie une alerte salon avec variables rendues et désactive les mentions', async () => {
    const discord = fakeDiscord();
    const handlers = createAutomationActionHandlers({ gateway: discord.gateway });
    const journal = new InMemoryAutomationJournal();
    const executor = new AutomationActionExecutor({ journal, handlers, clock: () => new Date('2026-12-20T15:00:00Z') });
    const result = await executor.execute({
      automation: baseAutomation([{ id: 'a1', type: 'alert_channel', config: { channelId: 'chan-alerts', message: '[{{event.type}}] {{automation.name}} par {{actor.id}} : {{payload.content}}' } }]),
      event: baseEvent(),
    });
    expect(result.outcomes[0]).toMatchObject({ status: 'ok', detail: 'channel_alert_sent' });
    expect(discord.channelAlerts).toEqual([{ guildId, channelId: 'chan-alerts', content: '[message_create] Veille par u1 : bonjour' }]);
    expect(journal.list(5)[0]?.metadata).toMatchObject({ channelId: 'chan-alerts', messageId: 'msg-1' });
  });

  it('refuse une alerte salon sans identifiant de salon ou avec un message vide', async () => {
    const discord = fakeDiscord();
    const handlers = createAutomationActionHandlers({ gateway: discord.gateway });
    const journal = new InMemoryAutomationJournal();
    const executor = new AutomationActionExecutor({ journal, handlers });
    const result = await executor.execute({
      automation: baseAutomation([
        { id: 'a1', type: 'alert_channel', config: {} },
        { id: 'a2', type: 'alert_channel', config: { channelId: 'chan-alerts', message: '{{inconnu}}' } },
        { id: 'a3', type: 'alert_dm', config: {} },
      ]),
      event: baseEvent({ actorId: undefined, payload: {} }),
    });
    expect(result.outcomes.map((outcome) => outcome.detail)).toEqual(['missing_channel_id', 'empty_message', 'missing_user_id']);
    expect(discord.channelAlerts).toHaveLength(0);
    expect(discord.dmAlerts).toHaveLength(0);
  });

  it('envoie un DM à la cible configurée puis à l’acteur ou au membre de l’événement', async () => {
    const discord = fakeDiscord();
    const handlers = createAutomationActionHandlers({ gateway: discord.gateway });
    const journal = new InMemoryAutomationJournal();
    const executor = new AutomationActionExecutor({ journal, handlers });
    const result = await executor.execute({
      automation: baseAutomation([
        { id: 'a1', type: 'alert_dm', config: { userId: 'u42', message: 'Bonjour {{actor.id}}' } },
        { id: 'a2', type: 'alert_dm', config: { message: 'Bienvenue {{payload.memberId}}' } },
      ]),
      event: baseEvent({ actorId: undefined, payload: { memberId: 'm9' } }),
    });
    expect(result.outcomes.map((outcome) => outcome.status)).toEqual(['ok', 'ok']);
    expect(discord.dmAlerts).toEqual([
      { guildId, userId: 'u42', content: 'Bonjour' },
      { guildId, userId: 'm9', content: 'Bienvenue m9' },
    ]);
  });

  it('attribue un rôle autorisé, signale un rôle déjà présent et relaie un refus de hiérarchie', async () => {
    const discord = fakeDiscord();
    const handlers = createAutomationActionHandlers({ gateway: discord.gateway });
    const journal = new InMemoryAutomationJournal();
    const executor = new AutomationActionExecutor({ journal, handlers });
    const automation = baseAutomation([{ id: 'a1', type: 'assign_role', config: { roleId: 'r1' } }]);
    const first = await executor.execute({ automation, event: baseEvent() });
    expect(first.outcomes[0]).toMatchObject({ status: 'ok', detail: 'role_assigned' });
    expect(discord.roleAssignments).toEqual([{ guildId, userId: 'u1', roleId: 'r1' }]);
    discord.setRoleResult({ ok: true, alreadyAssigned: true, roleName: 'Membre' });
    const second = await new AutomationActionExecutor({ journal, handlers }).execute({ automation, event: baseEvent({ id: 'evt-2' }) });
    expect(second.outcomes[0]).toMatchObject({ status: 'ok', detail: 'role_already_assigned' });
    discord.setRoleResult({ ok: false, reason: 'role_not_below_bot' });
    const third = await new AutomationActionExecutor({ journal, handlers }).execute({ automation, event: baseEvent({ id: 'evt-3' }) });
    expect(third.outcomes[0]).toMatchObject({ status: 'failed', detail: 'role_not_below_bot' });
    const missing = await new AutomationActionExecutor({ journal, handlers }).execute({
      automation: baseAutomation([{ id: 'a1', type: 'assign_role', config: {} }]),
      event: baseEvent({ id: 'evt-4' }),
    });
    expect(missing.outcomes[0]).toMatchObject({ status: 'failed', detail: 'missing_role_id' });
    expect(discord.roleAssignments).toHaveLength(3);
  });

  it('journalise une action audit_log assainie avec la clé d’idempotence', async () => {
    const audit = fakeAudit();
    const handlers = createAutomationActionHandlers({ auditWriter: audit.auditWriter });
    const journal = new InMemoryAutomationJournal();
    const executor = new AutomationActionExecutor({ journal, handlers, clock: () => new Date('2026-12-20T15:00:00Z') });
    const result = await executor.execute({
      automation: baseAutomation([{ id: 'a1', type: 'audit_log', config: { action: 'automation.role_assigned', target: 'guild-1', note: 'token=abc123 attribué' } }]),
      event: baseEvent(),
    });
    expect(result.outcomes[0]).toMatchObject({ status: 'ok', detail: 'audit_logged' });
    expect(audit.records).toHaveLength(1);
    expect(audit.records[0]).toMatchObject({ actorId: 'automation:auto-v212', action: 'automation.role_assigned', target: 'guild-1' });
    const [record] = audit.records;
    expect(record?.details).toMatchObject({ automationId: 'auto-v212', eventId: 'evt-1', idempotencyKey: 'auto-v212:evt-1:a1' });
    expect(JSON.stringify(audit.records)).not.toContain('abc123');
    expect(JSON.stringify(audit.records)).toContain('[REDACTED]');
  });

  it('refuse une action audit_log invalide ou sans écrivain d’audit', async () => {
    const audit = fakeAudit();
    const journal = new InMemoryAutomationJournal();
    const withWriter = new AutomationActionExecutor({ journal, handlers: createAutomationActionHandlers({ auditWriter: audit.auditWriter }) });
    const invalid = await withWriter.execute({
      automation: baseAutomation([{ id: 'a1', type: 'audit_log', config: { action: 'action invalide !' } }]),
      event: baseEvent(),
    });
    expect(invalid.outcomes[0]).toMatchObject({ status: 'failed', detail: 'invalid_audit_action' });
    expect(audit.records).toHaveLength(0);
    const withoutWriter = new AutomationActionExecutor({ journal, handlers: createAutomationActionHandlers({}) });
    const unavailable = await withoutWriter.execute({
      automation: baseAutomation([{ id: 'a1', type: 'audit_log', config: {} }]),
      event: baseEvent(),
    });
    expect(unavailable.outcomes[0]).toMatchObject({ status: 'failed', detail: 'audit_unavailable' });
  });

  it('garantit l’idempotence des effets DM, rôle et audit pour un même événement', async () => {
    const discord = fakeDiscord();
    const audit = fakeAudit();
    const idempotency = new InMemoryAutomationIdempotencyStore();
    const journal = new InMemoryAutomationJournal();
    const automation = baseAutomation([
      { id: 'a-log', type: 'log', config: {} },
      { id: 'a-chan', type: 'alert_channel', config: { channelId: 'chan-alerts' } },
      { id: 'a-dm', type: 'alert_dm', config: {} },
      { id: 'a-role', type: 'assign_role', config: { roleId: 'r1' } },
      { id: 'a-audit', type: 'audit_log', config: {} },
    ]);
    const clock = () => new Date('2026-12-20T15:00:00Z');
    const first = new AutomationActionExecutor({ journal, idempotency, clock, handlers: createAutomationActionHandlers({ gateway: discord.gateway, auditWriter: audit.auditWriter }) });
    const r1 = await first.execute({ automation, event: baseEvent() });
    expect(r1.outcomes.map((outcome) => outcome.status)).toEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
    const second = new AutomationActionExecutor({ journal, idempotency, clock, handlers: createAutomationActionHandlers({ gateway: discord.gateway, auditWriter: audit.auditWriter }) });
    const r2 = await second.execute({ automation, event: baseEvent() });
    expect(r2.outcomes.map((outcome) => outcome.status)).toEqual(['skipped', 'skipped', 'skipped', 'skipped', 'skipped']);
    expect(r2.outcomes.every((outcome) => outcome.detail === 'already_executed')).toBe(true);
    expect(discord.channelAlerts).toHaveLength(1);
    expect(discord.dmAlerts).toHaveLength(1);
    expect(discord.roleAssignments).toHaveLength(1);
    expect(audit.records).toHaveLength(1);
  });

  it('écrit l’audit via Prisma avec cible et détails assainis', async () => {
    const create = vi.fn(async (_args: { data: Record<string, unknown> }) => ({}));
    const writer = createPrismaAutomationAuditWriter({ auditLog: { create } } as never);
    await writer.write({ actorId: 'automation:auto-1', action: 'automation.audit', target: 'Bearer tok123', details: { note: 'secret=topsecret' } });
    expect(create).toHaveBeenCalledTimes(1);
    const arg = create.mock.calls[0]?.[0];
    expect(arg?.data.actorId).toBe('automation:auto-1');
    expect(JSON.stringify(arg)).not.toContain('tok123');
    expect(JSON.stringify(arg)).not.toContain('topsecret');
    expect(JSON.stringify(arg)).toContain('[REDACTED]');
  });

  it('rend les variables de gabarit inconnues en chaîne vide', () => {
    const context: AutomationActionContext = { automation: baseAutomation([]), event: baseEvent(), action: { id: 'a1', type: 'alert_channel', config: {} }, idempotencyKey: 'k' };
    expect(renderAutomationTemplate('{{automation.name}}/{{event.type}}/{{guild.id}}/{{channel.id}}/{{actor.id}}/{{payload.content}}/{{inconnu}}', context))
      .toBe('Veille/message_create/guild-1/c1/u1/bonjour/');
  });
});
