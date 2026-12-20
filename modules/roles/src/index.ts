import { defineModule, type EventDefinition, type ModuleContext } from '@nomite/sdk';
import { uxColor, uxTitle, type UxTone } from '@nomite/core';
import { EmbedBuilder, PermissionFlagsBits, SlashCommandBuilder, type ChatInputCommandInteraction, type Message, type MessageReaction, type PartialMessageReaction, type PartialUser, type TextChannel, type User } from 'discord.js';
import { z } from 'zod';
import { isPanelReactionMatch, normalizeRoleEmoji, rolePanelText, type RolePanelSettings } from './helpers';

const settingsSchema = z.object({
  channelId: z.string().nullable().optional(),
  messageId: z.string().nullable().optional(),
  roleId: z.string().nullable().optional(),
  emoji: z.string().min(1).max(64).default('✅'),
  enabled: z.boolean().default(true),
});

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

async function handleReaction(ctx: ModuleContext, reaction: MessageReaction | PartialMessageReaction, user: User | PartialUser, add: boolean) {
  if (user.bot) return;
  const message = reaction.message as Message;
  const guild = message.guild;
  if (!guild) return;
  try {
    const settings = await ctx.getSettings<RolePanelSettings>(guild.id);
    if (settings.enabled === false || !settings.roleId || settings.messageId !== message.id) return;
    if (!isPanelReactionMatch(reaction.emoji.name, settings.emoji)) return;
    const member = await guild.members.fetch(user.id).catch(() => null);
    if (!member) return;
    if (add) await member.roles.add(settings.roleId);
    else await member.roles.remove(settings.roleId);
  } catch (err) {
    ctx.logger.warn('Rôle de panneau non modifié', { guildId: guild.id, userId: user.id, add, error: errorText(err) });
  }
}

const command = {
  data: new SlashCommandBuilder()
    .setName('role-panel')
    .setDescription('Panneau de rôle par réaction')
    .setDMPermission(false)
    .addSubcommand((s) =>
      s
        .setName('configurer')
        .setDescription('Choisit le rôle et l’emoji du panneau')
        .addRoleOption((o) => o.setName('role').setDescription('Rôle attribué par réaction').setRequired(true))
        .addStringOption((o) => o.setName('emoji').setDescription('Emoji de réaction (défaut ✅)').setMaxLength(64)),
    )
    .addSubcommand((s) =>
      s
        .setName('publier')
        .setDescription('Publie le panneau dans un salon')
        .addChannelOption((o) => o.setName('salon').setDescription('Salon du panneau (défaut : salon configuré ou courant)')),
    )
    .addSubcommand((s) => s.setName('statut').setDescription('Affiche la configuration du panneau de rôles')),

  async execute(interaction: ChatInputCommandInteraction, ctx: ModuleContext) {
    const guild = interaction.guild;
    if (!guild) {
      await interaction.reply({ content: 'Commande réservée à un serveur.', ephemeral: true });
      return;
    }
    const sub = interaction.options.getSubcommand();
    const settings = await ctx.getSettings<RolePanelSettings>(guild.id);

    if (sub === 'statut') {
      const tone: UxTone = !settings.roleId ? 'warn' : settings.messageId ? 'success' : 'info';
      const embed = new EmbedBuilder()
        .setColor(uxColor(tone))
        .setTitle(uxTitle(tone, 'Panneau de rôles'))
        .addFields(
          { name: 'État', value: settings.enabled === false ? 'désactivé' : 'activé', inline: true },
          { name: 'Rôle', value: settings.roleId ? '<@&' + settings.roleId + '>' : 'non configuré', inline: true },
          { name: 'Emoji', value: settings.emoji || '✅', inline: true },
          { name: 'Message', value: settings.messageId ? settings.messageId : 'non publié', inline: true },
        );
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) {
      await interaction.reply({ content: 'Il faut la permission « Gérer les rôles ».', ephemeral: true });
      return;
    }

    if (sub === 'configurer') {
      const role = interaction.options.getRole('role', true);
      const rawEmoji = interaction.options.getString('emoji');
      const normalized = normalizeRoleEmoji(rawEmoji);
      if (!normalized.ok) {
        await interaction.reply({ content: normalized.message, ephemeral: true });
        return;
      }
      await ctx.setSettings(guild.id, { roleId: role.id, emoji: normalized.value, enabled: true });
      await interaction.reply({ embeds: [new EmbedBuilder().setColor(uxColor('success')).setTitle(uxTitle('success', 'Panneau configuré')).setDescription(rolePanelText(role.id, normalized.value)).setTimestamp()], ephemeral: true });
      return;
    }

    if (!settings.roleId) {
      await interaction.reply({ content: 'Aucun rôle configuré. Lance `/role-panel configurer`.', ephemeral: true });
      return;
    }
    const option = interaction.options.getChannel('salon');
    let raw: unknown = option ?? interaction.channel;
    if (!option && settings.channelId) {
      raw = guild.channels.cache.get(settings.channelId) ?? (await guild.channels.fetch(settings.channelId).catch(() => null));
    }
    if (!raw || typeof raw !== 'object' || !('send' in raw) || typeof (raw as { send?: unknown }).send !== 'function') {
      await interaction.reply({ content: 'Le salon du panneau doit être un salon textuel.', ephemeral: true });
      return;
    }
    const channel = raw as TextChannel;
    const emoji = settings.emoji || '✅';
    try {
      const embed = new EmbedBuilder()
        .setColor(uxColor('info'))
        .setTitle(uxTitle('info', 'Rôles par réaction'))
        .setDescription(rolePanelText(settings.roleId, emoji))
        .setTimestamp();
      const message = await channel.send({ embeds: [embed] });
      await message.react(emoji).catch((err) => ctx.logger.warn('Réaction du panneau impossible', { error: errorText(err) }));
      await ctx.setSettings(guild.id, { channelId: channel.id, messageId: message.id, enabled: true });
      await interaction.reply({ content: 'Panneau publié dans <#' + channel.id + '>.', ephemeral: true });
    } catch (err) {
      ctx.logger.error('Publication du panneau de rôles impossible', { guildId: guild.id, error: errorText(err) });
      await interaction.reply({ content: 'Impossible de publier le panneau dans ce salon.', ephemeral: true });
    }
  },
};

const onReactionAdd: EventDefinition<'messageReactionAdd'> = {
  event: 'messageReactionAdd',
  async execute(ctx, reaction, user) {
    await handleReaction(ctx, reaction, user, true);
  },
};

const onReactionRemove: EventDefinition<'messageReactionRemove'> = {
  event: 'messageReactionRemove',
  async execute(ctx, reaction, user) {
    await handleReaction(ctx, reaction, user, false);
  },
};

export default defineModule({
  id: 'roles',
  name: 'Rôles par réaction',
  version: '1.0.0',
  settingsSchema,
  permissions: ['roles.panel.publish', 'roles.panel.manage'],
  commands: [command],
  events: [onReactionAdd as EventDefinition, onReactionRemove as EventDefinition],
});
