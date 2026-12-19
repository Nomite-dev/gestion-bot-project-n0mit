import { defineModule, type ModuleContext } from '@nomite/core';
import { prisma, sanctionEvents } from '@nomite/database';
import {
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
} from 'discord.js';
import { z } from 'zod';
import {
  DEFAULT_LADDER,
  describeStep,
  findByShortId,
  formatMinutes,
  normalizeLadder,
  removeStep,
  shortId,
  stepFor,
  upsertStep,
  type Step,
} from './ladder';

/**
 * Sanctions automatiques par paliers : quand un membre atteint un certain nombre d'avertissements,
 * le bot applique la réaction prévue (exclusion temporaire, expulsion, bannissement).
 * Désactivé par défaut : rien ne se passe tant que /escalade activer n'a pas été utilisé.
 */
const stepSchema = z.object({
  warns: z.number(),
  action: z.enum(['timeout', 'kick', 'ban']),
  minutes: z.number().optional(),
});

const settingsSchema = z.object({
  enabled: z.boolean().default(false),
  ladder: z.array(stepSchema).default(DEFAULT_LADDER),
  /** 0 = tous les avertissements comptent ; sinon seulement ceux des N derniers jours. */
  windowDays: z.number().min(0).max(365).default(0),
});
type Settings = z.infer<typeof settingsSchema>;

const contexts = new Map<string, ModuleContext>();
let listening = false;

interface SanctionRow {
  id: string;
  botId: string;
  guildId: string;
  userId: string;
  type: string;
}

async function notify(ctx: ModuleContext, guildId: string, description: string) {
  const guild = ctx.client.guilds.cache.get(guildId);
  if (!guild) return;
  const cfg = await prisma.guildConfig
    .findUnique({ where: { botId_guildId: { botId: ctx.botId, guildId } } })
    .catch(() => null);
  const ch = cfg?.logChannelId ? guild.channels.cache.get(cfg.logChannelId) : null;
  if (!ch || !ch.isTextBased() || !('send' in ch)) return;
  const embed = new EmbedBuilder().setColor(0xe0a800).setTitle('Sanction automatique').setDescription(description).setFooter({ text: 'Paliers' });
  await ch.send({ embeds: [embed] }).catch(() => {});
}

/** Appelé après chaque avertissement enregistré, d'où qu'il vienne. */
async function escalate(ctx: ModuleContext, row: SanctionRow) {
  if (row.type !== 'warn') return;
  const s = await ctx.getSettings<Settings>(row.guildId);
  if (!s.enabled) return;

  const where: Record<string, unknown> = { botId: row.botId, guildId: row.guildId, userId: row.userId, type: 'warn' };
  if (s.windowDays > 0) where.createdAt = { gte: new Date(Date.now() - s.windowDays * 86_400_000) };
  const count = await prisma.sanction.count({ where: where as never });

  const step = stepFor(normalizeLadder(s.ladder as Step[]), count);
  if (!step) return;

  const guild = ctx.client.guilds.cache.get(row.guildId);
  if (!guild) return;
  const reason = `Sanction automatique : ${count} avertissements`;
  let done = false;
  let why = '';

  try {
    if (step.action === 'ban') {
      await guild.members.ban(row.userId, { reason });
      done = true;
    } else {
      const member = await guild.members.fetch(row.userId).catch(() => null);
      if (!member) why = 'membre absent du serveur';
      else if (step.action === 'timeout') {
        if (member.moderatable) {
          await member.timeout((step.minutes ?? 60) * 60_000, reason);
          done = true;
        } else why = 'hiérarchie ou permissions insuffisantes';
      } else if (member.kickable) {
        await member.kick(reason);
        done = true;
      } else why = 'hiérarchie ou permissions insuffisantes';
    }
  } catch (err) {
    why = 'erreur Discord';
    ctx.logger.warn('Palier non appliqué', { user: row.userId, step: describeStep(step), error: String(err) });
  }

  if (done) {
    await prisma.sanction
      .create({
        data: {
          botId: row.botId,
          guildId: row.guildId,
          userId: row.userId,
          moderatorId: ctx.client.user?.id ?? ctx.botId,
          type: step.action === 'timeout' ? 'mute' : step.action,
          reason,
        },
      })
      .catch(() => {});
  }
  await notify(
    ctx,
    row.guildId,
    `<@${row.userId}> : ${describeStep(step)}.\n` + (done ? 'Sanction appliquée.' : `⚠️ Non appliquée (${why}).`),
  );
}

