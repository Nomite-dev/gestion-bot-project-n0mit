import { defineModule, type ModuleContext } from '@nomite/core';
import { normalizeLocale, translate, uxColor, uxTitle } from '@nomite/core';
import { prisma, sanctionEvents } from '@nomite/database';
import {
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Guild,
} from 'discord.js';
import { z } from 'zod';
import {
  DEFAULT_LADDER,
  PERMISSION_LABEL,
  actionFailureReason,
  activationMessage,
  discordFailureReason,
  describeStep,
  escalationMessage,
  findByShortId,
  formatMinutes,
  missingPermissions,
  normalizeLadder,
  removeStep,
  requiredPermission,
  shortId,
  stepFor,
  upsertStep,
  type Step,
  type StepPermission,
} from './ladder';
import { beginSanction, completeSanction, escalationIdempotencyKey, failSanction, formatCaseNumber, revokeSanction } from './casier';
import { reconcileExpiredSanctions } from './expiry';
import { listOpenAppeals, normalizeCaseNumber, openAppeal, reviewAppeal } from './appeals';
import {
  DEFAULT_MODERATION_STATS_PERIOD,
  MODERATION_REPORT_FORMATS,
  MODERATION_STATS_PERIOD_CHOICES,
  buildModerationReport,
  formatModerationStatsLine,
  resolveModerationPeriod,
  resolveModerationReportFormat,
  summarizeModerationByModerator,
} from './stats';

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
const expiryTimers = new Map<string, ReturnType<typeof setInterval>>();
let listening = false;

interface SanctionRow {
  id: string;
  botId: string;
  guildId: string;
  userId: string;
  type: string;
}

function botPermissionSet(guild: Guild, ladder: Step[]): Set<StepPermission> | null {
  const me = guild.members.me;
  if (!me) return null;
  const present = new Set<StepPermission>();
  for (const step of ladder) {
    const permission = requiredPermission(step.action);
    if (me.permissions.has(PermissionFlagsBits[permission])) present.add(permission);
  }
  return present;
}

const permissionList = (permissions: StepPermission[]) => permissions.map((p) => `« ${PERMISSION_LABEL[p]} »`).join(', ');

async function guildLocale(ctx: ModuleContext, guildId: string): Promise<'fr' | 'en'> {
  try {
    const cfg = await prisma.guildConfig.findUnique({ where: { botId_guildId: { botId: ctx.botId, guildId } }, select: { locale: true } });
    return normalizeLocale(cfg?.locale);
  } catch {
    return 'fr';
  }
}

async function notify(ctx: ModuleContext, guildId: string, description: string) {
  const guild = ctx.client.guilds.cache.get(guildId);
  if (!guild) {
    ctx.logger.debug('Sanction automatique : serveur introuvable pour la notification', { guildId });
    return;
  }
  let logChannelId: string | null = null;
  let locale: 'fr' | 'en' = 'fr';
  try {
    const cfg = await prisma.guildConfig.findUnique({ where: { botId_guildId: { botId: ctx.botId, guildId } } });
    logChannelId = cfg?.logChannelId ?? null;
    locale = normalizeLocale(cfg?.locale);
  } catch (err) {
    ctx.logger.warn('Sanction automatique : configuration du serveur illisible', { guildId, error: String(err) });
    return;
  }
  const ch = logChannelId ? guild.channels.cache.get(logChannelId) : null;
  if (!ch || !ch.isTextBased() || !('send' in ch)) {
    ctx.logger.debug('Sanction automatique : salon de journal non configuré ou introuvable', { guildId, channelId: logChannelId });
    return;
  }
  const embed = new EmbedBuilder().setColor(uxColor('warn')).setTitle(uxTitle('warn', translate(locale, 'sanctions.auto.title'))).setDescription(description).setFooter({ text: translate(locale, 'sanctions.auto.footer') });
  try {
    await ch.send({ embeds: [embed] });
  } catch (err) {
    ctx.logger.warn('Sanction automatique : notification non envoyée', { guildId, channelId: ch.id, error: String(err) });
  }
}

