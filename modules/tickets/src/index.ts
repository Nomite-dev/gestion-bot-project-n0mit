import { defineModule, type EventDefinition, type ModuleContext } from '@nomite/sdk';
import { prisma } from '@nomite/database';
import {
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
} from 'discord.js';
import { z } from 'zod';
import { canCloseTicket, cleanTicketSubject, ticketChannelName, ticketStatusLabel, ticketWelcomeText, type TicketSettings } from './helpers';

const settingsSchema = z.object({
  categoryId: z.string().nullable().optional(),
  supportRoleId: z.string().nullable().optional(),
  archiveCategoryId: z.string().nullable().optional(),
  maxOpenPerUser: z.number().int().min(1).max(5).default(1),
});

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

async function audit(ctx: ModuleContext, actorId: string, action: string, guildId: string, details: Record<string, unknown>) {
  await prisma.auditLog
    .create({ data: { actorId, action, target: guildId, details: details as never } })
    .catch((err) => ctx.logger.warn('Ticket : action non inscrite au journal d’audit', { action, error: errorText(err) }));
}

async function memberRoleIds(interaction: ChatInputCommandInteraction): Promise<string[]> {
  const member = interaction.member as GuildMember | null;
  if (!member || !('roles' in member)) return [];
  return member.roles.cache.map((r) => r.id);
}

