import { defineModule, type EventDefinition, type ModuleContext } from '@nomite/sdk';
import { uxColor, uxTitle, type UxTone } from '@nomite/core';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, PermissionFlagsBits, SlashCommandBuilder, type ChatInputCommandInteraction, type TextChannel } from 'discord.js';
import { z } from 'zod';
import { chooseWinners, giveawayEndsAt, normalizePrize, parseDurationMinutes, timeLeftLabel, type GiveawaySettings } from './helpers';
import { addGiveawayEntry, createGiveawayRow, getGiveawayRow, rerollGiveawayWinners, setGiveawayWinners, updateGiveawayStatus } from './store';
import { GIVEAWAY_JOIN_PREFIX, giveawayJoinId, giveawayRerollId, normalizeEntries, parseGiveawayId } from './participation';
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
    .addSubcommand((s) => s.setName('reroll').setDescription('Re-tire les gagnants parmi les participants enregistrés'))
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

    if (sub === 'reroll') {
      if (!settings.messageId) {
        await interaction.reply({ content: 'Aucun tirage à re-tirer.', ephemeral: true });
        return;
      }
      const row = await getGiveawayRow(settings.messageId);
      const result = await rerollGiveawayWinners(settings.messageId, row?.winners ?? settings.winnersCount ?? 1);
      if (!result || !result.entries.length) {
        await interaction.reply({ content: 'Aucun participant enregistré pour ce tirage.', ephemeral: true });
        return;
      }
      const raw = guild.channels.cache.get(row?.channelId ?? settings.channelId ?? '') ?? null;
      if (raw && 'send' in raw && result.winners.length) {
        await (raw as TextChannel).send({ content: '🎉 Re-tirage — **' + (row?.prize ?? settings.prize ?? 'lot') + '** : ' + result.winners.map((x) => '<@' + x + '>').join(', ') + '.' }).catch(() => {});
      }
      await interaction.reply({ content: 'Re-tirage effectué : ' + result.winners.length + ' gagnant(s).', ephemeral: true });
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
        const joinRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId(giveawayJoinId(message.id)).setLabel('Participer').setEmoji('🎉').setStyle(ButtonStyle.Primary),
        );
        await message.edit({ components: [joinRow] }).catch((err) => ctx.logger.warn('Bouton de participation impossible', { error: errorText(err) }));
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
      const persistedRow = await getGiveawayRow(settings.messageId);
      let entrants = normalizeEntries(persistedRow?.entries);
      if (!entrants.length) {
        const reaction = message.reactions.cache.get('🎉') ?? message.reactions.cache.first();
        const users = reaction ? await reaction.users.fetch().catch(() => null) : null;
        entrants = users ? [...users.values()].filter((u) => !u.bot).map((u) => u.id) : [];
      }
      const winners = chooseWinners(entrants, settings.winnersCount ?? 1);
      await ctx.setSettings(guild.id, { active: false, status: 'ended' });
      await setGiveawayWinners(settings.messageId, winners).catch((err) => ctx.logger.warn('Clôture persistante impossible', { error: errorText(err) }));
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

const events = [{
  event: 'interactionCreate' as const,
  async execute(ctx: ModuleContext, raw: unknown) {
    const interaction = raw as any;
    if (!interaction?.isButton?.()) return;
    const customId = String(interaction.customId ?? '');
    if (customId.startsWith(GIVEAWAY_JOIN_PREFIX)) {
      const giveawayId = parseGiveawayId(customId, GIVEAWAY_JOIN_PREFIX);
      if (!giveawayId) return;
      await interaction.deferReply({ ephemeral: true }).catch(() => {});
      const result = await addGiveawayEntry(giveawayId, String(interaction.user?.id ?? '')).catch(() => null);
      if (!result?.row) { await interaction.editReply({ content: 'Tirage introuvable.' }).catch(() => {}); return; }
      if (result.row.ended || result.row.status === 'ended' || result.row.status === 'cancelled') {
        await interaction.editReply({ content: 'Ce tirage est terminé.' }).catch(() => {});
        return;
      }
      await interaction.editReply({ content: result.added ? 'Participation enregistrée. Bonne chance !' : 'Tu participes déjà à ce tirage.' }).catch(() => {});
      return;
    }
    if (customId.startsWith('giveaway:reroll:')) {
      const giveawayId = parseGiveawayId(customId, 'giveaway:reroll:');
      if (!giveawayId) return;
      await interaction.deferReply({ ephemeral: true }).catch(() => {});
      const row = await getGiveawayRow(giveawayId).catch(() => null);
      if (!row) { await interaction.editReply({ content: 'Tirage introuvable.' }).catch(() => {}); return; }
      const allowed = interaction.user?.id === row.hostId || Boolean(interaction.memberPermissions?.has?.(PermissionFlagsBits.ManageGuild));
      if (!allowed) { await interaction.editReply({ content: 'Seul l’organisateur ou un administrateur peut re-tirer les gagnants.' }).catch(() => {}); return; }
      const result = await rerollGiveawayWinners(row.id, row.winners).catch(() => null);
      if (!result || !result.entries.length) { await interaction.editReply({ content: 'Aucun participant enregistré pour ce tirage.' }).catch(() => {}); return; }
      const rawChannel = await ctx.client.channels.fetch(row.channelId).catch(() => null);
      if (rawChannel && rawChannel.isTextBased() && 'send' in rawChannel && result.winners.length) {
        const reroll = new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId(giveawayRerollId(row.id)).setLabel('Re-tirer les gagnants').setStyle(ButtonStyle.Secondary),
        );
        await (rawChannel as any).send({ content: '🎉 Re-tirage — **' + row.prize + '** : ' + result.winners.map((x) => '<@' + x + '>').join(', ') + '.', components: [reroll] }).catch(() => {});
      }
      await interaction.editReply({ content: 'Re-tirage effectué : ' + result.winners.length + ' gagnant(s).' }).catch(() => {});
    }
  },
}] as unknown as EventDefinition[];

export default defineModule({
  id: 'giveaways',
  name: 'Tirages au sort',
  version: '1.1.0',
  settingsSchema,
  permissions: ['giveaways.start', 'giveaways.end'],
  commands: [command],
  events,
  setup: async (ctx) => { await recoverGuildGiveaways(ctx, ctx.botId); },
});
