import { defineModule, type EventDefinition, type ModuleContext, uxColor } from '@nomite/core';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from 'discord.js';
import { EMOJIS, parseDuration, parseOptions, percentages, remaining, tally } from './poll';
import { createPollRow, getPollRow, savePollVote, updatePollStatus } from './store';
import { formatPollResults, normalizeVotes, parsePollVote, pollVoteId, voteCounts } from './participation';
import { recoverPolls } from './runtime';
import { checkPollVote, PollVoteCooldown, pollVoteDenyMessage } from './guard';

interface Poll {
  id: string;
  question: string;
  options: string[];
  endsAt: number;
  messageId: string;
  channelId: string;
  authorId: string;
  status?: 'scheduled' | 'active' | 'ended' | 'cancelled';
}
interface Store { polls?: Poll[] }

const key = (guildId: string) => `sondages:${guildId}`;
const voteCooldown = new PollVoteCooldown();

async function load(ctx: ModuleContext, guildId: string): Promise<Poll[]> {
  const s = await ctx.getSettings<Store>(guildId);
  return Array.isArray(s?.polls) ? s.polls : [];
}

async function save(ctx: ModuleContext, guildId: string, polls: Poll[]): Promise<void> {
  await ctx.setSettings(guildId, { polls: polls.slice(-25) } as unknown as Record<string, unknown>);
}

const create = {
  data: new SlashCommandBuilder()
    .setName('sondage-plus')
    .setDescription('Créer un sondage à options multiples avec une durée')
    .addStringOption((o) => o.setName('question').setDescription('Question posée').setRequired(true).setMaxLength(250))
    .addStringOption((o) => o.setName('options').setDescription('Options séparées par | (2 à 10)').setRequired(true).setMaxLength(900))
    .addIntegerOption((o) => o.setName('duree').setDescription('Durée en heures (24 par défaut, max 168)').setMinValue(1).setMaxValue(168))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .setDMPermission(false),

  async execute(interaction: ChatInputCommandInteraction, ctx: ModuleContext) {
    if (!interaction.guild || !interaction.channel?.isTextBased()) {
      await interaction.reply({ content: 'À utiliser dans un salon de serveur.', ephemeral: true });
      return;
    }
    const question = interaction.options.getString('question', true).trim();
    const options = parseOptions(interaction.options.getString('options', true));
    if (options.length < 2) {
      await interaction.reply({ content: 'Il faut au moins deux options, séparées par |.', ephemeral: true });
      return;
    }
    const endsAt = parseDuration(interaction.options.getInteger('duree'));
    const embed = new EmbedBuilder()
      .setColor(uxColor('info'))
      .setTitle('📊 ' + question)
      .setDescription(options.map((o, i) => `${EMOJIS[i]} ${o}`).join('\n') + `\n\nRéagis pour voter. Fin dans ${remaining(endsAt)}.`)
      .setFooter({ text: 'Un vote par personne, modifiable à tout moment' });

    await interaction.reply({ embeds: [embed] });
    const message = await interaction.fetchReply();
    const rows: ActionRowBuilder<ButtonBuilder>[] = [];
    for (let start = 0; start < options.length; start += 5) {
      const row = new ActionRowBuilder<ButtonBuilder>();
      for (let i = start; i < Math.min(start + 5, options.length); i += 1) {
        row.addComponents(new ButtonBuilder().setCustomId(pollVoteId(message.id, i)).setLabel(String(i + 1) + '. ' + (options[i] ?? '').slice(0, 70)).setStyle(ButtonStyle.Primary));
      }
      rows.push(row);
    }
    await message.edit({ components: rows }).catch((err) => ctx.logger.warn('Boutons du sondage impossibles', { error: err instanceof Error ? err.message : String(err) }));
    const polls = await load(ctx, interaction.guild.id);
    polls.push({
      id: message.id,
      question,
      options,
      endsAt,
      messageId: message.id,
      channelId: message.channelId,
      authorId: interaction.user.id,
      status: 'active',
    });
    await save(ctx, interaction.guild.id, polls);
    await createPollRow({
      id: message.id, botId: ctx.botId, guildId: interaction.guild.id, channelId: message.channelId, messageId: message.id,
      question, options, authorId: interaction.user.id, endsAt: new Date(endsAt),
    }).catch((err) => ctx.logger.warn('Persistance du sondage impossible', { error: err instanceof Error ? err.message : String(err) }));
    await interaction.followUp({ content: `Sondage publié. Résultats avec /sondage-resultats ${message.id}`, ephemeral: true });
    ctx.logger.info('Sondage créé', { guildId: interaction.guild.id, messageId: message.id });
  },
};

