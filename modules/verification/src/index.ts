import { defineModule, type EventDefinition, type ModuleContext } from '@nomite/core';
import { prisma } from '@nomite/database';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type TextChannel,
} from 'discord.js';
import { z } from 'zod';
import {
  buildArrivalCustomId,
  clampVerificationTimeoutMinutes,
  createArrivalVerification,
  parseArrivalCustomId,
  sweepArrivalVerifications,
  verifyArrival,
  VERIFICATION_COMMAND_NAME,
  VERIFICATION_MODES,
  type ArrivalMode,
  type ArrivalVerificationDb,
  type ArrivalVerificationSettings,
} from './core';

const settingsSchema = z.object({
  enabled: z.boolean().default(false),
  mode: z.enum(['button', 'temp_role']).default('button'),
  channelId: z.string().nullable().optional(),
  tempRoleId: z.string().nullable().optional(),
  verifiedRoleId: z.string().nullable().optional(),
  timeoutMinutes: z.number().int().min(5).max(10080).default(60),
  kickOnTimeout: z.boolean().default(false),
});
type Settings = z.infer<typeof settingsSchema>;

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));
const SWEEP_INTERVAL_MS = 60_000;
const timers = new Map<string, ReturnType<typeof setInterval>>();

function normalized(s: Settings): ArrivalVerificationSettings {
  return {
    enabled: s.enabled,
    mode: s.mode,
    channelId: s.channelId ?? null,
    tempRoleId: s.tempRoleId ?? null,
    verifiedRoleId: s.verifiedRoleId ?? null,
    timeoutMinutes: clampVerificationTimeoutMinutes(s.timeoutMinutes),
    kickOnTimeout: s.kickOnTimeout,
  };
}

