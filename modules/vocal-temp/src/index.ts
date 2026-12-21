import { defineModule, type EventDefinition, type ModuleContext } from '@nomite/core';
import { prisma } from '@nomite/database';
import {
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Guild,
  type VoiceChannel,
} from 'discord.js';
import { z } from 'zod';
import {
  canCreateVocalTemp,
  normalizeVocalTempTemplate,
  reconcileVocalTempStates,
  renderVocalTempName,
  shouldDeleteVocalTemp,
  updateVocalTempOccupancy,
  VOCAL_TEMP_DEFAULT_NAME,
  VOCAL_TEMP_MAX_CHANNELS,
  type VocalTempState,
} from './core';

const stateSchema = z.object({
  channelId: z.string(),
  hubId: z.string(),
  ownerId: z.string(),
  createdAt: z.number(),
  emptySince: z.number().nullable().default(null),
});

const settingsSchema = z.object({
  enabled: z.boolean().default(false),
  hubChannelId: z.string().nullable().optional(),
  categoryId: z.string().nullable().optional(),
  nameTemplate: z.string().default(VOCAL_TEMP_DEFAULT_NAME),
  userLimit: z.number().int().min(0).max(99).default(0),
  activeChannels: z.array(stateSchema).max(VOCAL_TEMP_MAX_CHANNELS).default([]),
});
type Settings = z.infer<typeof settingsSchema>;

const CLEANUP_INTERVAL_MS = 60_000;
const cleanupTimers = new Map<string, ReturnType<typeof setInterval>>();
const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

async function audit(ctx: ModuleContext, actorId: string, action: string, guildId: string, details: Record<string, unknown>) {
  await prisma.auditLog
    .create({ data: { actorId, action, target: guildId, details: details as never } })
    .catch((err) => ctx.logger.warn('Vocal temporaire : action non inscrite au journal d’audit', { action, error: errorText(err) }));
}

async function getVoiceChannel(guild: Guild, channelId: string): Promise<VoiceChannel | null> {
  const raw = guild.channels.cache.get(channelId) ?? (await guild.channels.fetch(channelId).catch(() => null));
  if (!raw || raw.type !== ChannelType.GuildVoice) return null;
  return raw as VoiceChannel;
}

function isOccupied(channel: VoiceChannel): boolean {
  return channel.members.some((member) => !member.user.bot);
}

async function refreshChannels(ctx: ModuleContext, guild: Guild, settings: Settings, channelIds: readonly string[], now: number): Promise<{ active: VocalTempState[]; changed: boolean }> {
  const active = [...settings.activeChannels];
  let changed = false;
  for (const id of new Set(channelIds)) {
    const index = active.findIndex((state) => state.channelId === id);
    if (index === -1) continue;
    const channel = await getVoiceChannel(guild, id);
    if (!channel) {
      active.splice(index, 1);
      changed = true;
      continue;
    }
    const occupied = isOccupied(channel);
    const current = active[index]!;
    const next = updateVocalTempOccupancy(current, occupied, now);
    if (next.emptySince !== current.emptySince) {
      active[index] = next;
      changed = true;
    }
    if (shouldDeleteVocalTemp(active[index]!, { now, occupied })) {
      await channel.delete('Salon vocal temporaire vide ou expiré').catch(() => {});
      active.splice(index, 1);
      changed = true;
    }
  }
  return { active, changed };
}

async function cleanupGuild(ctx: ModuleContext, guild: Guild, now: number): Promise<number> {
  const settings = await ctx.getSettings<Settings>(guild.id);
  if (!settings.activeChannels.length) return 0;
  const liveChannelIds = new Set<string>();
  const occupiedById = new Map<string, boolean>();
  for (const state of settings.activeChannels) {
    const channel = await getVoiceChannel(guild, state.channelId);
    if (!channel) continue;
    liveChannelIds.add(channel.id);
    occupiedById.set(channel.id, isOccupied(channel));
  }
  const plan = reconcileVocalTempStates(settings.activeChannels, { liveChannelIds, occupiedById, now });
  let deleted = 0;
  for (const id of plan.deleteIds) {
    const channel = await getVoiceChannel(guild, id);
    if (!channel) continue;
    await channel.delete('Salon vocal temporaire vide ou expiré').catch(() => {});
    deleted += 1;
  }
  const changed = JSON.stringify(plan.keep) !== JSON.stringify(settings.activeChannels);
  if (changed) await ctx.setSettings(guild.id, { activeChannels: plan.keep });
  return deleted + plan.orphanIds.length;
}

async function cleanupAll(ctx: ModuleContext): Promise<void> {
  const now = Date.now();
  for (const guild of ctx.client.guilds.cache.values()) {
    await cleanupGuild(ctx, guild, now).catch((err) => ctx.logger.warn('Nettoyage des salons vocaux temporaires impossible', { guildId: guild.id, error: errorText(err) }));
  }
}

