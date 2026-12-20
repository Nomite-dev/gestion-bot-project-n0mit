import { describe, expect, it } from 'vitest';
import type { Client } from 'discord.js';
import { createAutomationCenter, bindAutomationEvents } from './automation-center';
import type { AutomationDefinition } from '@nomite/automations';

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
});