const command = {
  data: new SlashCommandBuilder()
    .setName(VERIFICATION_COMMAND_NAME)
    .setDescription('Vérification à l’arrivée : bouton persistant et rôle temporaire')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((s) => s.setName('statut').setDescription('Affiche la configuration de la vérification'))
    .addSubcommand((s) =>
      s
        .setName('configurer')
        .setDescription('Configure la vérification des nouveaux membres')
        .addStringOption((o) =>
          o
            .setName('mode')
            .setDescription('Bouton de vérification ou rôle temporaire')
            .setRequired(true)
            .addChoices({ name: 'Bouton', value: 'button' }, { name: 'Rôle temporaire', value: 'temp_role' }),
        )
        .addChannelOption((o) => o.setName('salon').setDescription('Salon où envoyer le message de vérification').setRequired(true))
        .addRoleOption((o) => o.setName('role-temporaire').setDescription('Rôle retiré à la validation ou à l’expiration'))
        .addRoleOption((o) => o.setName('role-valide').setDescription('Rôle attribué après validation'))
        .addIntegerOption((o) => o.setName('minutes').setDescription('Délai de vérification en minutes (5 à 10080)').setMinValue(5).setMaxValue(10080))
        .addBooleanOption((o) => o.setName('expulser').setDescription('Expulser le membre si la vérification expire')),
    )
    .addSubcommand((s) => s.setName('desactiver').setDescription('Désactive la vérification à l’arrivée')),

  async execute(interaction: ChatInputCommandInteraction, ctx: ModuleContext) {
    const guild = interaction.guild;
    if (!guild || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({ content: 'Il faut la permission « Gérer le serveur ».', ephemeral: true });
      return;
    }
    const s = await ctx.getSettings<Settings>(guild.id);
    const cfg = normalized(s);
    const sub = interaction.options.getSubcommand();

    if (sub === 'statut') {
      const embed = new EmbedBuilder()
        .setColor(cfg.enabled ? 0x2e9e5b : 0xf0a02f)
        .setTitle('Vérification à l’arrivée')
        .addFields(
          { name: 'État', value: cfg.enabled ? 'activée' : 'désactivée', inline: true },
          { name: 'Mode', value: cfg.mode === 'temp_role' ? 'rôle temporaire' : 'bouton', inline: true },
          { name: 'Salon', value: cfg.channelId ? '<#' + cfg.channelId + '>' : 'non configuré', inline: true },
          { name: 'Rôle temporaire', value: cfg.tempRoleId ? '<@&' + cfg.tempRoleId + '>' : 'aucun', inline: true },
          { name: 'Rôle validé', value: cfg.verifiedRoleId ? '<@&' + cfg.verifiedRoleId + '>' : 'aucun', inline: true },
          { name: 'Délai', value: cfg.timeoutMinutes + ' min', inline: true },
          { name: 'Si expiration', value: cfg.kickOnTimeout ? 'expulsion' : 'rôle temporaire retiré', inline: true },
        );
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (sub === 'desactiver') {
      await ctx.setSettings(guild.id, { enabled: false });
      await prisma.auditLog.create({ data: { actorId: interaction.user.id, action: 'verification.desactiver', target: guild.id } }).catch(() => {});
      await interaction.reply({ content: 'Vérification à l’arrivée désactivée.', ephemeral: true });
      return;
    }

    const selected = interaction.options.getChannel('salon', true);
    if (!('isTextBased' in selected) || !(selected as { isTextBased(): boolean }).isTextBased() || !('send' in selected)) {
      await interaction.reply({ content: 'Choisis un salon textuel pour la vérification.', ephemeral: true });
      return;
    }
    const mode = interaction.options.getString('mode', true) as ArrivalMode;
    const tempRole = interaction.options.getRole('role-temporaire');
    const verifiedRole = interaction.options.getRole('role-valide');
    const minutes = interaction.options.getInteger('minutes');
    const expulser = interaction.options.getBoolean('expulser');
    if (mode === 'temp_role' && !tempRole && !cfg.tempRoleId) {
      await interaction.reply({ content: 'Choisis un rôle temporaire pour le mode « Rôle temporaire ».', ephemeral: true });
      return;
    }
    const patch: Record<string, unknown> = {
      enabled: true,
      mode,
      channelId: selected.id,
      ...(tempRole ? { tempRoleId: tempRole.id } : {}),
      ...(verifiedRole ? { verifiedRoleId: verifiedRole.id } : {}),
      ...(minutes !== null ? { timeoutMinutes: clampVerificationTimeoutMinutes(minutes) } : {}),
      ...(expulser !== null ? { kickOnTimeout: expulser } : {}),
    };
    await ctx.setSettings(guild.id, patch);
    await prisma.auditLog.create({ data: { actorId: interaction.user.id, action: 'verification.configurer', target: guild.id, details: patch as never } }).catch(() => {});
    await interaction.reply({ content: 'Vérification configurée dans <#' + selected.id + '> (mode ' + (mode === 'temp_role' ? 'rôle temporaire' : 'bouton') + ').', ephemeral: true });
  },
};

const onMemberJoin: EventDefinition<'guildMemberAdd'> = {
  event: 'guildMemberAdd',
  async execute(ctx, member) {
    if (member.user.bot) return;
    try {
      const raw = await ctx.getSettings<Settings>(member.guild.id);
      const cfg = normalized(raw);
      if (!cfg.enabled || !cfg.channelId) return;
      if (cfg.mode === 'temp_role' && !cfg.tempRoleId) return;
      const rawChannel = member.guild.channels.cache.get(cfg.channelId) ?? (await member.guild.channels.fetch(cfg.channelId).catch(() => null));
      if (!rawChannel || !('send' in rawChannel) || typeof rawChannel.send !== 'function') return;
      const channel = rawChannel as unknown as TextChannel;
      const row = await createArrivalVerification({
        db: prisma as unknown as ArrivalVerificationDb,
        botId: ctx.botId,
        guildId: member.guild.id,
        userId: member.id,
        settings: cfg,
        now: Date.now(),
      });
      if (cfg.tempRoleId) {
        await member.roles.add(cfg.tempRoleId, 'Vérification à l’arrivée').catch((err) =>
          ctx.logger.warn('Rôle temporaire de vérification non attribué', { guildId: member.guild.id, userId: member.id, error: errorText(err) }),
        );
      }
      const embed = new EmbedBuilder()
        .setColor(0x2f62f0)
        .setTitle('Vérifie ton arrivée')
        .setDescription('Clique sur le bouton ci-dessous pour finaliser ton arrivée sur **' + member.guild.name + '**.')
        .addFields({ name: 'Délai', value: cfg.timeoutMinutes + ' minutes', inline: true })
        .setFooter({ text: 'Vérification à l’arrivée' })
        .setTimestamp();
      const button = new ButtonBuilder()
        .setCustomId(buildArrivalCustomId(row.id))
        .setLabel('Je me vérifie')
        .setStyle(ButtonStyle.Primary);
      const sent = await channel.send({
        content: '<@' + member.id + '>',
        embeds: [embed],
        components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button)],
      });
      if (sent && typeof sent === 'object' && 'id' in sent) {
        const messageId = String((sent as { id: string }).id);
        await prisma.arrivalVerification.update({ where: { id: row.id }, data: { messageId } }).catch(() => {});
      }
    } catch (err) {
      ctx.logger.warn('Vérification à l’arrivée non envoyée', { guildId: member.guild.id, userId: member.id, error: errorText(err) });
    }
  },
};