const onVoiceStateUpdate: EventDefinition<'voiceStateUpdate'> = {
  event: 'voiceStateUpdate',
  async execute(ctx, before, after) {
    const guild = after.guild;
    if (!guild) return;
    const settings = await ctx.getSettings<Settings>(guild.id);
    if (!settings.enabled || !settings.hubChannelId) return;
    const member = after.member ?? (await guild.members.fetch(after.id).catch(() => null));
    if (!member) return;
    const now = Date.now();

    if (after.channelId === settings.hubChannelId && before.channelId !== after.channelId) {
      const verdict = canCreateVocalTemp({
        settings,
        userId: after.id,
        isBot: member.user.bot,
        oldChannelId: before.channelId,
        newChannelId: after.channelId,
      });
      if (!verdict.ok) return;
      const hub = await getVoiceChannel(guild, settings.hubChannelId);
      if (!hub) return;
      let created: VoiceChannel | null = null;
      try {
        const raw = await guild.channels.create({
          name: renderVocalTempName(settings.nameTemplate, member.displayName),
          type: ChannelType.GuildVoice,
          parent: settings.categoryId ?? hub.parentId ?? undefined,
          userLimit: settings.userLimit > 0 ? settings.userLimit : undefined,
        });
        if (raw.type !== ChannelType.GuildVoice) {
          await raw.delete('Salon vocal temporaire : type inattendu').catch(() => {});
          return;
        }
        created = raw as VoiceChannel;
        const state: VocalTempState = {
          channelId: created.id,
          hubId: hub.id,
          ownerId: after.id,
          createdAt: now,
          emptySince: null,
        };
        await ctx.setSettings(guild.id, { activeChannels: [...settings.activeChannels, state].slice(-VOCAL_TEMP_MAX_CHANNELS) });
        await member.voice.setChannel(created, 'Salon vocal temporaire').catch((err) => {
          ctx.logger.warn('Déplacement vers le salon vocal temporaire impossible', { guildId: guild.id, channelId: created!.id, error: errorText(err) });
        });
        await audit(ctx, after.id, 'vocal-temp.creer', guild.id, { channelId: created.id, hubId: hub.id, ownerId: after.id });
        ctx.logger.info('Salon vocal temporaire créé', { guildId: guild.id, channelId: created.id, ownerId: after.id });
      } catch (err) {
        if (created) await created.delete('Échec de création du salon vocal temporaire').catch(() => {});
        ctx.logger.warn('Création du salon vocal temporaire impossible', { guildId: guild.id, ownerId: after.id, error: errorText(err) });
      }
      return;
    }

    const watched = [before.channelId, after.channelId].filter((id): id is string => Boolean(id));
    const touched = watched.filter((id) => settings.activeChannels.some((state) => state.channelId === id));
    if (!touched.length) return;
    const { active, changed } = await refreshChannels(ctx, guild, settings, touched, now);
    if (changed) await ctx.setSettings(guild.id, { activeChannels: active });
  },
};

const onChannelDelete: EventDefinition<'channelDelete'> = {
  event: 'channelDelete',
  async execute(ctx, channel) {
    if (!('guild' in channel)) return;
    const guild = channel.guild;
    const settings = await ctx.getSettings<Settings>(guild.id);
    if (!settings.activeChannels.some((state) => state.channelId === channel.id)) return;
    await ctx.setSettings(guild.id, { activeChannels: settings.activeChannels.filter((state) => state.channelId !== channel.id) });
  },
};

