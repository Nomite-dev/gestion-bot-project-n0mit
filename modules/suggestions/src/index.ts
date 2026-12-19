import { defineModule, type ModuleContext } from '@nomite/sdk';
import { prisma } from '@nomite/database';
import { EmbedBuilder, PermissionFlagsBits, SlashCommandBuilder, type ChatInputCommandInteraction, type Message, type TextChannel } from 'discord.js';
import { z } from 'zod';
import {
  decisionFromChoice,
  matchSuggestionBySuffix,
  normalizeSuggestionContent,
  suggestionColor,
  suggestionFooter,
  suggestionStatusLabel,
  suggestionTitle,
} from './helpers';

const settingsSchema = z.object({
  channelId: z.string().nullable().optional(),
  enabled: z.boolean().default(true),
  anonymous: z.boolean().default(false),
});

interface SuggestionSettings {
  channelId?: string | null;
  enabled: boolean;
  anonymous: boolean;
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

async function audit(ctx: ModuleContext, actorId: string, action: string, guildId: string, details: Record<string, unknown>) {
  await prisma.auditLog
    .create({ data: { actorId, action, target: guildId, details: details as never } })
    .catch((err) => ctx.logger.warn('Suggestion : action non inscrite au journal d’audit', { action, error: errorText(err) }));
}

const command = {
  data: new SlashCommandBuilder()
    .setName('suggestions')
    .setDescription('Suggestions du serveur : configuration et suivi')
    .addSubcommand((s) =>
      s
        .setName('configurer')
        .setDescription('Configure le salon des suggestions')
        .addChannelOption((o) => o.setName('salon').setDescription('Salon où publier les suggestions').setRequired(true))
        .addBooleanOption((o) => o.setName('anonyme').setDescription('Masquer l’auteur par défaut')),
    )
    .addSubcommand((s) => s.setName('statut').setDescription('Affiche la configuration et le nombre de suggestions'))
    .addSubcommand((s) =>
      s
        .setName('traiter')
        .setDescription('Accepte ou refuse une suggestion')
        .addStringOption((o) => o.setName('identifiant').setDescription('Fin de l’identifiant affiché (ex. A1B2)').setRequired(true).setMinLength(2))
        .addStringOption((o) =>
          o
            .setName('decision')
            .setDescription('Décision rendue')
            .setRequired(true)
            .addChoices({ name: 'Accepter', value: 'acceptee' }, { name: 'Refuser', value: 'refusee' }),
        )
        .addStringOption((o) => o.setName('raison').setDescription('Raison de la décision').setMaxLength(300)),
    ),

  async execute(interaction: ChatInputCommandInteraction, ctx: ModuleContext) {
    const guild = interaction.guild;
    if (!guild) {
      await interaction.reply({ content: 'Commande réservée à un serveur.', ephemeral: true });
      return;
    }
    const sub = interaction.options.getSubcommand();
    const settings = await ctx.getSettings<SuggestionSettings>(guild.id);

    if (sub === 'configurer') {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        await interaction.reply({ content: 'Il faut la permission « Gérer le serveur ».', ephemeral: true });
        return;
      }
      const selected = interaction.options.getChannel('salon', true);
      if (!('send' in selected) || typeof selected.send !== 'function') {
        await interaction.reply({ content: 'Le salon des suggestions doit être un salon textuel.', ephemeral: true });
        return;
      }
      const anonymous = interaction.options.getBoolean('anonyme');
      const patch: Record<string, unknown> = { channelId: selected.id, enabled: true };
      if (anonymous !== null) patch.anonymous = anonymous;
      await ctx.setSettings(guild.id, patch);
      await audit(ctx, interaction.user.id, 'suggestions.configurer', guild.id, patch);
      const next = await ctx.getSettings<SuggestionSettings>(guild.id);
      await interaction.reply({
        content: `Suggestions activées dans <#${selected.id}> (auteur ${next.anonymous ? 'anonyme' : 'visible'} par défaut).`,
        ephemeral: true,
      });
      return;
    }

    if (sub === 'statut') {
      const [open, accepted, rejected] = await Promise.all([
        prisma.suggestion.count({ where: { botId: ctx.botId, guildId: guild.id, status: 'open' } }),
        prisma.suggestion.count({ where: { botId: ctx.botId, guildId: guild.id, status: 'accepted' } }),
        prisma.suggestion.count({ where: { botId: ctx.botId, guildId: guild.id, status: 'rejected' } }),
      ]);
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle('Suggestions')
        .addFields(
          { name: 'Salon', value: settings.channelId ? `<#${settings.channelId}>` : 'non configuré', inline: true },
          { name: 'Auteur par défaut', value: settings.anonymous ? 'anonyme' : 'visible', inline: true },
          { name: 'Ouvertes', value: String(open), inline: true },
          { name: 'Acceptées', value: String(accepted), inline: true },
          { name: 'Refusées', value: String(rejected), inline: true },
        );
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({ content: 'Il faut la permission « Gérer le serveur ».', ephemeral: true });
      return;
    }
    const short = interaction.options.getString('identifiant', true);
    const choice = interaction.options.getString('decision', true);
    const decision = decisionFromChoice(choice);
    if (!decision) {
      await interaction.reply({ content: 'Décision invalide.', ephemeral: true });
      return;
    }
    const candidates = await prisma.suggestion.findMany({
      where: { botId: ctx.botId, guildId: guild.id },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const found = matchSuggestionBySuffix(candidates, short);
    if (!found) {
      await interaction.reply({ content: `Aucune suggestion ne se termine par « ${short} ».`, ephemeral: true });
      return;
    }
    const reason = interaction.options.getString('raison')?.trim() || '';
    try {
      await prisma.suggestion.update({
        where: { id: found.id },
        data: { status: decision, moderatorId: interaction.user.id, reason },
      });
      await audit(ctx, interaction.user.id, 'suggestions.traiter', guild.id, { suggestion: found.id, decision, reason });
      await interaction.reply({ content: `${suggestionTitle(found.id)} : ${suggestionStatusLabel(decision)}${reason ? ' — ' + reason : ''}.`, ephemeral: true });
    } catch (err) {
      ctx.logger.error('Traitement de suggestion impossible', { guildId: guild.id, suggestion: found.id, error: errorText(err) });
      await interaction.reply({ content: 'Impossible de traiter cette suggestion pour le moment.', ephemeral: true });
    }
  },
};

const submitCommand = {
  data: new SlashCommandBuilder()
    .setName('suggestion')
    .setDescription('Propose une idée pour le serveur')
    .addStringOption((o) => o.setName('texte').setDescription('Ta suggestion (5 à 1000 caractères)').setRequired(true).setMaxLength(1000))
    .addBooleanOption((o) => o.setName('anonyme').setDescription('Publier sans afficher ton nom')),

  async execute(interaction: ChatInputCommandInteraction, ctx: ModuleContext) {
    const guild = interaction.guild;
    if (!guild) {
      await interaction.reply({ content: 'Commande réservée à un serveur.', ephemeral: true });
      return;
    }
    const normalized = normalizeSuggestionContent(interaction.options.getString('texte', true));
    if (!normalized.ok) {
      await interaction.reply({ content: normalized.message, ephemeral: true });
      return;
    }
    const settings = await ctx.getSettings<SuggestionSettings>(guild.id);
    if (!settings.enabled || !settings.channelId) {
      await interaction.reply({ content: 'Les suggestions ne sont pas configurées. Un administrateur peut lancer `/suggestions configurer`.', ephemeral: true });
      return;
    }
    const raw = guild.channels.cache.get(settings.channelId) ?? (await guild.channels.fetch(settings.channelId).catch(() => null));
    if (!raw || !('send' in raw)) {
      await interaction.reply({ content: 'Le salon des suggestions est introuvable ou n’accepte pas les messages.', ephemeral: true });
      return;
    }
    const channel = raw as TextChannel;
    const anonymous = interaction.options.getBoolean('anonyme') ?? settings.anonymous;
    let row: { id: string } | null = null;
    let message: Message | null = null;
    try {
      row = await prisma.suggestion.create({
        data: {
          botId: ctx.botId,
          guildId: guild.id,
          channelId: channel.id,
          authorId: interaction.user.id,
          content: normalized.value,
          status: 'open',
        },
      });
      const embed = new EmbedBuilder()
        .setColor(suggestionColor('open'))
        .setTitle(suggestionTitle(row.id))
        .setDescription(normalized.value)
        .setFooter({ text: suggestionFooter(interaction.user.id, anonymous) })
        .setTimestamp();
      message = await channel.send({ embeds: [embed] });
      await prisma.suggestion.update({ where: { id: row.id }, data: { messageId: message.id } });
    } catch (err) {
      ctx.logger.error('Publication de suggestion impossible', { guildId: guild.id, error: errorText(err) });
      if (message) await message.delete().catch(() => {});
      if (row) await prisma.suggestion.delete({ where: { id: row.id } }).catch(() => {});
      await interaction.reply({ content: 'Impossible de publier la suggestion pour le moment.', ephemeral: true });
      return;
    }
    await message.react('👍').catch((err) => ctx.logger.warn('Réaction 👍 impossible', { error: errorText(err) }));
    await message.react('👎').catch((err) => ctx.logger.warn('Réaction 👎 impossible', { error: errorText(err) }));
    await audit(ctx, interaction.user.id, 'suggestions.soumettre', guild.id, { suggestion: row.id });
    await interaction.reply({ content: `Suggestion publiée dans <#${channel.id}> (${suggestionTitle(row.id)}).`, ephemeral: true });
  },
};

export default defineModule({
  id: 'suggestions',
  name: 'Suggestions',
  version: '1.0.0',
  settingsSchema,
  permissions: ['suggestions.submit', 'suggestions.manage'],
  commands: [command, submitCommand],
});