const onInteraction: EventDefinition<'interactionCreate'> = {
  event: 'interactionCreate',
  async execute(ctx, interaction) {
    if (!interaction.isButton()) return;
    const verificationId = parseArrivalCustomId(interaction.customId);
    if (!verificationId) return;
    const guild = interaction.guild;
    if (!guild) {
      await interaction.reply({ content: 'Bouton utilisable uniquement sur un serveur.', ephemeral: true }).catch(() => {});
      return;
    }
    const member = await guild.members.fetch(interaction.user.id).catch(() => null);
    if (!member) {
      await interaction.reply({ content: 'Membre introuvable sur ce serveur.', ephemeral: true }).catch(() => {});
      return;
    }
    const result = await verifyArrival({
      db: prisma as unknown as ArrivalVerificationDb,
      verificationId,
      userId: interaction.user.id,
      now: Date.now(),
      effects: {
        removeTempRole: async (roleId) => { await member.roles.remove(roleId, 'Vérification validée'); },
        addVerifiedRole: async (roleId) => { await member.roles.add(roleId, 'Vérification validée'); },
        kickMember: async () => { await member.kick('Vérification à l’arrivée expirée'); },
      },
    });
    if (!result.ok) {
      const message =
        result.code === 'not_owner' ? 'Ce bouton ne correspond pas à ton compte.'
        : result.code === 'expired' ? 'Ce bouton de vérification a expiré.'
        : result.code === 'already_processed' ? 'Ta vérification est déjà traitée.'
        : result.code === 'effect_failed' ? 'Impossible de mettre à jour tes rôles pour le moment.'
        : 'Vérification introuvable.';
      if (result.code === 'effect_failed') ctx.logger.warn('Vérification : mise à jour des rôles impossible', { guildId: guild.id, userId: interaction.user.id });
      await interaction.reply({ content: message, ephemeral: true }).catch(() => {});
      return;
    }
    const message = interaction.message as unknown as { edit?: (options: { components: unknown[] }) => Promise<unknown> } | null;
    if (message && typeof message.edit === 'function') await message.edit({ components: [] }).catch(() => {});
    await prisma.auditLog.create({ data: { actorId: interaction.user.id, action: 'verification.valider', target: guild.id, details: { verificationId } as never } }).catch(() => {});
    await interaction.reply({ content: 'Vérification validée. Bienvenue sur le serveur !', ephemeral: true }).catch(() => {});
  },
};

async function runSweep(ctx: ModuleContext): Promise<void> {
  const result = await sweepArrivalVerifications({
    db: prisma as unknown as ArrivalVerificationDb,
    guilds: ctx.client.guilds as unknown as { cache: { get(guildId: string): any } },
    botId: ctx.botId,
    now: Date.now(),
    limit: 200,
  });
  if (result.expired || result.kicked || result.failed || result.deferred) {
    ctx.logger.info('Vérifications à l’arrivée expirées traitées', { ...result });
  }
}

export default defineModule({
  id: 'verification',
  name: 'Vérification à l’arrivée',
  version: '1.0.1',
  settingsSchema,
  permissions: ['verification.manage'],
  commands: [command],
  events: [onMemberJoin as EventDefinition, onInteraction as EventDefinition],
  setup(ctx) {
    if (timers.has(ctx.botId)) return;
    const timer = setInterval(() => {
      void runSweep(ctx).catch((err) => ctx.logger.warn('Balayage des vérifications impossible', { error: errorText(err) }));
    }, SWEEP_INTERVAL_MS);
    timer.unref?.();
    timers.set(ctx.botId, timer);
    void runSweep(ctx).catch((err) => ctx.logger.warn('Balayage initial des vérifications impossible', { error: errorText(err) }));
  },
});
