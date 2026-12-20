import { defineModule, type EventDefinition, type ModuleContext } from '@nomite/sdk';
import { normalizeLocale, translate, uxColor, uxTitle, type UxTone } from '@nomite/core';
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
import {
  closeTicketRecord,
  closeTicketsForChannel,
  findOpenTicketForUser,
  openTicketRecord,
  reconcileGuildTickets,
  ticketIdempotencyKey,
} from './ledger';

const settingsSchema = z.object({
  categoryId: z.string().nullable().optional(),
  supportRoleId: z.string().nullable().optional(),
  archiveCategoryId: z.string().nullable().optional(),
  maxOpenPerUser: z.number().int().min(1).max(5).default(1),
});

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

async function guildLocale(ctx: ModuleContext, guildId: string): Promise<'fr' | 'en'> {
  try {
    const cfg = await prisma.guildConfig.findUnique({ where: { botId_guildId: { botId: ctx.botId, guildId } }, select: { locale: true } });
    return normalizeLocale(cfg?.locale);
  } catch {
    return 'fr';
  }
}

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
      await interaction.reply({ content: translate('fr', 'tickets.only_guild'), ephemeral: true });
      return;
    }
    const locale = await guildLocale(ctx, guild.id);
    const sub = interaction.options.getSubcommand();
    const s = await ctx.getSettings<TicketSettings>(guild.id);

    if (sub === 'configurer') {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        await interaction.reply({ content: translate(locale, 'tickets.permission.manage_guild'), ephemeral: true });
        return;
      }
      const category = interaction.options.getChannel('categorie');
      const archive = interaction.options.getChannel('archive');
      if (category && category.type !== ChannelType.GuildCategory) {
        await interaction.reply({ content: translate(locale, 'tickets.config.bad_category'), ephemeral: true });
        return;
      }
      if (archive && archive.type !== ChannelType.GuildCategory) {
        await interaction.reply({ content: translate(locale, 'tickets.config.bad_archive'), ephemeral: true });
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
        await interaction.reply({ content: translate(locale, 'tickets.config.no_change'), ephemeral: true });
        return;
      }
      await ctx.setSettings(guild.id, patch);
      await audit(ctx, interaction.user.id, 'tickets.configurer', guild.id, patch);
      const next = await ctx.getSettings<TicketSettings>(guild.id);
      const savedText = translate(locale, 'tickets.config.saved', {
        category: next.categoryId ? '<#' + next.categoryId + '>' : translate(locale, 'tickets.status.unset_category'),
        staff: next.supportRoleId ? '<@&' + next.supportRoleId + '>' : translate(locale, 'tickets.status.unset_staff'),
        max: next.maxOpenPerUser ?? 1,
      });
      await interaction.reply({
        embeds: [new EmbedBuilder().setColor(uxColor('success')).setTitle(uxTitle('success', translate(locale, 'tickets.status.title'))).setDescription(savedText).setTimestamp()],
        ephemeral: true,
      });
      return;
    }

    if (sub === 'statut') {
      const [open, closed] = await Promise.all([
        prisma.ticket.count({ where: { botId: ctx.botId, guildId: guild.id, status: 'open' } }),
        prisma.ticket.count({ where: { botId: ctx.botId, guildId: guild.id, status: 'closed' } }),
      ]);
      const tone: UxTone = s.categoryId && s.supportRoleId ? 'success' : 'warn';
      const embed = new EmbedBuilder()
        .setColor(uxColor(tone))
        .setTitle(uxTitle(tone, translate(locale, 'tickets.status.title')))
        .addFields(
          { name: translate(locale, 'tickets.status.open'), value: String(open), inline: true },
          { name: translate(locale, 'tickets.status.closed'), value: String(closed), inline: true },
          { name: translate(locale, 'tickets.status.max'), value: String(s.maxOpenPerUser), inline: true },
          { name: translate(locale, 'tickets.status.category'), value: s.categoryId ? '<#' + s.categoryId + '>' : translate(locale, 'tickets.status.unset_category'), inline: true },
          { name: translate(locale, 'tickets.status.staff'), value: s.supportRoleId ? '<@&' + s.supportRoleId + '>' : translate(locale, 'tickets.status.unset_staff'), inline: true },
        );
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (sub === 'ouvrir') {
      const userId = interaction.user.id;
      const existingOpen = await findOpenTicketForUser(ctx.botId, guild.id, userId);
      if (existingOpen) {
        await interaction.reply({ content: translate(locale, 'tickets.limit', { opened: 1, max: 1 }), ephemeral: true });
        return;
      }
      const max = Math.max(1, Math.min(5, s.maxOpenPerUser ?? 1));
      const opened = await prisma.ticket.count({ where: { botId: ctx.botId, guildId: guild.id, userId, status: 'open' } });
      if (opened >= max) {
        await interaction.reply({ content: translate(locale, 'tickets.limit', { opened, max }), ephemeral: true });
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
        const openedTicket = await openTicketRecord({
          botId: ctx.botId,
          guildId: guild.id,
          channelId: channel.id,
          userId,
          subject,
          idempotencyKey: ticketIdempotencyKey(ctx.botId, guild.id, userId, interaction.id),
        });
        const ticket = openedTicket.ticket;
        if (!ticket) throw new Error('enregistrement du ticket impossible');
        if (openedTicket.duplicate) {
          if (ticket.channelId !== channel.id) await channel.delete('Ticket déjà ouvert').catch(() => {});
          await interaction.reply({ content: translate(locale, 'tickets.limit', { opened: 1, max: 1 }), ephemeral: true });
          return;
        }
        await channel.send({
          embeds: [
            new EmbedBuilder()
              .setColor(uxColor('info'))
              .setTitle(uxTitle('info', translate(locale, 'tickets.open.title')))
              .setDescription(ticketWelcomeText({ userId, subject, supportRoleId: s.supportRoleId }))
              .setFooter({ text: 'Ticket ' + ticket.id.slice(-6) }),
          ],
        });
        await audit(ctx, userId, 'tickets.ouvrir', guild.id, { ticket: ticket.id, channelId: channel.id, subject, activeKey: ticket.activeKey ?? null });
        await interaction.reply({ content: translate(locale, 'tickets.opened', { channel: '<#' + channel.id + '>' }), ephemeral: true });
      } catch (err) {
        ctx.logger.error('Ouverture du ticket impossible', { guildId: guild.id, userId, error: errorText(err) });
        if (channel) await channel.delete('Échec de création du ticket').catch(() => {});
        await interaction.reply({ content: translate(locale, 'tickets.create_failed'), ephemeral: true });
      }
      return;
    }

    const ticket = await prisma.ticket.findFirst({
      where: { botId: ctx.botId, guildId: guild.id, channelId: interaction.channelId ?? '', status: 'open' },
    });
    if (!ticket) {
      await interaction.reply({ content: translate(locale, 'tickets.not_open'), ephemeral: true });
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
      await interaction.reply({ content: translate(locale, 'tickets.close_forbidden'), ephemeral: true });
      return;
    }
    const reason = interaction.options.getString('raison')?.trim() || 'Fermeture du ticket';
    try {
      const closed = await closeTicketRecord({ ticketId: ticket.id, actorId: interaction.user.id, reason });
      if (!closed) throw new Error('ticket introuvable ou déjà fermé');
      if (s.archiveCategoryId) {
        const ch = guild.channels.cache.get(ticket.channelId) ?? (await guild.channels.fetch(ticket.channelId).catch(() => null));
        if (ch && 'setParent' in ch) await ch.setParent(s.archiveCategoryId, { lockPermissions: false }).catch((err) => ctx.logger.warn('Archive du ticket non déplacée', { error: errorText(err) }));
      }
      await audit(ctx, interaction.user.id, 'tickets.fermer', guild.id, { ticket: ticket.id, reason });
      await interaction.reply({ content: translate(locale, 'tickets.closed_reply', { status: ticketStatusLabel('closed'), reason }), ephemeral: true });
    } catch (err) {
      ctx.logger.error('Fermeture du ticket impossible', { guildId: guild.id, ticket: ticket.id, error: errorText(err) });
      await interaction.reply({ content: translate(locale, 'tickets.close_failed'), ephemeral: true });
    }
  },
};

