import { defineModule, normalizeLogRoutes, resolveLogChannel, type EventDefinition, type ModuleContext } from '@nomite/core';
import { prisma } from '@nomite/database';
import {
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Guild,
} from 'discord.js';
import { z } from 'zod';
import { checkMessage, RepeatTracker, type AutomodRules, type Violation } from './engine';
import { formatAutomodEvent, formatAutomodReport, planAutomodAction } from './guard';

/**
 * Réglages du module, par serveur et par bot (le gestionnaire les range sous <botId>:automod).
 * Tout est désactivé par défaut : un serveur n'est filtré qu'après /filtre activer oui.
 */
const settingsSchema = z.object({
  enabled: z.boolean().default(false),
  blockInvites: z.boolean().default(true),
  blockLinks: z.boolean().default(false),
  bannedWords: z.array(z.string()).default([]),
  maxMentions: z.number().min(1).max(50).default(5),
  maxCapsPercent: z.number().min(0).max(100).default(70),
  capsMinLength: z.number().min(5).max(200).default(12),
  repeatLimit: z.number().min(2).max(20).default(5),
  action: z.enum(['delete', 'timeout']).default('delete'),
  timeoutMinutes: z.number().min(1).max(10080).default(10),
  exemptRoles: z.array(z.string()).default([]),
  exemptChannels: z.array(z.string()).default([]),
  dryRun: z.boolean().default(false),
});
type Settings = z.infer<typeof settingsSchema>;

const rulesOf = (s: Settings): AutomodRules => ({
  blockInvites: s.blockInvites,
  blockLinks: s.blockLinks,
  bannedWords: s.bannedWords,
  maxMentions: s.maxMentions,
  maxCapsPercent: s.maxCapsPercent,
  capsMinLength: s.capsMinLength,
});

const repeats = new RepeatTracker(60_000);
setInterval(() => repeats.prune(), 120_000).unref();

const ACTION_LABEL: Record<Settings['action'], string> = { delete: 'suppression du message', timeout: 'suppression et exclusion temporaire' };

/** Journalise l'infraction : salon de journal du serveur (s'il est réglé) et événement du bot. */
async function report(ctx: ModuleContext, guild: Guild, userId: string, channelId: string, v: Violation, s: Settings, simulated: boolean) {
  if (!simulated) {
    await prisma.sanction
      .create({ data: { botId: ctx.botId, guildId: guild.id, userId, moderatorId: ctx.client.user?.id ?? ctx.botId, type: 'automod', reason: v.reason } })
      .catch(() => {});
  }
  await prisma.botEvent
    .create({ data: { botId: ctx.botId, kind: simulated ? 'automod-simulation' : 'automod', message: formatAutomodEvent({ rule: v.rule, reason: v.reason, guildName: guild.name, simulated }) } })
    .catch(() => {});

  const cfg = await prisma.guildConfig
    .findUnique({ where: { botId_guildId: { botId: ctx.botId, guildId: guild.id } } })
    .catch(() => null);
  const logsRow = await prisma.moduleSettings
    .findUnique({ where: { guildId_moduleId: { guildId: guild.id, moduleId: ctx.botId + ':logs' } } })
    .catch(() => null);
  const routes = normalizeLogRoutes(((logsRow?.settings ?? {}) as Record<string, unknown>).channels);
  const destination = resolveLogChannel({ routes, legacyChannelId: cfg?.logChannelId ?? null }, 'moderation');
  const ch = destination ? guild.channels.cache.get(destination) : null;
  if (!ch || !ch.isTextBased() || !('send' in ch)) return;

  const text = formatAutomodReport({ userId, channelId, reason: v.reason, actionLabel: ACTION_LABEL[s.action], simulated });
  const embed = new EmbedBuilder()
    .setColor(simulated ? 0x7a8aa0 : 0xe0a800)
    .setTitle(text.title)
    .setDescription(text.description)
    .addFields({ name: 'Réaction', value: text.reaction, inline: true })
    .setFooter({ text: simulated ? 'Automod — simulation' : 'Automod' });
  await ch.send({ embeds: [embed] }).catch(() => {});
}

const onMessage: EventDefinition<'messageCreate'> = {
  event: 'messageCreate',
  async execute(ctx, message) {
    if (!message.guild || message.author.bot || message.system) return;
    const s = await ctx.getSettings<Settings>(message.guild.id);
    if (!s.enabled) return;

    const member = message.member;
    if (member?.permissions.has(PermissionFlagsBits.ManageMessages)) return;
    if (s.exemptChannels.includes(message.channelId)) return;
    if (member && s.exemptRoles.some((id) => member.roles.cache.has(id))) return;

    const mentions = message.mentions.users.size + message.mentions.roles.size;
    let violation = checkMessage(message.content ?? '', mentions, rulesOf(s));
    if (!violation && message.content.trim()) {
      const key = ctx.botId + ':' + message.guild.id + ':' + message.author.id;
      const count = repeats.hit(key, message.content);
      if (count >= s.repeatLimit) {
        repeats.reset(key);
        violation = { rule: 'repetition', reason: count + ' messages identiques en moins d’une minute' };
      }
    }
    if (!violation) return;

    const plan = planAutomodAction(s);
    if (plan.deleteMessage) await message.delete().catch(() => {});
    if (plan.timeoutMinutes !== null && member?.moderatable) {
      await member.timeout(plan.timeoutMinutes * 60_000, 'Automod : ' + violation.reason).catch(() => {});
    }
    await report(ctx, message.guild, message.author.id, message.channelId, violation, s, plan.simulated);
  },
};