const permissionError = (interaction: ChatInputCommandInteraction, what: string) =>
  interaction.reply({ content: `Il faut la permission « ${what} ».`, ephemeral: true });

const dossiers = {
  data: new SlashCommandBuilder()
    .setName('dossiers')
    .setDescription("Historique des sanctions d'un membre")
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .setDMPermission(false)
    .addSubcommand((s) =>
      s
        .setName('voir')
        .setDescription("Affiche le dossier d'un membre")
        .addUserOption((o) => o.setName('membre').setDescription('Le membre').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('retirer')
        .setDescription('Supprime une sanction du dossier (erreur de modération, pardon...)')
        .addStringOption((o) => o.setName('identifiant').setDescription("Identifiant à 6 caractères affiché dans le dossier").setRequired(true)),
    ),

  async execute(interaction: ChatInputCommandInteraction, ctx: ModuleContext) {
    const guild = interaction.guild;
    if (!guild || !interaction.memberPermissions?.has(PermissionFlagsBits.ModerateMembers)) {
      await permissionError(interaction, 'Exclure des membres');
      return;
    }
    const sub = interaction.options.getSubcommand();

    if (sub === 'voir') {
      const user = interaction.options.getUser('membre', true);
      const where = { botId: ctx.botId, guildId: guild.id, userId: user.id };
      const [rows, groups] = await Promise.all([
        prisma.sanction.findMany({ where, orderBy: { createdAt: 'desc' }, take: 15 }),
        prisma.sanction.groupBy({ by: ['type'], where, _count: { _all: true } }),
      ]);
      if (!rows.length) {
        await interaction.reply({ content: `Le dossier de <@${user.id}> est vide.`, ephemeral: true });
        return;
      }
      const summary = groups.map((g) => `${g.type} : ${g._count._all}`).join(' · ');
      const lines = rows.map(
        (r) => `\`${shortId(r.id)}\` · ${r.type} · <t:${Math.floor(r.createdAt.getTime() / 1000)}:d> · <@${r.moderatorId}>` + (r.reason ? ` · ${r.reason.slice(0, 80)}` : ''),
      );
      const embed = new EmbedBuilder()
        .setColor(0x2f62f0)
        .setTitle(`Dossier de ${user.username}`)
        .setDescription(`${summary}\n\n${lines.join('\n')}`.slice(0, 4000))
        .setFooter({ text: rows.length === 15 ? '15 dernières sanctions affichées' : 'Dossier complet' });
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    const wanted = interaction.options.getString('identifiant', true);
    const candidates = await prisma.sanction.findMany({ where: { botId: ctx.botId, guildId: guild.id }, orderBy: { createdAt: 'desc' }, take: 500, select: { id: true, userId: true, type: true } });
    const hit = findByShortId(candidates, wanted);
    if (!hit) {
      await interaction.reply({ content: 'Aucune sanction unique ne correspond à cet identifiant.', ephemeral: true });
      return;
    }
    await prisma.sanction.delete({ where: { id: hit.id } });
    await prisma.auditLog
      .create({ data: { actorId: interaction.user.id, action: 'sanctions.retirer', target: guild.id, details: { sanction: hit.id, userId: hit.userId, type: hit.type } as never } })
      .catch(() => {});
    await interaction.reply({ content: `Sanction « ${hit.type} » de <@${hit.userId}> retirée du dossier.`, ephemeral: true });
  },
};

const escalade = {
  data: new SlashCommandBuilder()
    .setName('escalade')
    .setDescription("Sanctions automatiques selon le nombre d'avertissements")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((s) => s.setName('statut').setDescription('Affiche les paliers'))
    .addSubcommand((s) =>
      s
        .setName('activer')
        .setDescription('Active ou désactive les sanctions automatiques')
        .addBooleanOption((o) => o.setName('actif').setDescription('Oui pour activer').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('palier')
        .setDescription('Ajoute ou modifie un palier')
        .addIntegerOption((o) => o.setName('avertissements').setDescription('Seuil (1 à 100)').setMinValue(1).setMaxValue(100).setRequired(true))
        .addStringOption((o) =>
          o
            .setName('action')
            .setDescription('Sanction appliquée')
            .setRequired(true)
            .addChoices({ name: 'Exclusion temporaire', value: 'timeout' }, { name: 'Expulsion', value: 'kick' }, { name: 'Bannissement', value: 'ban' }),
        )
        .addIntegerOption((o) => o.setName('minutes').setDescription("Durée de l'exclusion en minutes (défaut 60)").setMinValue(1).setMaxValue(40320)),
    )
    .addSubcommand((s) =>
      s
        .setName('retirer')
        .setDescription('Supprime un palier')
        .addIntegerOption((o) => o.setName('avertissements').setDescription('Seuil du palier').setMinValue(1).setMaxValue(100).setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('fenetre')
        .setDescription('Ne compter que les avertissements récents (0 = tous)')
        .addIntegerOption((o) => o.setName('jours').setDescription('Nombre de jours, 0 pour tout compter').setMinValue(0).setMaxValue(365).setRequired(true)),
    ),

  async execute(interaction: ChatInputCommandInteraction, ctx: ModuleContext) {
    const guild = interaction.guild;
    if (!guild || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await permissionError(interaction, 'Gérer le serveur');
      return;
    }
    const s = await ctx.getSettings<Settings>(guild.id);
    const ladder = normalizeLadder(s.ladder as Step[]);
    const sub = interaction.options.getSubcommand();

    if (sub === 'statut') {
      const embed = new EmbedBuilder()
        .setColor(0x2f62f0)
        .setTitle('Sanctions automatiques')
        .addFields(
          { name: 'État', value: s.enabled ? 'activées' : 'désactivées', inline: true },
          { name: 'Avertissements comptés', value: s.windowDays ? `ceux des ${s.windowDays} derniers jours` : 'tous', inline: true },
          { name: 'Paliers', value: ladder.length ? ladder.map(describeStep).join('\n') : 'aucun' },
        );
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    let patch: Record<string, unknown>;
    let message: string;
    if (sub === 'activer') {
      const actif = interaction.options.getBoolean('actif', true);
      patch = { enabled: actif };
      message = actif ? 'Sanctions automatiques activées. Le bot doit pouvoir exclure, expulser et bannir (et être au-dessus du membre dans la hiérarchie).' : 'Sanctions automatiques désactivées.';
    } else if (sub === 'palier') {
      const warns = interaction.options.getInteger('avertissements', true);
      const action = interaction.options.getString('action', true) as Step['action'];
      const minutes = interaction.options.getInteger('minutes') ?? undefined;
      const next = upsertStep(ladder, { warns, action, minutes });
      patch = { ladder: next };
      message = `Palier enregistré : ${describeStep(next.find((x) => x.warns === warns)!)}.`;
    } else if (sub === 'retirer') {
      const warns = interaction.options.getInteger('avertissements', true);
      if (!ladder.some((x) => x.warns === warns)) {
        await interaction.reply({ content: `Aucun palier à ${warns} avertissements.`, ephemeral: true });
        return;
      }
      patch = { ladder: removeStep(ladder, warns) };
      message = `Palier à ${warns} avertissements supprimé.`;
    } else {
      const jours = interaction.options.getInteger('jours', true);
      patch = { windowDays: jours };
      message = jours ? `Seuls les avertissements des ${jours} derniers jours comptent (${formatMinutes(jours * 1440)}).` : 'Tous les avertissements comptent.';
    }

    await ctx.setSettings(guild.id, patch);
    await prisma.auditLog
      .create({ data: { actorId: interaction.user.id, action: `escalade.${sub}`, target: guild.id, details: patch as never } })
      .catch(() => {});
    await interaction.reply({ content: message, ephemeral: true });
  },
};

export default defineModule({
  id: 'sanctions',
  name: 'Sanctions et dossiers',
  version: '1.0.0',
  settingsSchema,
  permissions: ['sanctions.manage'],
  commands: [dossiers, escalade],
  setup(ctx) {
    // Un seul écouteur pour tout le processus ; chaque bot (re)dépose son contexte à son démarrage.
    contexts.set(ctx.botId, ctx);
    if (listening) return;
    listening = true;
    sanctionEvents.on('created', (row: SanctionRow) => {
      const c = contexts.get(row.botId);
      if (!c) return;
      escalate(c, row).catch((err) => c.logger.warn('Escalade impossible', { error: String(err) }));
    });
  },
});
