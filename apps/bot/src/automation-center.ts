import type { Client } from 'discord.js';
import {
  AutomationActionExecutor,
  AutomationEngine,
  AutomationRuntime,
  InMemoryAutomationJournal,
  createAutomationActionHandlers,
  createPrismaAutomationAuditWriter,
  loadActiveAutomationDefinitions,
  type AutomationAuditWriter,
  type AutomationDefinition,
  type AutomationDiscordPort,
  type AutomationIdempotencyStore,
  type AutomationJournalReader,
} from '@nomite/automations';
import { createConditionalRulesRuntime, type ConditionalRulesRuntime } from './automation-rules-wiring';

export interface AutomationCenterOptions {
  botId?: string;
  definitions?: () => Promise<readonly AutomationDefinition[]> | readonly AutomationDefinition[];
  journal?: AutomationJournalReader;
  gateway?: AutomationDiscordPort;
  auditWriter?: AutomationAuditWriter;
  idempotency?: AutomationIdempotencyStore;
}

/** Construit le centre admin d'automatisations du bot (moteur, exécuteur, journal, runtime). */
export function createAutomationCenter(options: AutomationCenterOptions = {}) {
  const botId = options.botId ?? 'discord';
  const journal: AutomationJournalReader = options.journal ?? new InMemoryAutomationJournal();
  const handlers = createAutomationActionHandlers({
    ...(options.gateway ? { gateway: options.gateway } : {}),
    auditWriter: options.auditWriter ?? createPrismaAutomationAuditWriter(),
  });
  const executor = new AutomationActionExecutor({
    journal,
    handlers,
    ...(options.idempotency ? { idempotency: options.idempotency } : {}),
  });
  const engine = new AutomationEngine({ runner: executor.run, maxDepth: 3 });
  const runtime = new AutomationRuntime({
    botId,
    engine,
    journal,
    definitions: options.definitions ?? (() => loadActiveAutomationDefinitions({ botId })),
  });
  if (!options.definitions) void runtime.refreshDefinitions();
  /** V2-130 : regles conditionnelles V2-124 branchees sur les memes definitions (dry-run sans action). */
  const rules: ConditionalRulesRuntime = createConditionalRulesRuntime({
    definitions: options.definitions ?? (() => loadActiveAutomationDefinitions({ botId })),
  });
  return { journal, executor, engine, runtime, rules, snapshot: (limit: number = 20) => runtime.panelSnapshot(limit) };
}

/** Branche les événements Discord clés sur le runtime d'automatisations (aucune exception propagée). */
export function bindAutomationEvents(client: Client, runtime: AutomationRuntime, rules?: ConditionalRulesRuntime): void {
  client.on('messageCreate', (message) => {
    if (rules) {
      try {
        rules.observeMessage({
          content: message.content,
          authorName: message.author?.username ?? null,
          isBot: message.author?.bot ?? null,
          authorCreatedAt: message.author?.createdTimestamp ?? null,
          channelName: message.channel && 'name' in message.channel ? (message.channel.name ?? null) : null,
          hasAttachment: (message.attachments?.size ?? 0) > 0,
          memberRoles: message.member?.roles?.cache ? [...message.member.roles.cache.keys()] : null,
          createdAt: message.createdTimestamp,
        });
      } catch {
        /* un apercu en echec ne bloque jamais l'execution des automatisations */
      }
    }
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
