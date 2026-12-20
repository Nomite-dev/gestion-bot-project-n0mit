import { describe, expect, it } from 'vitest';
import type { Client } from 'discord.js';
import { createAutomationCenter, bindAutomationEvents } from './automation-center';
import type { AutomationAuditRecord, AutomationAuditWriter, AutomationDefinition, AutomationDiscordPort } from '@nomite/automations';

const automation: AutomationDefinition = {
  id: 'welcome-msg', botId: 'discord', guildId: 'g1', name: 'Accueil', trigger: { type: 'message_create', contains: 'bonjour' }, conditions: [],
  actions: [{ id: 'log', type: 'log', config: {} }], cooldownMs: 0, maxRunsPerWindow: 100,
};

describe('V2-11 — centre admin et branchement runtime Discord', () => {
  it('construit le centre admin avec journal et snapshot exploitables', () => {
    const center = createAutomationCenter({ botId: 'discord', definitions: () => [automation] });
    const snap = center.snapshot(5);
    expect(snap).toMatchObject({ title: 'Centre admin — Automatisations', botId: 'discord', enabled: true });
    expect(snap.journal).toEqual([]);
    expect(snap.status.executed).toBe(0);
  });

  it('branche messageCreate sur le runtime, exécute et ignore les bots', async () => {
    const center = createAutomationCenter({ botId: 'discord', definitions: () => [automation] });
    const handlers: Record<string, (...args: never[]) => void> = {};
    let fakeClient: { on: (event: string, handler: (...args: never[]) => void) => unknown };
    fakeClient = { on: (event, handler) => { handlers[event] = handler; return fakeClient; } };
    const client = fakeClient as unknown as Client;
    bindAutomationEvents(client, center.runtime);
    expect(Object.keys(handlers)).toEqual(expect.arrayContaining(['messageCreate', 'guildMemberAdd', 'guildMemberUpdate']));
    handlers.messageCreate!({ id: 'm1', guildId: 'g1', channelId: 'c1', content: 'bonjour tout le monde', author: { id: 'u1', bot: false }, createdTimestamp: Date.now(), webhookId: null } as never);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const snap = center.snapshot(10);
    expect(snap.status.executed).toBe(1);
    expect(snap.automationsLoaded).toBe(1);
    expect(snap.journal).toHaveLength(1);
    handlers.messageCreate!({ id: 'm2', guildId: 'g1', channelId: 'c1', content: 'bonjour', author: { id: 'bot', bot: true }, createdTimestamp: Date.now(), webhookId: null } as never);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(center.runtime.status().ignoredBotMessages).toBe(1);
    expect(center.snapshot().status.executed).toBe(1);
  });

  it('enregistre les handlers alerte salon, DM, rôle et audit dans le centre admin', async () => {
    const sentChannel: unknown[] = [];
    const audits: AutomationAuditRecord[] = [];
    const gateway: AutomationDiscordPort = {
      async sendChannelAlert(input) { sentChannel.push(input); return { messageId: 'm1' }; },
      async sendDirectAlert() { return { messageId: 'd1' }; },
      async assignRole() { return { ok: true, alreadyAssigned: false, roleName: 'Membre' }; },
    };
    const auditWriter: AutomationAuditWriter = { write(record) { audits.push(record); } };
    const center = createAutomationCenter({ botId: 'discord', definitions: () => [], gateway, auditWriter });
    const definition: AutomationDefinition = {
      id: 'v212-center', botId: 'discord', guildId: 'g1', name: 'Centre V2-12', enabled: true,
      trigger: { type: 'message_create', contains: 'bonjour' }, conditions: [],
      actions: [
        { id: 'a1', type: 'alert_channel', config: { channelId: 'c1', message: 'Alerte {{event.type}}' } },
        { id: 'a2', type: 'alert_dm', config: { userId: 'u1', message: 'DM' } },
        { id: 'a3', type: 'assign_role', config: { roleId: 'r1', userId: 'u1' } },
        { id: 'a4', type: 'audit_log', config: { action: 'automation.test', note: 'ok' } },
      ],
    };
    const result = await center.executor.execute({
      automation: definition,
      event: { id: 'evt-center', type: 'message_create', botId: 'discord', guildId: 'g1', occurredAt: new Date('2026-12-20T15:00:00Z'), actorId: 'u1', channelId: 'c1', payload: { content: 'bonjour' } },
    });
    expect(result.outcomes.map((outcome) => outcome.status)).toEqual(['ok', 'ok', 'ok', 'ok']);
    expect(sentChannel).toHaveLength(1);
    expect(audits).toHaveLength(1);
    expect(center.snapshot(10).journal).toHaveLength(4);
  });

  it('reflete une table automation_definitions vide sans erreur', async () => {
    const center = createAutomationCenter({ botId: 'discord', definitions: () => [] });
    await center.runtime.refreshDefinitions();
    const snap = center.snapshot(5);
    expect(snap).toMatchObject({ title: 'Centre admin — Automatisations', botId: 'discord', enabled: true, automationsLoaded: 0, journal: [] });
    expect(snap.status).toMatchObject({ eventsReceived: 0, dispatched: 0, executed: 0, failed: 0, blockedLoops: 0, lastError: null });
  });
});