/** Appelé après chaque avertissement enregistré, d'où qu'il vienne. */
async function escalate(ctx: ModuleContext, row: SanctionRow) {
  if (row.type !== 'warn') return;
  const s = await ctx.getSettings<Settings>(row.guildId);
  if (!s.enabled) return;

  const where: Record<string, unknown> = { botId: row.botId, guildId: row.guildId, userId: row.userId, type: 'warn', status: { notIn: ['REVOKED', 'EXPIRED'] } };
  if (s.windowDays > 0) where.createdAt = { gte: new Date(Date.now() - s.windowDays * 86_400_000) };
  const count = await prisma.sanction.count({ where: where as never });

  const step = stepFor(normalizeLadder(s.ladder as Step[]), count);
  if (!step) return;

  const guild = ctx.client.guilds.cache.get(row.guildId);
  if (!guild) {
    ctx.logger.warn('Escalade ignorée : serveur introuvable', { guildId: row.guildId, userId: row.userId });
    return;
  }
  const reason = `Sanction automatique : ${count} avertissements`;
  const autoType = step.action === 'timeout' ? 'mute' : step.action;
  const expiresAt = step.action === 'timeout' && step.minutes ? new Date(Date.now() + step.minutes * 60_000) : null;
  const ledger = await beginSanction({
    botId: row.botId,
    guildId: row.guildId,
    userId: row.userId,
    moderatorId: ctx.client.user?.id ?? ctx.botId,
    type: autoType,
    reason,
    idempotencyKey: escalationIdempotencyKey(row.id, step.action, step.warns),
    expiresAt,
  }).catch(() => ({ id: null, skip: false, duplicate: false, status: null }));
  if (ledger.skip) {
    ctx.logger.info('Escalade déjà enregistrée, non rejouée', { user: row.userId, step: describeStep(step), status: ledger.status });
    await notify(ctx, row.guildId, `<@${row.userId}> : escalade déjà enregistrée (${ledger.status ?? 'APPLIED'}), non rejouée.`);
    return;
  }
  let applied = false;
  let recorded = false;
  let why = '';
  let failureCause: unknown = null;

  const me = guild.members.me;
  const permission = requiredPermission(step.action);
  const botHasPermission = Boolean(me?.permissions.has(PermissionFlagsBits[permission]));
  if (!me) {
    why = 'impossible de vérifier les permissions du bot (membre du bot absent du cache)';
  } else if (!botHasPermission) {
    why = actionFailureReason(step.action, { botHasPermission: false });
  } else {
    try {
      const member = await guild.members.fetch(row.userId).catch(() => null);
      if (step.action === 'ban') {
        if (member && !member.bannable) {
          why = actionFailureReason(step.action, { memberFound: true, botHasPermission: true, hierarchyOk: false });
        } else {
          await guild.members.ban(row.userId, { reason });
          applied = true;
        }
      } else if (!member) {
        why = actionFailureReason(step.action, { memberFound: false });
      } else if (step.action === 'timeout') {
        if (member.moderatable) {
          await member.timeout((step.minutes ?? 60) * 60_000, reason);
          applied = true;
        } else {
          why = actionFailureReason(step.action, { memberFound: true, botHasPermission: true, hierarchyOk: false });
        }
      } else if (member.kickable) {
        await member.kick(reason);
        applied = true;
      } else {
        why = actionFailureReason(step.action, { memberFound: true, botHasPermission: true, hierarchyOk: false });
      }
    } catch (err) {
      failureCause = err;
      why = discordFailureReason(step.action, err);
      ctx.logger.warn('Palier non appliqué', { user: row.userId, step: describeStep(step), reason: why, error: String(err) });
    }
  }

  if (applied) {
    if (ledger.id && (await completeSanction(ledger.id))) {
      recorded = true;
    } else {
      try {
        await prisma.sanction.create({
          data: {
            botId: row.botId,
            guildId: row.guildId,
            userId: row.userId,
            moderatorId: ctx.client.user?.id ?? ctx.botId,
            type: autoType,
            reason,
            status: 'APPLIED',
            appliedAt: new Date(),
            expiresAt,
          },
        });
        recorded = true;
      } catch (err) {
        ctx.logger.error('Sanction appliquée mais non inscrite au dossier', {
          user: row.userId,
          guildId: row.guildId,
          step: describeStep(step),
          error: String(err),
        });
      }
    }
  } else if (ledger.id) {
    await failSanction(ledger.id, failureCause ?? why);
  }
  await notify(ctx, row.guildId, `<@${row.userId}> : ` + escalationMessage(step, { applied, recorded, why }));
}

const permissionError = (interaction: ChatInputCommandInteraction, what: string, locale: 'fr' | 'en' = 'fr') =>
  interaction.reply({ content: translate(locale, 'sanctions.permission.missing', { permission: what }), ephemeral: true });

