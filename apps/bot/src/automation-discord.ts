import type { Client } from 'discord.js';
import {
  evaluateAutomationRoleHierarchy,
  type AutomationDiscordPort,
  type AutomationDiscordSendResult,
  type AutomationRoleAssignmentResult,
} from '@nomite/automations';

interface SendableChannel {
  send(options: { content: string; allowedMentions?: { parse: [] } }): Promise<{ id?: string }>;
}

function requireClient(getClient: () => Client | null): Client {
  const client = getClient();
  if (!client) throw new Error('discord_unavailable');
  return client;
}

/**
 * Adaptateur Discord des actions d'automatisation. Toute opération non autorisée par la
 * hiérarchie est refusée avant tout appel d'écriture ; les erreurs Discord remontent à l'exécuteur.
 */
export function createDiscordAutomationGateway(getClient: () => Client | null): AutomationDiscordPort {
  return {
    async sendChannelAlert(input): Promise<AutomationDiscordSendResult> {
      const client = requireClient(getClient);
      const guild = client.guilds.cache.get(input.guildId);
      if (!guild) throw new Error('guild_not_found');
      const channel = guild.channels.cache.get(input.channelId);
      if (!channel || !channel.isTextBased() || !('send' in channel)) throw new Error('channel_not_found');
      const sent = await (channel as unknown as SendableChannel).send({ content: input.content, allowedMentions: { parse: [] } });
      return sent && typeof sent.id === 'string' ? { messageId: sent.id } : {};
    },

    async sendDirectAlert(input): Promise<AutomationDiscordSendResult> {
      const client = requireClient(getClient);
      const user = await client.users.fetch(input.userId).catch(() => null);
      if (!user) throw new Error('user_not_found');
      const sent = await user.send({ content: input.content, allowedMentions: { parse: [] } });
      return sent && typeof sent.id === 'string' ? { messageId: sent.id } : {};
    },

    async assignRole(input): Promise<AutomationRoleAssignmentResult> {
      const client = requireClient(getClient);
      const guild = client.guilds.cache.get(input.guildId);
      if (!guild) return { ok: false, reason: 'guild_not_found' };
      const me = guild.members.me;
      if (!me) return { ok: false, reason: 'bot_member_not_found' };
      const role = guild.roles.cache.get(input.roleId) ?? await guild.roles.fetch(input.roleId).catch(() => null);
      if (!role) return { ok: false, reason: 'role_not_found' };
      const member = await guild.members.fetch(input.userId).catch(() => null);
      if (!member) return { ok: false, reason: 'member_not_found' };
      const decision = evaluateAutomationRoleHierarchy({
        rolePosition: role.position,
        botHighestPosition: me.roles.highest.position,
        targetHighestPosition: member.roles.highest.position,
        roleManaged: role.managed,
        isEveryoneRole: role.id === guild.id,
      });
      if (!decision.allowed) return { ok: false, reason: decision.reason };
      if (member.roles.cache.has(role.id)) return { ok: true, alreadyAssigned: true, roleName: role.name };
      await member.roles.add(role);
      return { ok: true, alreadyAssigned: false, roleName: role.name };
    },
  };
}
