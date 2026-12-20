import { defineModule, type EventDefinition, type ModuleContext } from '@nomite/sdk';
import { uxColor, uxTitle, type UxTone } from '@nomite/core';
import { EmbedBuilder, PermissionFlagsBits, SlashCommandBuilder, type ChatInputCommandInteraction, type GuildMember, type TextChannel } from 'discord.js';
import { z } from 'zod';
import { DEFAULT_WELCOME_MESSAGE, normalizeWelcomeMessage, parseHexColor, renderWelcomeMessage, welcomeStatusLabel, type WelcomeSettings } from './helpers';

const settingsSchema = z.object({
  channelId: z.string().nullable().optional(),
  message: z.string().min(1).max(1500).default(DEFAULT_WELCOME_MESSAGE),
  color: z.number().int().min(0).max(0xffffff).default(0x5865f2),
  enabled: z.boolean().default(true),
});

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

const command = {
  data: new SlashCommandBuilder()
    .setName('welcome-module')
    .setDescription('Messages d’accueil : configuration et aperçu')
    .setDMPermission(false)
    .addSubcommand((s) =>
      s
        .setName('configurer')
        .setDescription('Configure le salon et le message d’accueil')
        .addChannelOption((o) => o.setName('salon').setDescription('Salon des messages d’accueil').setRequired(true))
        .addStringOption((o) => o.setName('message').setDescription('Variables : {user}, {username}, {server}, {count}').setMaxLength(1500))
        .addStringOption((o) => o.setName('couleur').setDescription('Couleur hexadécimale, ex. #5865f2').setMaxLength(7)),
    )
    .addSubcommand((s) => s.setName('tester').setDescription('Envoie un aperçu du message d’accueil'))
    .addSubcommand((s) => s.setName('statut').setDescription('Affiche la configuration du module welcome')),

  async execute(interaction: ChatInputCommandInteraction, ctx: ModuleContext) {
    const guild = interaction.guild;
    if (!guild) {
      await interaction.reply({ content: 'Commande réservée à un serveur.', ephemeral: true });
      return;
    }
    const sub = interaction.options.getSubcommand();
    const settings = await ctx.getSettings<WelcomeSettings>(guild.id);

    if (sub === 'statut') {
      const tone: UxTone = settings.channelId && settings.enabled !== false ? 'success' : 'warn';
      const embed = new EmbedBuilder()
        .setColor(settings.channelId ? (settings.color ?? 0x5865f2) : uxColor(tone))
        .setTitle(uxTitle(tone, 'Module welcome'))
        .addFields(
          { name: 'État', value: welcomeStatusLabel(settings.enabled !== false), inline: true },
          { name: 'Salon', value: settings.channelId ? '<#' + settings.channelId + '>' : 'non configuré', inline: true },
          { name: 'Message', value: (settings.message || DEFAULT_WELCOME_MESSAGE).slice(0, 1024), inline: false },
        );
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({ content: 'Il faut la permission « Gérer le serveur ».', ephemeral: true });
      return;
    }

    if (sub === 'configurer') {
      const selected = interaction.options.getChannel('salon', true);
      if (!('send' in selected) || typeof selected.send !== 'function') {
        await interaction.reply({ content: 'Le salon d’accueil doit être un salon textuel.', ephemeral: true });
        return;
      }
      const patch: Record<string, unknown> = { channelId: selected.id, enabled: true };
      const rawMessage = interaction.options.getString('message');
      if (rawMessage !== null) {
        const normalized = normalizeWelcomeMessage(rawMessage);
        if (!normalized.ok) {
          await interaction.reply({ content: normalized.message, ephemeral: true });
          return;
        }
        patch.message = normalized.value;
      }
      const rawColor = interaction.options.getString('couleur');
      if (rawColor !== null) {
        const parsed = parseHexColor(rawColor);
        if (parsed === null) {
          await interaction.reply({ content: 'Couleur invalide : utilise un code hexadécimal comme #5865f2.', ephemeral: true });
          return;
        }
        patch.color = parsed;
      }
      await ctx.setSettings(guild.id, patch);
      await interaction.reply({ embeds: [new EmbedBuilder().setColor(uxColor('success')).setTitle(uxTitle('success', 'Accueil configuré')).setDescription('Les nouveaux membres seront accueillis dans <#' + selected.id + '>.').setTimestamp()], ephemeral: true });
      return;
    }

    if (!settings.channelId) {
      await interaction.reply({ content: 'Aucun salon d’accueil configuré. Lance `/welcome-module configurer`.', ephemeral: true });
      return;
    }
    const raw = guild.channels.cache.get(settings.channelId) ?? (await guild.channels.fetch(settings.channelId).catch(() => null));
    if (!raw || !('send' in raw) || typeof raw.send !== 'function') {
      await interaction.reply({ content: 'Le salon d’accueil configuré est introuvable.', ephemeral: true });
      return;
    }
    const channel = raw as TextChannel;
    const text = renderWelcomeMessage(settings.message || DEFAULT_WELCOME_MESSAGE, {
      userId: interaction.user.id,
      username: interaction.user.username,
      guildName: guild.name,
      memberCount: guild.memberCount,
    });
    const embed = new EmbedBuilder().setColor(settings.color ?? 0x5865f2).setDescription(text).setTimestamp();
    try {
      await channel.send({ embeds: [embed] });
      await interaction.reply({ content: 'Aperçu envoyé dans <#' + channel.id + '>.', ephemeral: true });
    } catch (err) {
      ctx.logger.warn('Aperçu welcome impossible', { guildId: guild.id, error: errorText(err) });
      await interaction.reply({ content: 'Impossible d’envoyer l’aperçu dans ce salon.', ephemeral: true });
    }
  },
};

const onMemberJoin: EventDefinition<'guildMemberAdd'> = {
  event: 'guildMemberAdd',
  async execute(ctx, member: GuildMember) {
    try {
      const settings = await ctx.getSettings<WelcomeSettings>(member.guild.id);
      if (settings.enabled === false || !settings.channelId) return;
      const raw = member.guild.channels.cache.get(settings.channelId) ?? (await member.guild.channels.fetch(settings.channelId).catch(() => null));
      if (!raw || !('send' in raw) || typeof raw.send !== 'function') return;
      const channel = raw as TextChannel;
      const text = renderWelcomeMessage(settings.message || DEFAULT_WELCOME_MESSAGE, {
        userId: member.id,
        username: member.user.username,
        guildName: member.guild.name,
        memberCount: member.guild.memberCount,
      });
      const embed = new EmbedBuilder().setColor(settings.color ?? 0x5865f2).setDescription(text).setTimestamp();
      await channel.send({ embeds: [embed] });
    } catch (err) {
      ctx.logger.warn('Message d’accueil non envoyé', { guildId: member.guild.id, userId: member.id, error: errorText(err) });
    }
  },
};

export default defineModule({
  id: 'welcome',
  name: 'Accueil (welcome)',
  version: '1.0.0',
  settingsSchema,
  permissions: ['welcome.config', 'welcome.test'],
  commands: [command],
  events: [onMemberJoin as EventDefinition],
});