const dossiers = {
  data: new SlashCommandBuilder()
    .setName('dossiers')
    .setDescription("Historique des sanctions d'un membre et recours")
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
        .addStringOption((o) => o.setName('identifiant').setDescription("Numéro de cas (#12) ou identifiant à 6 caractères").setRequired(true)
          .setAutocomplete(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('recours')
        .setDescription('Ouvre un recours lié à ton numéro de cas')
        .addIntegerOption((o) => o.setName('numero').setDescription('Numéro du cas affiché dans ton dossier').setMinValue(1).setRequired(true))
        .addStringOption((o) => o.setName('motif').setDescription('Explique pourquoi tu contestes cette sanction').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('recours-liste')
        .setDescription('Liste les recours ouverts du serveur'),
    )
    .addSubcommand((s) =>
      s
        .setName('recours-traiter')
        .setDescription('Accepte ou refuse le recours ouvert d’un cas')
        .addIntegerOption((o) => o.setName('numero').setDescription('Numéro de cas').setMinValue(1).setRequired(true))
        .addStringOption((o) => o.setName('decision').setDescription('Décision du staff').setRequired(true).addChoices({ name: 'Accepter', value: 'accepte' }, { name: 'Refuser', value: 'refuse' }))
        .addStringOption((o) => o.setName('note').setDescription('Note interne facultative')),
    )
    .addSubcommand((s) =>
      s
        .setName('stats')
        .setDescription('Résumé léger des sanctions par modérateur et période')
        .addStringOption((o) =>
          o
            .setName('periode')
            .setDescription('Période analysée (30 jours par défaut)')
            .addChoices(...MODERATION_STATS_PERIOD_CHOICES.map((choice) => ({ name: choice.name, value: choice.value }))),
        )
        .addUserOption((o) => o.setName('moderateur').setDescription('Filtrer sur un modérateur précis')),
    )
    .addSubcommand((s) =>
      s
        .setName('rapport')
        .setDescription('Rapport texte réutilisable des sanctions par période')
        .addStringOption((o) =>
          o
            .setName('periode')
            .setDescription('Période analysée (30 jours par défaut)')
            .addChoices(...MODERATION_STATS_PERIOD_CHOICES.map((choice) => ({ name: choice.name, value: choice.value }))),
        )
        .addUserOption((o) => o.setName('moderateur').setDescription('Filtrer sur un modérateur précis'))
        .addStringOption((o) =>
          o
            .setName('format')
            .setDescription('Format de sortie borné (texte par défaut, compact ou CSV)')
            .addChoices(...MODERATION_REPORT_FORMATS.map((choice) => ({ name: choice.name, value: choice.value }))),
        ),
    ),

  async execute(interaction: ChatInputCommandInteraction, ctx: ModuleContext) {
    const guild = interaction.guild;
    const locale = guild ? await guildLocale(ctx, guild.id) : 'fr';
    if (!guild) {
      await interaction.reply({ content: translate(locale, 'sanctions.permission.missing', { permission: PERMISSION_LABEL.ModerateMembers }), ephemeral: true });
      return;
    }
    const sub = interaction.options.getSubcommand();
    const isStaff = Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.ModerateMembers));

    if (sub === 'recours') {
      const numero = normalizeCaseNumber(interaction.options.getInteger('numero', true));
      const motif = interaction.options.getString('motif', true) ?? '';
      const opened = await openAppeal({ botId: ctx.botId, guildId: guild.id, caseNumber: numero, userId: interaction.user.id, reason: motif });
      if (!opened.ok) {
        const messages: Record<string, string> = {
          invalid_case: 'Numéro de cas ou motif invalide.',
          not_found: 'Aucun cas ' + formatCaseNumber(numero) + ' trouvé sur ce serveur.',
          not_owner: 'Tu ne peux ouvrir un recours que pour un cas qui te concerne.',
          already_open: 'Un recours est déjà ouvert pour ce cas.',
          storage_error: 'Recours momentanément impossible. Réessaie plus tard.',
        };
        await interaction.reply({ content: messages[opened.code] ?? 'Recours impossible.', ephemeral: true });
        return;
      }
      await prisma.auditLog
        .create({ data: { actorId: interaction.user.id, action: 'sanctions.recours.ouvrir', target: guild.id, details: { appealId: opened.appeal.id, caseNumber: opened.appeal.caseNumber, sanctionId: opened.appeal.sanctionId } as never } })
        .catch((err) => ctx.logger.warn('Recours non inscrit au journal d’audit', { guildId: guild.id, caseNumber: opened.appeal.caseNumber, error: String(err) }));
      await interaction.reply({ content: 'Recours ouvert pour le cas ' + formatCaseNumber(opened.appeal.caseNumber) + '. Le staff peut maintenant l’examiner.', ephemeral: true });
      return;
    }

    if (!isStaff) {
      await permissionError(interaction, PERMISSION_LABEL.ModerateMembers, locale);
      return;
    }
    await reconcileExpiredSanctions({ prisma: prisma as any, client: ctx.client as any, botId: ctx.botId, logger: ctx.logger }).catch(() => null);

    if (sub === 'stats') {
      const range = resolveModerationPeriod(interaction.options.getString('periode') ?? DEFAULT_MODERATION_STATS_PERIOD);
      const moderator = interaction.options.getUser('moderateur');
      const where: Record<string, unknown> = { botId: ctx.botId, guildId: guild.id };
      if (range.since) where.createdAt = { gte: range.since };
      if (moderator) where.moderatorId = moderator.id;
      let rows: unknown[] | null = null;
      try {
        rows = await prisma.sanction.groupBy({
          by: ['moderatorId', 'type'],
          where: where as never,
          _count: { _all: true },
        });
      } catch (err) {
        ctx.logger.warn('Statistiques de modération indisponibles', { guildId: guild.id, error: String(err) });
      }
      if (rows === null) {
        await interaction.reply({ content: 'Statistiques de modération momentanément indisponibles.', ephemeral: true });
        return;
      }
      const summary = summarizeModerationByModerator(
        rows.map((raw) => {
          const row = raw as { moderatorId?: string; type?: string; _count?: { _all?: number; type?: number } };
          return { moderatorId: row.moderatorId ?? '', type: row.type ?? 'autre', count: row._count?._all ?? row._count?.type ?? 0 };
        }),
        { moderatorId: moderator?.id },
      );
      if (!summary.total) {
        await interaction.reply({ content: 'Aucune sanction enregistrée sur la période : ' + range.label + (moderator ? ' pour <@' + moderator.id + '>' : '') + '.', ephemeral: true });
        return;
      }
      const embed = new EmbedBuilder()
        .setColor(uxColor('info'))
        .setTitle(uxTitle('info', 'Statistiques de modération'))
        .setDescription('Période : **' + range.label + '** · Sanctions : **' + summary.total + '** · Modérateurs actifs : **' + summary.moderatorCount + '**' + (moderator ? ' · Filtre : <@' + moderator.id + '>' : ''))
        .addFields(...summary.top.map((item) => ({ name: '<@' + item.moderatorId + '>', value: formatModerationStatsLine(item), inline: false })))
        .setFooter({ text: summary.moderatorCount > summary.top.length ? summary.top.length + ' premiers modérateurs sur ' + summary.moderatorCount : 'Calcul à la demande, sans minuterie' });
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (sub === 'rapport') {
      const range = resolveModerationPeriod(interaction.options.getString('periode') ?? DEFAULT_MODERATION_STATS_PERIOD);
      const moderator = interaction.options.getUser('moderateur');
      const where: Record<string, unknown> = { botId: ctx.botId, guildId: guild.id };
      if (range.since) where.createdAt = { gte: range.since };
      if (moderator) where.moderatorId = moderator.id;
      let rows: unknown[] | null = null;
      try {
        rows = await prisma.sanction.groupBy({
          by: ['moderatorId', 'type'],
          where: where as never,
          _count: { _all: true },
        });
      } catch (err) {
        ctx.logger.warn('Rapport de modération indisponible', { guildId: guild.id, error: String(err) });
      }
      if (rows === null) {
        await interaction.reply({ content: 'Rapport de modération momentanément indisponible.', ephemeral: true });
        return;
      }
      const summary = summarizeModerationByModerator(
        rows.map((raw) => {
          const row = raw as { moderatorId?: string; type?: string; _count?: { _all?: number; type?: number } };
          return { moderatorId: row.moderatorId ?? '', type: row.type ?? 'autre', count: row._count?._all ?? row._count?.type ?? 0 };
        }),
        { moderatorId: moderator?.id },
      );
      const format = resolveModerationReportFormat(interaction.options.getString('format'));
      await interaction.reply({ content: buildModerationReport(summary, { periodLabel: range.label, moderatorId: moderator?.id, format }), ephemeral: true });
      return;
    }

    if (sub === 'recours-liste') {
      const appeals = await listOpenAppeals({ botId: ctx.botId, guildId: guild.id, take: 20 });
      if (!appeals.length) {
        await interaction.reply({ content: 'Aucun recours ouvert.', ephemeral: true });
        return;
      }
      const lines = appeals.map((a) => formatCaseNumber(a.caseNumber) + ' · <@' + a.userId + '> · <t:' + Math.floor(a.createdAt.getTime() / 1000) + ':d>' + (a.reason ? ' · ' + a.reason.slice(0, 120) : ''));
      const embed = new EmbedBuilder()
        .setColor(uxColor('info'))
        .setTitle(uxTitle('info', 'Recours ouverts'))
        .setDescription(lines.join('\n').slice(0, 4000))
        .setFooter({ text: '20 recours maximum' });
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (sub === 'recours-traiter') {
      const numero = normalizeCaseNumber(interaction.options.getInteger('numero', true));
      const decisionRaw = interaction.options.getString('decision', true);
      const decision = decisionRaw === 'accepte' ? 'ACCEPTED' : 'REFUSED';
      const reviewed = await reviewAppeal({ botId: ctx.botId, guildId: guild.id, caseNumber: numero, reviewerId: interaction.user.id, decision, note: interaction.options.getString('note') ?? '' });
      if (!reviewed.ok) {
        const messages: Record<string, string> = {
          invalid_case: 'Numéro de cas invalide.',
          not_found: 'Aucun recours ouvert pour le cas ' + formatCaseNumber(numero) + '.',
          invalid_transition: 'Ce recours ne peut plus être traité.',
          storage_error: 'Traitement du recours momentanément impossible.',
        };
        await interaction.reply({ content: messages[reviewed.code] ?? 'Traitement impossible.', ephemeral: true });
        return;
      }
      if (decision === 'ACCEPTED' && reviewed.sanction.type === 'ban' && reviewed.sanction.userId) {
        await guild.bans.remove(reviewed.sanction.userId, 'Recours accepté').catch(() => null);
      }
      await prisma.auditLog
        .create({ data: { actorId: interaction.user.id, action: 'sanctions.recours.traiter', target: guild.id, details: { appealId: reviewed.appeal.id, caseNumber: reviewed.appeal.caseNumber, decision } as never } })
        .catch((err) => ctx.logger.warn('Décision de recours non inscrite au journal d’audit', { guildId: guild.id, caseNumber: reviewed.appeal.caseNumber, error: String(err) }));
      await interaction.reply({ content: 'Recours ' + formatCaseNumber(reviewed.appeal.caseNumber) + ' ' + (decision === 'ACCEPTED' ? 'accepté : sanction révoquée.' : 'refusé.'), ephemeral: true });
      return;
    }

    if (sub === 'voir') {
      const user = interaction.options.getUser('membre', true);
      const where = { botId: ctx.botId, guildId: guild.id, userId: user.id, status: { not: 'REVOKED' } };
      const [rows, groups] = await Promise.all([
        prisma.sanction.findMany({ where, orderBy: { createdAt: 'desc' }, take: 15 }),
        prisma.sanction.groupBy({ by: ['type'], where, _count: { _all: true } }),
      ]);
      if (!rows.length) {
        await interaction.reply({ content: translate(locale, 'sanctions.record.empty', { user: '<@' + user.id + '>' }), ephemeral: true });
        return;
      }
      const summary = groups.map((g) => g.type + ' : ' + g._count._all).join(' · ');
      const lines = rows.map(
        (r) => formatCaseNumber((r as any).caseNumber) + ' / ' + shortId(r.id) + ' · ' + r.type + (r.status !== 'APPLIED' ? ' (' + r.status.toLowerCase() + ')' : '') + ' · <t:' + Math.floor(r.createdAt.getTime() / 1000) + ':d> · <@' + r.moderatorId + '>' + (r.reason ? ' · ' + r.reason.slice(0, 80) : ''),
      );
      const embed = new EmbedBuilder()
        .setColor(uxColor('info'))
        .setTitle(uxTitle('info', translate(locale, 'sanctions.record.title', { user: user.username })))
        .setDescription((summary + '\n\n' + lines.join('\n')).slice(0, 4000))
        .setFooter({ text: rows.length === 15 ? '15 dernières sanctions affichées' : 'Dossier complet' });
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    const wanted = interaction.options.getString('identifiant', true);
    const numeric = normalizeCaseNumber(wanted);
    const hit = numeric
      ? await prisma.sanction.findFirst({ where: { botId: ctx.botId, guildId: guild.id, caseNumber: numeric }, select: { id: true, userId: true, type: true } })
      : findByShortId(await prisma.sanction.findMany({ where: { botId: ctx.botId, guildId: guild.id }, orderBy: { createdAt: 'desc' }, take: 500, select: { id: true, userId: true, type: true } }), wanted);
    if (!hit) {
      await interaction.reply({ content: translate(locale, 'sanctions.record.not_found'), ephemeral: true });
      return;
    }
    await revokeSanction(hit.id);
    await prisma.auditLog
      .create({ data: { actorId: interaction.user.id, action: 'sanctions.retirer', target: guild.id, details: { sanction: hit.id, userId: hit.userId, type: hit.type } as never } })
      .catch((err) =>
        ctx.logger.warn('Retrait de sanction non inscrit au journal d’audit', { guildId: guild.id, sanction: hit.id, error: String(err) }),
      );
    await interaction.reply({ content: translate(locale, 'sanctions.record.removed', { type: hit.type, user: '<@' + hit.userId + '>' }), ephemeral: true });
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
    const locale = guild ? await guildLocale(ctx, guild.id) : 'fr';
    if (!guild || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await permissionError(interaction, 'Gérer le serveur', locale);
      return;
    }
    const s = await ctx.getSettings<Settings>(guild.id);
    const ladder = normalizeLadder(s.ladder as Step[]);
    const botPerms = botPermissionSet(guild, ladder);
    const missing = botPerms ? missingPermissions(ladder, (p) => botPerms.has(p)) : [];
    const sub = interaction.options.getSubcommand();

    if (sub === 'statut') {
      const embed = new EmbedBuilder()
        .setColor(uxColor(!s.enabled || missing.length ? 'warn' : 'success'))
        .setTitle(uxTitle(!s.enabled || missing.length ? 'warn' : 'success', translate(locale, 'sanctions.auto.status_title')))
        .addFields(
          { name: 'État', value: s.enabled ? 'activées' : 'désactivées', inline: true },
          { name: 'Avertissements comptés', value: s.windowDays ? `ceux des ${s.windowDays} derniers jours` : 'tous', inline: true },
          { name: 'Paliers', value: ladder.length ? ladder.map(describeStep).join('\n') : 'aucun' },
          {
            name: 'Permissions du bot',
            value: botPerms ? (missing.length ? `manquantes : ${permissionList(missing)}` : 'suffisantes') : 'non vérifiables (bot absent du cache)',
          },
        );
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    let patch: Record<string, unknown>;
    let message: string;
    if (sub === 'activer') {
      const actif = interaction.options.getBoolean('actif', true);
      patch = { enabled: actif };
      message = activationMessage(actif, ladder, botPerms);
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
      .catch((err) =>
        ctx.logger.warn('Réglage d’escalade non inscrit au journal d’audit', { guildId: guild.id, action: `escalade.${sub}`, error: String(err) }),
      );
    await interaction.reply({ content: message, ephemeral: true });
  },
};

export default defineModule({
  id: 'sanctions',
  name: 'Sanctions et dossiers',
  version: '1.4.0',
  settingsSchema,
  permissions: ['sanctions.manage'],
  commands: [dossiers, escalade],
  setup(ctx) {
    // Un seul écouteur pour tout le processus ; chaque bot (re)dépose son contexte à son démarrage.
    contexts.set(ctx.botId, ctx);
    const runExpiry = () => reconcileExpiredSanctions({ prisma: prisma as any, client: ctx.client as any, botId: ctx.botId, logger: ctx.logger }).catch((err) => {
      ctx.logger.warn('Rattrapage des expirations impossible', { error: String(err) });
    });
    void runExpiry();
    const previousTimer = expiryTimers.get(ctx.botId);
    if (previousTimer) clearInterval(previousTimer);
    const timer = setInterval(() => { void runExpiry(); }, 60000);
    if (typeof timer.unref === 'function') timer.unref();
    expiryTimers.set(ctx.botId, timer);
    if (listening) return;
    listening = true;
    sanctionEvents.on('created', (row: SanctionRow) => {
      const c = contexts.get(row.botId);
      if (!c) return;
      escalate(c, row).catch((err) => c.logger.warn('Escalade impossible', { error: String(err) }));
    });
  },
});
