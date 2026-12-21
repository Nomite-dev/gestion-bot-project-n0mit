import { defineModule, type EventDefinition, type ModuleContext } from '@nomite/core';
import { prisma } from '@nomite/database';
import { EmbedBuilder, PermissionFlagsBits, SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { z } from 'zod';
import {
  normalizeStarboardEmoji,
  normalizeStarboardThreshold,
  planStarboardUpdate,
  qualifiedStarUserIds,
  setStarboardMessageId,
  STARBOARD_DEFAULT_EMOJI,
  STARBOARD_MAX_ENTRIES,
  STARBOARD_DEFAULT_THRESHOLD,
  type StarboardEntry,
} from './core';

const entrySchema = z.object({
  messageId: z.string(),
  channelId: z.string(),
  authorId: z.string(),
  starboardMessageId: z.string().nullable().optional(),
  stars: z.number().int().min(0).default(0),
  updatedAt: z.number().default(0),
});

const settingsSchema = z.object({
  enabled: z.boolean().default(false),
  channelId: z.string().nullable().optional(),
  emoji: z.string().default(STARBOARD_DEFAULT_EMOJI),
  threshold: z.number().int().min(1).max(20).default(STARBOARD_DEFAULT_THRESHOLD),
  ignoreBots: z.boolean().default(true),
  entries: z.array(entrySchema).max(STARBOARD_MAX_ENTRIES).default([]),
});
type Settings = z.infer<typeof settingsSchema>;

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

function normalized(raw: Partial<Settings> | null | undefined): Settings {
  return {
    enabled: Boolean(raw?.enabled),
    channelId: raw?.channelId ?? null,
    emoji: normalizeStarboardEmoji(raw?.emoji),
    threshold: normalizeStarboardThreshold(raw?.threshold),
    ignoreBots: raw?.ignoreBots !== false,
    entries: Array.isArray(raw?.entries)
      ? raw!.entries.slice(-STARBOARD_MAX_ENTRIES).map((e) => ({
          messageId: String(e.messageId),
          channelId: String(e.channelId),
          authorId: String(e.authorId),
          starboardMessageId: e.starboardMessageId ?? null,
          stars: Math.max(0, Math.floor(Number(e.stars) || 0)),
          updatedAt: Number(e.updatedAt) || 0,
        }))
      : [],
  };
}

async function audit(ctx: ModuleContext, actorId: string, action: string, guildId: string, details: Record<string, unknown>) {
  try {
    await prisma.auditLog.create({ data: { actorId, action, target: guildId, details: details as never } }).catch(() => {});
  } catch (err) {
    ctx.logger.warn('Starboard : action non inscrite au journal d’audit', { action, error: errorText(err) });
  }
}

const command = {
  data: new SlashCommandBuilder()
    .setName('starboard')
    .setDescription('Starboard : met en avant les messages les plus étoilés')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((s) =>
      s
        .setName('configurer')
        .setDescription('Configure le salon starboard, l’emoji et le seuil')
        .addChannelOption((o) => o.setName('salon').setDescription('Salon qui reçoit les messages starboard').setRequired(true))
        .addStringOption((o) => o.setName('emoji').setDescription('Emoji d’étoile (défaut ⭐)').setMaxLength(32))
        .addIntegerOption((o) => o.setName('seuil').setDescription('Nombre d’étoiles requis (1 à 20, défaut 3)').setMinValue(1).setMaxValue(20)),
    )
    .addSubcommand((s) => s.setName('statut').setDescription('Affiche la configuration du starboard'))
    .addSubcommand((s) => s.setName('desactiver').setDescription('Désactive le starboard'))
    .addSubcommand((s) =>
      s
        .setName('supprimer')
        .setDescription('Retire un message du starboard')
        .addStringOption((o) => o.setName('message').setDescription('Identifiant du message d’origine').setRequired(true)),
    ),

  async execute(interaction: ChatInputCommandInteraction, ctx: ModuleContext) {
    const guild = interaction.guild;
    if (!guild || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({ content: 'Il faut la permission « Gérer le serveur ».', ephemeral: true });
      return;
    }
    const sub = interaction.options.getSubcommand();
    const settings = normalized(await ctx.getSettings<Settings>(guild.id));
    if (sub === 'configurer') {
      const channel = interaction.options.getChannel('salon', true);
      if (!('send' in channel) || typeof (channel as { send?: unknown }).send !== 'function') {
        await interaction.reply({ content: 'Choisis un salon textuel pour le starboard.', ephemeral: true });
        return;
      }
      const emoji = interaction.options.getString('emoji');
      const seuil = interaction.options.getInteger('seuil');
      const patch: Record<string, unknown> = { enabled: true, channelId: channel.id };
      if (emoji) patch.emoji = normalizeStarboardEmoji(emoji);
      if (seuil !== null) patch.threshold = normalizeStarboardThreshold(seuil);
      await ctx.setSettings(guild.id, patch);
      await audit(ctx, interaction.user.id, 'starboard.configurer', guild.id, patch);
      const next = normalized(await ctx.getSettings<Settings>(guild.id));
      await interaction.reply({ content: 'Starboard activé dans <#' + channel.id + '> (' + next.emoji + ', seuil ' + next.threshold + ').', ephemeral: true });
      return;
    }
    if (sub === 'statut') {
      const active = settings.entries.filter((e) => e.starboardMessageId).length;
      const embed = new EmbedBuilder()
        .setColor(settings.enabled ? 0xf1c40f : 0x95a5a6)
        .setTitle('Starboard')
        .addFields(
          { name: 'État', value: settings.enabled ? 'activé' : 'désactivé', inline: true },
          { name: 'Salon', value: settings.channelId ? '<#' + settings.channelId + '>' : 'non configuré', inline: true },
          { name: 'Emoji', value: settings.emoji, inline: true },
          { name: 'Seuil', value: String(settings.threshold), inline: true },
          { name: 'Messages publiés', value: String(active), inline: true },
        );
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }
    if (sub === 'desactiver') {
      await ctx.setSettings(guild.id, { enabled: false });
      await audit(ctx, interaction.user.id, 'starboard.desactiver', guild.id, {});
      await interaction.reply({ content: 'Starboard désactivé.', ephemeral: true });
      return;
    }
    const messageId = interaction.options.getString('message', true).trim();
    const entry = settings.entries.find((e) => e.messageId === messageId);
    if (!entry) {
      await interaction.reply({ content: 'Ce message n’est pas dans le starboard.', ephemeral: true });
      return;
    }
    if (entry.starboardMessageId) {
      const raw = settings.channelId ? await ctx.client.channels.fetch(settings.channelId).catch(() => null) : null;
      const starChannel = raw as unknown as { messages?: { fetch?: (id: string) => Promise<{ delete?: () => Promise<unknown> }> } } | null;
      if (starChannel?.messages?.fetch) {
        const sm = await starChannel.messages.fetch(entry.starboardMessageId).catch(() => null);
        if (sm && typeof sm.delete === 'function') await sm.delete().catch(() => {});
      }
    }
    const entries = settings.entries.filter((e) => e.messageId !== messageId);
    await ctx.setSettings(guild.id, { entries });
    await audit(ctx, interaction.user.id, 'starboard.supprimer', guild.id, { messageId });
    await interaction.reply({ content: 'Message retiré du starboard.', ephemeral: true });
  },
};

function starboardPayload(message: any, stars: number, threshold: number, guildId: string, emoji: string) {
  const content = String(message.content ?? '').trim().slice(0, 1000) || '_Message sans texte_';
  const link = typeof message.url === 'string' ? message.url : 'https://discord.com/channels/' + guildId + '/' + message.channelId + '/' + message.id;
  const embed = new EmbedBuilder()
    .setColor(0xf1c40f)
    .setTitle(emoji + ' Starboard')
    .setDescription(content)
    .addFields(
      { name: 'Auteur', value: '<@' + String(message.author?.id ?? 'inconnu') + '>', inline: true },
      { name: 'Étoiles', value: stars + ' / ' + threshold, inline: true },
    )
    .setFooter({ text: 'Message ' + String(message.id) })
    .setTimestamp();
  return { content: emoji + ' ' + stars + ' · ' + link, embeds: [embed] };
}

async function handleReaction(ctx: ModuleContext, rawReaction: any, rawUser: any) {
  try {
    if (!rawReaction?.message || rawUser?.bot) return;
    const guildId = rawReaction.message.guildId ?? rawReaction.message.guild?.id;
    if (!guildId) return;
    const settings = normalized(await ctx.getSettings<Settings>(String(guildId)));
    if (!settings.enabled || !settings.channelId) return;
    if (rawReaction.message.channelId === settings.channelId) return;
    if (normalizeStarboardEmoji(rawReaction.emoji?.name ?? rawReaction.emoji?.id ?? '') !== settings.emoji) return;
    let message = rawReaction.message;
    if (message.partial && typeof message.fetch === 'function') message = await message.fetch().catch(() => null);
    if (!message) return;
    if (settings.ignoreBots && message.author?.bot) return;
    let users: any = null;
    if (typeof rawReaction.users?.fetch === 'function') users = await rawReaction.users.fetch({ limit: 100 }).catch(() => null);
    const list = users ? Array.from(users.values()).map((u: any) => ({ id: String(u.id ?? ''), bot: Boolean(u.bot) })).filter((u: any) => u.id) : [];
    const stars = qualifiedStarUserIds(list, String(message.author?.id ?? '')).length;
    const now = Date.now();
    const plan = planStarboardUpdate(settings.entries, {
      messageId: String(message.id),
      channelId: String(message.channelId),
      authorId: String(message.author?.id ?? 'inconnu'),
      stars,
      threshold: settings.threshold,
      now,
    });
    if (plan.action === 'none' || !plan.entry) return;
    const rawStar = await ctx.client.channels.fetch(settings.channelId).catch(() => null);
    const starChannel = rawStar as unknown as {
      send?: (payload: unknown) => Promise<{ id?: string }>;
      messages?: { fetch?: (id: string) => Promise<{ edit?: (payload: unknown) => Promise<unknown>; delete?: () => Promise<unknown> }> };
    } | null;
    if (!starChannel) return;
    const payload = starboardPayload(message, stars, settings.threshold, String(guildId), settings.emoji);
    if (plan.action === 'post') {
      if (typeof starChannel.send !== 'function') return;
      const sent = await starChannel.send(payload).catch((err) => { ctx.logger.warn('Starboard : publication impossible', { guildId, error: errorText(err) }); return null; });
      if (sent?.id) await ctx.setSettings(String(guildId), { entries: setStarboardMessageId(plan.entries, plan.entry.messageId, String(sent.id), now) });
      return;
    }
    if (plan.action === 'update' && plan.entry.starboardMessageId && starChannel.messages?.fetch) {
      const sm = await starChannel.messages.fetch(plan.entry.starboardMessageId).catch(() => null);
      if (sm && typeof sm.edit === 'function') await sm.edit(payload).catch(() => {});
      await ctx.setSettings(String(guildId), { entries: plan.entries });
      return;
    }
    if (plan.action === 'remove') {
      if (plan.entry.starboardMessageId && starChannel.messages?.fetch) {
        const sm = await starChannel.messages.fetch(plan.entry.starboardMessageId).catch(() => null);
        if (sm && typeof sm.delete === 'function') await sm.delete().catch(() => {});
      }
      await ctx.setSettings(String(guildId), { entries: plan.entries });
    }
  } catch (err) {
    ctx.logger.warn('Starboard : réaction non traitée', { error: errorText(err) });
  }
}

const events = [
  { event: 'messageReactionAdd', async execute(ctx: ModuleContext, reaction: unknown, user: unknown) { await handleReaction(ctx, reaction, user); } },
  { event: 'messageReactionRemove', async execute(ctx: ModuleContext, reaction: unknown, user: unknown) { await handleReaction(ctx, reaction, user); } },
] as unknown as EventDefinition[];

export default defineModule({
  id: 'starboard',
  name: 'Starboard',
  version: '1.0.0',
  defaultEnabled: true,
  settingsSchema,
  permissions: ['starboard.manage'],
  commands: [command],
  events,
});