const command = {
  data: new SlashCommandBuilder()
    .setName('filtre')
    .setDescription('Automod : filtre les messages (invitations, liens, majuscules, mots, mentions, répétitions)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .setDMPermission(false)
    .addSubcommand((s) => s.setName('statut').setDescription('Affiche les règles actives'))
    .addSubcommand((s) =>
      s
        .setName('activer')
        .setDescription('Active ou désactive le filtrage sur ce serveur')
        .addBooleanOption((o) => o.setName('actif').setDescription('Oui pour activer').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('invitations')
        .setDescription('Bloquer les invitations Discord')
        .addBooleanOption((o) => o.setName('bloquer').setDescription('Oui pour bloquer').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('liens')
        .setDescription('Bloquer tous les liens')
        .addBooleanOption((o) => o.setName('bloquer').setDescription('Oui pour bloquer').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('majuscules')
        .setDescription('Pourcentage de majuscules toléré (100 pour ne plus filtrer)')
        .addIntegerOption((o) => o.setName('pourcentage').setDescription('Entre 0 et 100').setMinValue(0).setMaxValue(100).setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('mentions')
        .setDescription('Nombre de mentions à partir duquel le message est filtré')
        .addIntegerOption((o) => o.setName('maximum').setDescription('Entre 1 et 50').setMinValue(1).setMaxValue(50).setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('repetitions')
        .setDescription('Nombre de messages identiques en une minute avant sanction')
        .addIntegerOption((o) => o.setName('limite').setDescription('Entre 2 et 20').setMinValue(2).setMaxValue(20).setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('mots')
        .setDescription('Ajoute ou retire un mot interdit')
        .addStringOption((o) => o.setName('action').setDescription('Ajouter ou retirer').setRequired(true).addChoices({ name: 'Ajouter', value: 'ajouter' }, { name: 'Retirer', value: 'retirer' }))
        .addStringOption((o) => o.setName('mot').setDescription('Le mot ou la phrase').setRequired(true).setMaxLength(60)),
    )
    .addSubcommand((s) =>
      s
        .setName('action')
        .setDescription('Réaction en cas de message filtré')
        .addStringOption((o) =>
          o
            .setName('type')
            .setDescription('Supprimer le message, ou exclure aussi son auteur')
            .setRequired(true)
            .addChoices({ name: 'Supprimer le message', value: 'delete' }, { name: 'Supprimer et exclure temporairement', value: 'timeout' }),
        )
        .addIntegerOption((o) => o.setName('minutes').setDescription('Durée de l exclusion (1 à 10080)').setMinValue(1).setMaxValue(10080)),
    )
    .addSubcommand((s) =>
      s
        .setName('simulation')
        .setDescription('Mode dry-run : détecte et journalise sans supprimer ni sanctionner')
        .addBooleanOption((o) => o.setName('actif').setDescription('Oui pour activer la simulation').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('ignorer')
        .setDescription('Exempte un salon ou un rôle du filtrage')
        .addStringOption((o) =>
          o
            .setName('cible')
            .setDescription('Salon ou rôle')
            .setRequired(true)
            .addChoices({ name: 'Salon', value: 'salon' }, { name: 'Rôle', value: 'role' }),
        )
        .addStringOption((o) => o.setName('identifiant').setDescription('Identifiant du salon ou du rôle').setRequired(true)),
    ),

  async execute(interaction: ChatInputCommandInteraction, ctx: ModuleContext) {
    const guild = interaction.guild;
    if (!guild) {
      await interaction.reply({ content: 'Commande réservée aux serveurs.', ephemeral: true });
      return;
    }
    const s = await ctx.getSettings<Settings>(guild.id);
    const sub = interaction.options.getSubcommand();
    let patch: Record<string, unknown> | null = null;
    let message = '';

    if (sub === 'statut') {
      const embed = new EmbedBuilder()
        .setColor(0x2f62f0)
        .setTitle('Automod')
        .addFields(
          { name: 'Filtrage', value: s.enabled ? 'activé' : 'désactivé', inline: true },
          { name: 'Réaction', value: ACTION_LABEL[s.action] + (s.action === 'timeout' ? ' (' + s.timeoutMinutes + ' min)' : ''), inline: true },
          { name: 'Simulation', value: s.dryRun ? 'oui (dry-run, aucune sanction réelle)' : 'non', inline: true },
          { name: 'Invitations', value: s.blockInvites ? 'bloquées' : 'tolérées', inline: true },
          { name: 'Liens', value: s.blockLinks ? 'bloqués' : 'tolérés', inline: true },
          { name: 'Majuscules', value: s.maxCapsPercent >= 100 ? 'non filtrées' : s.maxCapsPercent + ' % max dès ' + s.capsMinLength + ' lettres', inline: true },
          { name: 'Mentions', value: 'à partir de ' + s.maxMentions, inline: true },
          { name: 'Répétitions', value: s.repeatLimit + ' messages identiques par minute', inline: true },
          { name: 'Mots interdits', value: s.bannedWords.length ? s.bannedWords.join(', ').slice(0, 1000) : 'aucun' },
          { name: 'Exemptions', value: s.exemptRoles.length || s.exemptChannels.length ? s.exemptChannels.map((id) => '<#' + id + '>').concat(s.exemptRoles.map((id) => '<@&' + id + '>')).join(', ') : 'aucune' },
        );
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (sub === 'activer') {
      const actif = interaction.options.getBoolean('actif', true);
      patch = { enabled: actif };
      message = actif ? 'Automod activé sur ce serveur.' : 'Automod désactivé sur ce serveur.';
    } else if (sub === 'invitations') {
      const bloquer = interaction.options.getBoolean('bloquer', true);
      patch = { blockInvites: bloquer };
      message = bloquer ? 'Invitations Discord bloquées.' : 'Invitations Discord tolérées.';
    } else if (sub === 'liens') {
      const bloquer = interaction.options.getBoolean('bloquer', true);
      patch = { blockLinks: bloquer };
      message = bloquer ? 'Liens bloqués.' : 'Liens tolérés.';
    } else if (sub === 'majuscules') {
      const p = interaction.options.getInteger('pourcentage', true);
      patch = { maxCapsPercent: p };
      message = p >= 100 ? 'Filtre des majuscules désactivé.' : 'Majuscules tolérées : ' + p + ' %.';
    } else if (sub === 'mentions') {
      const n = interaction.options.getInteger('maximum', true);
      patch = { maxMentions: n };
      message = 'Seuil de mentions réglé sur ' + n + '.';
    } else if (sub === 'repetitions') {
      const n = interaction.options.getInteger('limite', true);
      patch = { repeatLimit: n };
      message = 'Sanction après ' + n + ' messages identiques en une minute.';
    } else if (sub === 'mots') {
      const action = interaction.options.getString('action', true);
      const mot = interaction.options.getString('mot', true).trim();
      const set = new Set(s.bannedWords);
      if (action === 'ajouter') set.add(mot);
      else set.delete(mot);
      patch = { bannedWords: [...set] };
      message = action === 'ajouter' ? 'Mot interdit ajouté : « ' + mot + ' ».' : 'Mot retiré de la liste : « ' + mot + ' ».';
    } else if (sub === 'action') {
      const type = interaction.options.getString('type', true) as Settings['action'];
      const minutes = interaction.options.getInteger('minutes');
      patch = { action: type, ...(minutes ? { timeoutMinutes: minutes } : {}) };
      message = 'Réaction réglée sur : ' + ACTION_LABEL[type] + (type === 'timeout' ? ' (' + (minutes ?? s.timeoutMinutes) + ' min)' : '') + '.';
    } else if (sub === 'simulation') {
      const actif = interaction.options.getBoolean('actif', true);
      patch = { dryRun: actif };
      message = actif ? 'Mode simulation Automod activé : détections journalisées sans suppression ni exclusion.' : 'Mode simulation Automod désactivé : actions réelles rétablies.';
    } else if (sub === 'ignorer') {
      const cible = interaction.options.getString('cible', true);
      const id = interaction.options.getString('identifiant', true).trim().replace(/[<#@&!>]/g, '');
      if (!/^\d{5,25}$/.test(id)) {
        await interaction.reply({ content: 'Identifiant invalide.', ephemeral: true });
        return;
      }
      if (cible === 'salon') patch = { exemptChannels: [...new Set([...s.exemptChannels, id])] };
      else patch = { exemptRoles: [...new Set([...s.exemptRoles, id])] };
      message = cible === 'salon' ? 'Salon <#' + id + '> exempté.' : 'Rôle <@&' + id + '> exempté.';
    }

    if (patch) {
      await ctx.setSettings(guild.id, patch);
      await prisma.auditLog
        .create({ data: { actorId: interaction.user.id, action: 'automod.' + sub, target: guild.id, details: patch as never } })
        .catch(() => {});
    }
    await interaction.reply({ content: message, ephemeral: true });
  },
};

export default defineModule({
  id: 'automod',
  name: 'Automod',
  version: '1.1.0',
  settingsSchema,
  permissions: ['automod.manage'],
  commands: [command],
  events: [onMessage as EventDefinition],
});
