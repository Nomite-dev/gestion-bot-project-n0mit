import { defineModule, type ModuleContext, uxColor } from '@nomite/core';
import {
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from 'discord.js';
import { EMOJIS, parseDuration, parseOptions, percentages, remaining, tally } from './poll';
import { createPollRow } from './store';
import { recoverPolls } from './runtime';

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
    for (let i = 0; i < options.length; i += 1) {
      await message.react(EMOJIS[i] ?? '🔢').catch(() => {});
    }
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
    .addStringOption((o) => o.setName('identifiant').setDescription('Identifiant du message (vide = dernier sondage)').setRequired(false))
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
    const counts = poll.options.map((_, i) => Math.max(0, (msg.reactions.cache.get(EMOJIS[i] ?? '🔢')?.count ?? 1) - 1));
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

export default defineModule({
  id: 'sondages',
  name: 'Sondages',
  version: '1.1.0',
  defaultEnabled: true,
  permissions: ['sondages.manage'],
  commands: [create, results],
  setup: async (ctx) => { await recoverPolls(ctx, ctx.botId); },
});
