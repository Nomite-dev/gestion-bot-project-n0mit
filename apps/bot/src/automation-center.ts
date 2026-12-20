import type { Client } from 'discord.js';
import {
  AutomationActionExecutor,
  AutomationEngine,
  AutomationRuntime,
  InMemoryAutomationJournal,
  loadActiveAutomationDefinitions,
  type AutomationDefinition,
  type AutomationJournalReader,
} from '@nomite/automations';

export interface AutomationCenterOptions {
  botId?: string;
  definitions?: () => Promise<readonly AutomationDefinition[]> | readonly AutomationDefinition[];
  journal?: AutomationJournalReader;
}

/** Construit le centre admin d'automatisations du bot (moteur, exécuteur, journal, runtime). */
export function createAutomationCenter(options: AutomationCenterOptions = {}) {
  const botId = options.botId ?? 'discord';
  const journal: AutomationJournalReader = options.journal ?? new InMemoryAutomationJournal();
  const executor = new AutomationActionExecutor({
    journal,
    handlers: {
      log: ({ automation, event, action }) => ({ ok: true, detail: 'journalisé : ' + automation.id + ' / ' + event.id + ' / ' + action.id }),
    },
  });
  const engine = new AutomationEngine({ runner: executor.run, maxDepth: 3 });
  const runtime = new AutomationRuntime({
    botId,
    engine,
    journal,
    definitions: options.definitions ?? (() => loadActiveAutomationDefinitions({ botId })),
  });
  if (!options.definitions) void runtime.refreshDefinitions();
  return { journal, executor, engine, runtime, snapshot: (limit: number = 20) => runtime.panelSnapshot(limit) };
}

/** Branche les événements Discord clés sur le runtime d'automatisations (aucune exception propagée). */
export function bindAutomationEvents(client: Client, runtime: AutomationRuntime): void {
  client.on('messageCreate', (message) => {
    void runtime.handleMessageCreate({
      id: message.id,
      guildId: message.guildId,
      channelId: message.channelId,
      content: message.content,
      author: message.author ? { id: message.author.id, bot: message.author.bot } : null,
      createdAt: message.createdTimestamp,
      webhookId: message.webhookId,
    });
  });
  client.on('guildMemberAdd', (member) => {
    void runtime.handleMemberJoin({ guildId: member.guild.id, memberId: member.id, joinedAt: member.joinedTimestamp ?? undefined });
  });
  client.on('guildMemberUpdate', (oldMember, newMember) => {
    const guild = newMember.guild;
    if (!guild) return;
    const added = newMember.roles.cache.filter((role) => !oldMember.roles.cache.has(role.id));
    for (const role of added.values()) {
      void runtime.handleRoleAdd({ guildId: guild.id, userId: newMember.id, roleId: role.id });
    }
  });
}