const command = {
  data: new SlashCommandBuilder()
    .setName('vocal-temp')
    .setDescription('Salons vocaux temporaires : rejoindre le hub pour créer, suppression automatique')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((s) =>
      s
        .setName('configurer')
        .setDescription('Configure le salon hub et le modèle de nom des salons temporaires')
        .addChannelOption((o) => o.setName('salon').setDescription('Salon vocal hub « rejoindre pour créer »').setRequired(true))
        .addChannelOption((o) => o.setName('categorie').setDescription('Catégorie des salons temporaires'))
        .addStringOption((o) => o.setName('modele').setDescription('Modèle de nom, {user} = pseudo (max 80)').setMaxLength(80))
        .addIntegerOption((o) => o.setName('limite').setDescription('Limite de membres par salon (0 = illimitée, max 99)').setMinValue(0).setMaxValue(99)),
    )
    .addSubcommand((s) => s.setName('statut').setDescription('Affiche la configuration et les salons actifs'))
    .addSubcommand((s) => s.setName('desactiver').setDescription('Désactive les salons vocaux temporaires'))
    .addSubcommand((s) => s.setName('nettoyer').setDescription('Nettoie les états orphelins et supprime les salons vides')),

  async execute(interaction: ChatInputCommandInteraction, ctx: ModuleContext) {
    const guild = interaction.guild;
    if (!guild || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({ content: 'Il faut la permission « Gérer le serveur ».', ephemeral: true });
      return;
    }
    const settings = await ctx.getSettings<Settings>(guild.id);
    const sub = interaction.options.getSubcommand();
    if (sub === 'configurer') {
      const hub = interaction.options.getChannel('salon', true);
      if (hub.type !== ChannelType.GuildVoice) {
        await interaction.reply({ content: 'Choisis un salon vocal comme hub.', ephemeral: true });
        return;
      }
      const category = interaction.options.getChannel('categorie');
      if (category && category.type !== ChannelType.GuildCategory) {
        await interaction.reply({ content: 'Choisis une catégorie pour les salons temporaires.', ephemeral: true });
        return;
      }
      const template = interaction.options.getString('modele');
      const limit = interaction.options.getInteger('limite');
      const patch: Record<string, unknown> = { enabled: true, hubChannelId: hub.id };
      if (category) patch.categoryId = category.id;
      if (template !== null) patch.nameTemplate = normalizeVocalTempTemplate(template);
      if (limit !== null) patch.userLimit = limit;
      await ctx.setSettings(guild.id, patch);
      await audit(ctx, interaction.user.id, 'vocal-temp.configurer', guild.id, patch);
      await interaction.reply({
        content: 'Salons vocaux temporaires activés : le hub est <#' + hub.id + '>.' + (category ? ' Catégorie : <#' + category.id + '>.' : '') + ' Les salons vides sont supprimés automatiquement.',
        ephemeral: true,
      });
      return;
    }
    if (sub === 'statut') {
      const embed = new EmbedBuilder()
        .setColor(settings.enabled ? 0x3498db : 0x95a5a6)
        .setTitle('Salons vocaux temporaires')
        .addFields(
          { name: 'État', value: settings.enabled ? 'activé' : 'désactivé', inline: true },
          { name: 'Hub', value: settings.hubChannelId ? '<#' + settings.hubChannelId + '>' : 'non configuré', inline: true },
          { name: 'Catégorie', value: settings.categoryId ? '<#' + settings.categoryId + '>' : 'héritée du hub', inline: true },
          { name: 'Modèle', value: settings.nameTemplate || VOCAL_TEMP_DEFAULT_NAME, inline: true },
          { name: 'Limite', value: settings.userLimit > 0 ? String(settings.userLimit) + ' membre(s)' : 'illimitée', inline: true },
          { name: 'Salons actifs', value: String(settings.activeChannels.length) + ' / ' + VOCAL_TEMP_MAX_CHANNELS, inline: true },
        );
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }
    if (sub === 'desactiver') {
      await ctx.setSettings(guild.id, { enabled: false });
      await audit(ctx, interaction.user.id, 'vocal-temp.desactiver', guild.id, {});
      await interaction.reply({ content: 'Salons vocaux temporaires désactivés. Les salons déjà créés seront nettoyés à leur expiration.', ephemeral: true });
      return;
    }
    const now = Date.now();
    const keep: VocalTempState[] = [];
    let deleted = 0;
    let orphans = 0;
    for (const state of settings.activeChannels) {
      const channel = await getVoiceChannel(guild, state.channelId);
      if (!channel) {
        orphans += 1;
        continue;
      }
      const occupied = isOccupied(channel);
      const next = updateVocalTempOccupancy(state, occupied, now);
      if (shouldDeleteVocalTemp(next, { now, occupied })) {
        await channel.delete('Nettoyage des salons vocaux temporaires').catch(() => {});
        deleted += 1;
        continue;
      }
      keep.push(next);
    }
    await ctx.setSettings(guild.id, { activeChannels: keep });
    await audit(ctx, interaction.user.id, 'vocal-temp.nettoyer', guild.id, { deleted, orphans, kept: keep.length });
    await interaction.reply({ content: 'Nettoyage terminé : ' + deleted + ' salon(s) supprimé(s), ' + orphans + ' entrée(s) orpheline(s) retirée(s), ' + keep.length + ' salon(s) conservé(s).', ephemeral: true });
  },
};

export default defineModule({
  id: 'vocal-temp',
  name: 'Salons vocaux temporaires',
  version: '1.0.0',
  defaultEnabled: true,
  settingsSchema,
  permissions: ['vocal.temp.manage'],
  commands: [command],
  events: [onVoiceStateUpdate as EventDefinition, onChannelDelete as EventDefinition],
  setup(ctx) {
    const start = () => {
      void cleanupAll(ctx).catch((err) => ctx.logger.warn('Nettoyage initial des salons vocaux temporaires impossible', { error: errorText(err) }));
      if (cleanupTimers.has(ctx.botId)) return;
      const timer = setInterval(() => {
        void cleanupAll(ctx).catch((err) => ctx.logger.warn('Nettoyage des salons vocaux temporaires impossible', { error: errorText(err) }));
      }, CLEANUP_INTERVAL_MS);
      timer.unref?.();
      cleanupTimers.set(ctx.botId, timer);
    };
    if (ctx.client.isReady()) start();
    else ctx.client.once('ready', start);
  },
});
