import { defineModule, type ModuleContext } from '@nomite/sdk';
import { uxColor, uxTitle, type UxTone } from '@nomite/core';
import { EmbedBuilder, PermissionFlagsBits, SlashCommandBuilder, type ChatInputCommandInteraction, type TextChannel } from 'discord.js';
import { z } from 'zod';
import { chooseWinners, giveawayEndsAt, normalizePrize, parseDurationMinutes, timeLeftLabel, type GiveawaySettings } from './helpers';
import { createGiveawayRow, updateGiveawayStatus } from './store';
import { recoverGuildGiveaways, scheduleGiveawayCheck } from './runtime';

const settingsSchema = z.object({
  channelId: z.string().nullable().optional(),
  messageId: z.string().nullable().optional(),
  prize: z.string().nullable().optional(),
  endsAt: z.string().nullable().optional(),
  winnersCount: z.number().int().min(1).max(10).default(1),
  active: z.boolean().default(false),
  status: z.enum(['scheduled', 'active', 'ended', 'cancelled']).default('active'),
});

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

const command = {
  data: new SlashCommandBuilder()
    .setName('giveaways')
    .setDescription('Tirages au sort : lancer, terminer et suivre')
    .setDMPermission(false)
    .addSubcommand((s) =>
      s
        .setName('lancer')
        .setDescription('Lance un tirage avec réaction 🎉')
        .addStringOption((o) => o.setName('lot').setDescription('Lot à gagner').setRequired(true).setMaxLength(120))
        .addStringOption((o) => o.setName('duree').setDescription('Durée : 30m, 2h, 1j').setRequired(true).setMaxLength(16))
        .addIntegerOption((o) => o.setName('gagnants').setDescription('Nombre de gagnants (1 à 10)').setMinValue(1).setMaxValue(10))
        .addChannelOption((o) => o.setName('salon').setDescription('Salon du tirage (défaut : salon courant)')),
    )
    .addSubcommand((s) => s.setName('terminer').setDescription('Termine le tirage actif et désigne les gagnants'))
    .addSubcommand((s) => s.setName('annuler').setDescription('Annule le tirage actif'))
    .addSubcommand((s) => s.setName('statut').setDescription('Affiche le tirage actif')),

  async execute(interaction: ChatInputCommandInteraction, ctx: ModuleContext) {
    const guild = interaction.guild;
    if (!guild) {
      await interaction.reply({ content: 'Commande réservée à un serveur.', ephemeral: true });
      return;
    }
    const sub = interaction.options.getSubcommand();
    const settings = await ctx.getSettings<GiveawaySettings>(guild.id);

    if (sub === 'statut') {
      const tone: UxTone = settings.active ? 'info' : 'neutral';
      const embed = new EmbedBuilder()
        .setColor(uxColor(tone))
        .setTitle(uxTitle(tone, 'Tirages'))
        .addFields(
          { name: 'Actif', value: settings.active ? 'oui' : 'non', inline: true },
          { name: 'Lot', value: settings.active && settings.prize ? settings.prize : 'aucun', inline: true },
          { name: 'Fin', value: settings.active ? timeLeftLabel(settings.endsAt, Date.now()) : '—', inline: true },
          { name: 'Gagnants prévus', value: String(settings.winnersCount ?? 1), inline: true },
        );
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({ content: 'Il faut la permission « Gérer le serveur ».', ephemeral: true });
      return;
    }

    if (sub === 'annuler') {
      if (!settings.active) {
        await interaction.reply({ content: 'Aucun tirage actif à annuler.', ephemeral: true });
        return;
      }
      await ctx.setSettings(guild.id, { active: false, status: 'cancelled' });
      if (settings.messageId) await updateGiveawayStatus(settings.messageId, 'cancelled').catch((err) => ctx.logger.warn('Annulation persistante impossible', { error: errorText(err) }));
      await interaction.reply({ content: 'Tirage annulé.', ephemeral: true });
      return;
    }

    if (sub === 'lancer') {
      const normalized = normalizePrize(interaction.options.getString('lot', true));
      if (!normalized.ok) {
        await interaction.reply({ content: normalized.message, ephemeral: true });
        return;
      }
      const rawDuration = interaction.options.getString('duree', true);
      const minutes = parseDurationMinutes(rawDuration);
      if (minutes === null) {
        await interaction.reply({ content: 'Durée invalide : utilise par exemple 30m, 2h ou 1j.', ephemeral: true });
        return;
      }
      const option = interaction.options.getChannel('salon');
      const raw: unknown = option ?? interaction.channel;
      if (!raw || typeof raw !== 'object' || !('send' in raw) || typeof (raw as { send?: unknown }).send !== 'function') {
        await interaction.reply({ content: 'Le salon du tirage doit être un salon textuel.', ephemeral: true });
        return;
      }
      const channel = raw as TextChannel;
      const winnersCount = interaction.options.getInteger('gagnants') ?? 1;
      const endsAt = giveawayEndsAt(Date.now(), minutes);
      const timestamp = Math.floor(Date.parse(endsAt) / 1000);
      try {
        const embed = new EmbedBuilder()
          .setColor(uxColor('info'))
          .setTitle('🎉 Tirage — ' + normalized.value)
          .setDescription('Réagis avec 🎉 pour participer.\nFin : <t:' + timestamp + ':R> • Gagnants : ' + winnersCount)
          .setFooter({ text: 'Durée : ' + timeLeftLabel(endsAt, Date.now()) })
          .setTimestamp();
        const message = await channel.send({ embeds: [embed] });
        await message.react('🎉').catch((err) => ctx.logger.warn('Réaction du tirage impossible', { error: errorText(err) }));
        await ctx.setSettings(guild.id, { channelId: channel.id, messageId: message.id, prize: normalized.value, endsAt, winnersCount, active: true, status: 'active' });
        const row = {
          id: message.id, botId: ctx.botId, guildId: guild.id, channelId: channel.id, messageId: message.id,
          prize: normalized.value, hostId: interaction.user.id, winners: winnersCount, status: 'active' as const,
          startsAt: new Date(), endsAt: new Date(endsAt), ended: false, lastError: null,
        };
        await createGiveawayRow({ ...row, idempotencyKey: ctx.botId + ':' + guild.id + ':' + message.id }).catch((err) => ctx.logger.warn('Persistance du tirage impossible', { error: errorText(err) }));
        scheduleGiveawayCheck(ctx, row);
        await interaction.reply({ content: 'Tirage lancé dans <#' + channel.id + '> pour « ' + normalized.value + ' » (' + winnersCount + ' gagnant(s), fin dans ' + timeLeftLabel(endsAt, Date.now()) + ').', ephemeral: true });
      } catch (err) {
        ctx.logger.error('Lancement du tirage impossible', { guildId: guild.id, error: errorText(err) });
        await interaction.reply({ content: 'Impossible de lancer le tirage dans ce salon.', ephemeral: true });
      }
      return;
    }

    if (!settings.active || !settings.channelId || !settings.messageId) {
      await interaction.reply({ content: 'Aucun tirage actif. Lance `/giveaways lancer`.', ephemeral: true });
      return;
    }
    const raw = guild.channels.cache.get(settings.channelId) ?? (await guild.channels.fetch(settings.channelId).catch(() => null));
    if (!raw || !('send' in raw) || typeof raw.send !== 'function') {
      await interaction.reply({ content: 'Le salon du tirage est introuvable.', ephemeral: true });
      return;
    }
    const channel = raw as TextChannel;
    try {
      const message = await channel.messages.fetch(settings.messageId).catch(() => null);
      if (!message) {
        await ctx.setSettings(guild.id, { active: false });
        await interaction.reply({ content: 'Le message du tirage est introuvable ; le tirage a été clôturé.', ephemeral: true });
        return;
      }
      const reaction = message.reactions.cache.get('🎉') ?? message.reactions.cache.first();
      const users = reaction ? await reaction.users.fetch().catch(() => null) : null;
      const entrants = users ? [...users.values()].filter((u) => !u.bot).map((u) => u.id) : [];
      const winners = chooseWinners(entrants, settings.winnersCount ?? 1);
      await ctx.setSettings(guild.id, { active: false, status: 'ended' });
      await updateGiveawayStatus(settings.messageId, 'ended').catch((err) => ctx.logger.warn('Clôture persistante impossible', { error: errorText(err) }));
      if (winners.length) {
        await channel.send({ content: '🎉 Tirage terminé — **' + (settings.prize || 'lot') + '** : ' + winners.map((id) => '<@' + id + '>').join(', ') + '.' });
      } else {
        await channel.send({ content: 'Tirage terminé sans participant pour **' + (settings.prize || 'lot') + '**.' });
      }
      await interaction.reply({ content: 'Tirage terminé : ' + winners.length + ' gagnant(s) désigné(s).', ephemeral: true });
    } catch (err) {
      ctx.logger.error('Clôture du tirage impossible', { guildId: guild.id, error: errorText(err) });
      await interaction.reply({ content: 'Impossible de terminer le tirage pour le moment.', ephemeral: true });
    }
  },
};

export default defineModule({
  id: 'giveaways',
  name: 'Tirages au sort',
  version: '1.1.0',
  settingsSchema,
  permissions: ['giveaways.start', 'giveaways.end'],
  commands: [command],
  setup: async (ctx) => { await recoverGuildGiveaways(ctx, ctx.botId); },
});