const results = {
  data: new SlashCommandBuilder()
    .setName('sondage-resultats')
    .setDescription('Afficher le dépouillement en direct d’un sondage')
    .addStringOption((o) => o.setName('identifiant').setDescription('Identifiant du message (vide = dernier sondage)').setRequired(false).setAutocomplete(true))
    .setDMPermission(false),

  async execute(interaction: ChatInputCommandInteraction, ctx: ModuleContext) {
    if (!interaction.guild) {
      await interaction.reply({ content: 'À utiliser dans un serveur.', ephemeral: true });
      return;
    }
    await interaction.deferReply({ ephemeral: true });
    const polls = await load(ctx, interaction.guild.id);
    const wanted = interaction.options.getString('identifiant');
    const poll = wanted ? polls.find((p) => p.id === wanted) : polls[polls.length - 1];
    if (!poll) {
      await interaction.editReply({ content: 'Aucun sondage enregistré sur ce serveur.' });
      return;
    }
    const channel = await interaction.client.channels.fetch(poll.channelId).catch(() => null);
    if (!channel || !channel.isTextBased() || !('messages' in channel)) {
      await interaction.editReply({ content: 'Salon du sondage introuvable.' });
      return;
    }
    const msg = await channel.messages.fetch(poll.messageId).catch(() => null);
    if (!msg) {
      await interaction.editReply({ content: 'Message du sondage supprimé.' });
      return;
    }
    const stored = await getPollRow(poll.id).catch(() => null);
    const storedVotes = stored?.votes ? normalizeVotes(stored.votes) : {};
    const counts = Object.keys(storedVotes).length > 0 ? voteCounts(poll.options, storedVotes) : poll.options.map((_, i) => Math.max(0, (msg.reactions.cache.get(EMOJIS[i] ?? '🔢')?.count ?? 1) - 1));
    const { total } = tally(counts);
    const pct = percentages(counts);
    const lines = poll.options.map((o, i) => `${EMOJIS[i]} ${o} — **${counts[i]}** vote(s), ${pct[i]} %`);
    const embed = new EmbedBuilder()
      .setColor(uxColor(total > 0 ? 'success' : 'neutral'))
      .setTitle('📊 ' + poll.question)
      .setDescription(lines.join('\n'))
      .addFields({ name: 'Total', value: `${total} vote(s)`, inline: true }, { name: 'État', value: poll.status === 'cancelled' ? 'annulé' : remaining(poll.endsAt), inline: true })
      .setFooter({ text: `Sondage ${poll.id}` });
    await interaction.editReply({ embeds: [embed] });
  },
};

const events = [{
  event: 'interactionCreate' as const,
  async execute(ctx: ModuleContext, raw: unknown) {
    const interaction = raw as any;
    if (!interaction?.isButton?.()) return;
    const parsed = parsePollVote(String(interaction.customId ?? ''));
    if (!parsed) return;
    await interaction.deferReply({ ephemeral: true }).catch(() => {});
    const row = await getPollRow(parsed.pollId).catch(() => null);
    if (!row) { await interaction.editReply({ content: 'Sondage introuvable.' }).catch(() => {}); return; }
    const userId = String(interaction.user?.id ?? '');
    const now = Date.now();
    const check = checkPollVote({
      status: row.status,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      optionIndex: parsed.optionIndex,
      optionCount: row.options.length,
      userId,
      existingVotes: row.votes ?? {},
      lastVoteAt: voteCooldown.lastVoteAt(row.id, userId),
      now,
    });
    if (!check.ok) {
      if (check.reason === 'closed' && row.status !== 'cancelled' && row.status !== 'ended') {
        await updatePollStatus(row.id, 'ended').catch(() => {});
      }
      await interaction.editReply({ content: pollVoteDenyMessage(check.reason) }).catch(() => {});
      return;
    }
    const votes = await savePollVote(row.id, userId, parsed.optionIndex).catch(() => null);
    if (!votes) { await interaction.editReply({ content: 'Vote non enregistré.' }).catch(() => {}); return; }
    voteCooldown.mark(row.id, userId, now);
    const rawChannel = await ctx.client.channels.fetch(row.channelId).catch(() => null);
    if (rawChannel && rawChannel.isTextBased() && 'messages' in rawChannel) {
      const msg = await (rawChannel as any).messages.fetch(row.messageId).catch(() => null);
      if (msg) {
        const embed = new EmbedBuilder()
          .setColor(uxColor('info'))
          .setTitle('📊 ' + row.question)
          .setDescription(formatPollResults(row.options, votes) + '\n\nVote avec les boutons. Fin : <t:' + Math.floor(row.endsAt.getTime() / 1000) + ':R>')
          .setFooter({ text: 'Un vote par personne, modifiable à tout moment' });
        await msg.edit({ embeds: [embed] }).catch(() => {});
      }
    }
    await interaction.editReply({ content: 'Vote enregistré pour « ' + (row.options[parsed.optionIndex] ?? 'option') + ' ».' }).catch(() => {});
  },
}] as unknown as EventDefinition[];

export default defineModule({
  id: 'sondages',
  name: 'Sondages',
  version: '1.2.0',
  defaultEnabled: true,
  permissions: ['sondages.manage'],
  commands: [create, results],
  events,
  setup: async (ctx) => { await recoverPolls(ctx, ctx.botId); },
});