const onChannelDelete: EventDefinition<'channelDelete'> = {
  event: 'channelDelete',
  async execute(ctx, channel) {
    if (!('guild' in channel)) return;
    const closed = await closeTicketsForChannel(ctx.botId, channel.guild.id, channel.id, 'salon supprimé');
    if (closed > 0) ctx.logger.info('Tickets clôturés après suppression du salon', { channelId: channel.id, closed });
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
  async setup(ctx) {
    const reconcileAll = async () => {
      const guilds = Array.from(ctx.client.guilds.cache.values());
      for (const guild of guilds) {
        const liveChannelIds = new Set(guild.channels.cache.keys());
        const result = await reconcileGuildTickets(ctx.botId, guild.id, liveChannelIds);
        if (result.closedOrphans > 0 || result.backfilled > 0) {
          ctx.logger.info('Réconciliation des tickets terminée', { guildId: guild.id, ...result });
        }
      }
    };
    if (ctx.client.isReady()) {
      await reconcileAll().catch((err) => ctx.logger.warn('Réconciliation des tickets impossible', { error: errorText(err) }));
    } else {
      ctx.client.once('ready', () => {
        void reconcileAll().catch((err) => ctx.logger.warn('Réconciliation des tickets impossible', { error: errorText(err) }));
      });
    }
  },
});