const command = {
  data: new SlashCommandBuilder()
    .setName('tickets')
    .setDescription('Tickets d’assistance : ouvrir, fermer et configurer')
    .setDMPermission(false)
    .addSubcommand((s) =>
      s
        .setName('configurer')
        .setDescription('Configure les tickets du serveur')
        .addChannelOption((o) => o.setName('categorie').setDescription('Catégorie où créer les tickets'))
        .addRoleOption((o) => o.setName('role-staff').setDescription('Rôle qui voit et gère les tickets'))
        .addChannelOption((o) => o.setName('archive').setDescription('Catégorie des tickets fermés'))
        .addIntegerOption((o) => o.setName('max-ouvert').setDescription('Tickets ouverts maximum par membre (1 à 5)').setMinValue(1).setMaxValue(5)),
    )
    .addSubcommand((s) =>
      s
        .setName('ouvrir')
        .setDescription('Ouvre un ticket privé avec le staff')
        .addStringOption((o) => o.setName('sujet').setDescription('Sujet du ticket').setMaxLength(120)),
    )
    .addSubcommand((s) =>
      s
        .setName('fermer')
        .setDescription('Ferme le ticket du salon courant')
        .addStringOption((o) => o.setName('raison').setDescription('Raison de la fermeture').setMaxLength(300)),
    )
    .addSubcommand((s) => s.setName('statut').setDescription('Affiche la configuration et le nombre de tickets')),

  async execute(interaction: ChatInputCommandInteraction, ctx: ModuleContext) {
    const guild = interaction.guild;
    if (!guild) {
      await interaction.reply({ content: 'Commande réservée à un serveur.', ephemeral: true });
      return;
    }
    const sub = interaction.options.getSubcommand();
    const s = await ctx.getSettings<TicketSettings>(guild.id);

    if (sub === 'configurer') {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        await interaction.reply({ content: 'Il faut la permission « Gérer le serveur ».', ephemeral: true });
        return;
      }
      const category = interaction.options.getChannel('categorie');
      const archive = interaction.options.getChannel('archive');
      if (category && category.type !== ChannelType.GuildCategory) {
        await interaction.reply({ content: 'La catégorie des tickets doit être une catégorie Discord.', ephemeral: true });
        return;
      }
      if (archive && archive.type !== ChannelType.GuildCategory) {
        await interaction.reply({ content: 'L’archive des tickets doit être une catégorie Discord.', ephemeral: true });
        return;
      }
      const role = interaction.options.getRole('role-staff');
      const max = interaction.options.getInteger('max-ouvert');
      const patch: Record<string, unknown> = {};
      if (category) patch.categoryId = category.id;
      if (archive) patch.archiveCategoryId = archive.id;
      if (role) patch.supportRoleId = role.id;
      if (max !== null) patch.maxOpenPerUser = max;
      if (!Object.keys(patch).length) {
        await interaction.reply({ content: 'Choisis au moins une option à modifier.', ephemeral: true });
        return;
      }
      await ctx.setSettings(guild.id, patch);
      await audit(ctx, interaction.user.id, 'tickets.configurer', guild.id, patch);
      const next = await ctx.getSettings<TicketSettings>(guild.id);
      await interaction.reply({
        content: `Tickets configurés : catégorie ${next.categoryId ? '<#' + next.categoryId + '>' : 'aucune'}, staff ${next.supportRoleId ? '<@&' + next.supportRoleId + '>' : 'non défini'}, maximum ${next.maxOpenPerUser} par membre.`,
        ephemeral: true,
      });
      return;
    }

    if (sub === 'statut') {
      const [open, closed] = await Promise.all([
        prisma.ticket.count({ where: { botId: ctx.botId, guildId: guild.id, status: 'open' } }),
        prisma.ticket.count({ where: { botId: ctx.botId, guildId: guild.id, status: 'closed' } }),
      ]);
      const embed = new EmbedBuilder()
        .setColor(0x2f62f0)
        .setTitle('Tickets')
        .addFields(
          { name: 'Ouverts', value: String(open), inline: true },
          { name: 'Fermés', value: String(closed), inline: true },
          { name: 'Maximum par membre', value: String(s.maxOpenPerUser), inline: true },
          { name: 'Catégorie', value: s.categoryId ? '<#' + s.categoryId + '>' : 'non définie', inline: true },
          { name: 'Rôle staff', value: s.supportRoleId ? '<@&' + s.supportRoleId + '>' : 'non défini', inline: true },
        );
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (sub === 'ouvrir') {
      const userId = interaction.user.id;
      const max = Math.max(1, Math.min(5, s.maxOpenPerUser ?? 1));
      const opened = await prisma.ticket.count({ where: { botId: ctx.botId, guildId: guild.id, userId, status: 'open' } });
      if (opened >= max) {
        await interaction.reply({ content: `Tu as déjà ${opened} ticket(s) ouvert(s) (maximum ${max}). Ferme-le avant d’en ouvrir un autre.`, ephemeral: true });
        return;
      }
      const subject = cleanTicketSubject(interaction.options.getString('sujet'));
      const name = ticketChannelName(userId, subject);
      const permissionOverwrites = [
        { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
        { id: userId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles] },
        ...(s.supportRoleId
          ? [{ id: s.supportRoleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles] }]
          : []),
      ];
      let channel: Awaited<ReturnType<Guild['channels']['create']>> | null = null;
      try {
        channel = await guild.channels.create({
          name,
          type: ChannelType.GuildText,
          parent: s.categoryId ?? undefined,
          topic: `Ticket de <@${userId}> : ${subject}`.slice(0, 1024),
          permissionOverwrites,
        });
        const ticket = await prisma.ticket.create({
          data: { botId: ctx.botId, guildId: guild.id, channelId: channel.id, userId, subject, status: 'open' },
        });
        await channel.send({
          embeds: [
            new EmbedBuilder()
              .setColor(0x2f62f0)
              .setTitle('Ticket ouvert')
              .setDescription(ticketWelcomeText({ userId, subject, supportRoleId: s.supportRoleId }))
              .setFooter({ text: 'Ticket ' + ticket.id.slice(-6) }),
          ],
        });
        await audit(ctx, userId, 'tickets.ouvrir', guild.id, { ticket: ticket.id, channelId: channel.id, subject });
        await interaction.reply({ content: `Ticket ouvert dans <#${channel.id}>.`, ephemeral: true });
      } catch (err) {
        ctx.logger.error('Ouverture du ticket impossible', { guildId: guild.id, userId, error: errorText(err) });
        if (channel) await channel.delete('Échec de création du ticket').catch(() => {});
        await interaction.reply({ content: 'Impossible d’ouvrir le ticket : permissions ou configuration à vérifier.', ephemeral: true });
      }
      return;
    }

    const ticket = await prisma.ticket.findFirst({
      where: { botId: ctx.botId, guildId: guild.id, channelId: interaction.channelId ?? '', status: 'open' },
    });
    if (!ticket) {
      await interaction.reply({ content: 'Ce salon n’est pas un ticket ouvert.', ephemeral: true });
      return;
    }
    const allowed = canCloseTicket({
      actorId: interaction.user.id,
      authorId: ticket.userId,
      hasManageChannels: Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)),
      supportRoleId: s.supportRoleId,
      actorRoleIds: await memberRoleIds(interaction),
    });
    if (!allowed) {
      await interaction.reply({ content: 'Seul l’auteur du ticket ou le staff peut le fermer.', ephemeral: true });
      return;
    }
    const reason = interaction.options.getString('raison')?.trim() || 'Fermeture du ticket';
    try {
      await prisma.ticket.update({ where: { id: ticket.id }, data: { status: 'closed' } });
      if (s.archiveCategoryId) {
        const ch = guild.channels.cache.get(ticket.channelId) ?? (await guild.channels.fetch(ticket.channelId).catch(() => null));
        if (ch && 'setParent' in ch) await ch.setParent(s.archiveCategoryId, { lockPermissions: false }).catch((err) => ctx.logger.warn('Archive du ticket non déplacée', { error: errorText(err) }));
      }
      await audit(ctx, interaction.user.id, 'tickets.fermer', guild.id, { ticket: ticket.id, reason });
      await interaction.reply({ content: `Ticket fermé (${ticketStatusLabel('closed')}) : ${reason}.`, ephemeral: true });
    } catch (err) {
      ctx.logger.error('Fermeture du ticket impossible', { guildId: guild.id, ticket: ticket.id, error: errorText(err) });
      await interaction.reply({ content: 'Impossible de fermer le ticket pour le moment.', ephemeral: true });
    }
  },
};

const onChannelDelete: EventDefinition<'channelDelete'> = {
  event: 'channelDelete',
  async execute(ctx, channel) {
    if (!('guild' in channel)) return;
    await prisma.ticket
      .updateMany({ where: { botId: ctx.botId, guildId: channel.guild.id, channelId: channel.id, status: 'open' }, data: { status: 'closed' } })
      .catch((err) => ctx.logger.warn('Ticket supprimé non clôturé en base', { channelId: channel.id, error: errorText(err) }));
  },
};

export default defineModule({
  id: 'support-tickets',
  name: 'Tickets',
  version: '1.0.0',
  settingsSchema,
  permissions: ['tickets.open', 'tickets.manage'],
  commands: [command],
  events: [onChannelDelete as EventDefinition],
});
