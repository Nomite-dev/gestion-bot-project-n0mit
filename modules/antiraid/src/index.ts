import { defineModule, type EventDefinition, type ModuleContext } from '@nomite/core';
import { normalizeLogRoutes, resolveLogChannel, uxColor, uxTitle } from '@nomite/core';
import { prisma } from '@nomite/database';
import {
  AuditLogEvent,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type Guild,
  type GuildMember,
} from 'discord.js';
import { z } from 'zod';
import { buildShardPartitionKey, buildShardPlan, shardOwnershipForGuild } from '../../../apps/bot/src/sharding';
import { ACTION_LABELS, RaidState, SlidingCounter, assess, effectiveAction, isExempt } from './detector';
import { antiRaidAlertTitle, planAntiRaidAction } from './guard';
import { classifySensitiveAudit, selectDangerousRoles, sensitiveActionLabel, type SensitiveAuditAction, type SensitiveAuditChange } from './sensitive';
import {
  beginAntiRaidAction,
  completeAntiRaidAction,
  failAntiRaidAction,
  failureStatus,
  openAntiRaidIncident,
  reloadAntiRaidLedger,
  resolveAntiRaidIncident,
} from './incidents';

/**
 * Réglages par serveur. Les clés historiques (enabled, joinsPerMinute) restent
 * compatibles avec ce que le panneau `!config` écrivait déjà.
 */
const settingsSchema = z.object({
  enabled: z.boolean().default(false),
  joinsPerMinute: z.number().min(3).max(50).default(8),
  action: z.enum(['alert', 'quarantine', 'timeout', 'kick']).default('alert'),
  quarantineRoleId: z.string().optional(),
  raidMinutes: z.number().min(1).max(120).default(10),
  nukeEnabled: z.boolean().default(false),
  nukeLimit: z.number().min(2).max(20).default(3),
  webhookLimit: z.number().min(2).max(20).default(3),
  ruleChannels: z.boolean().default(true),
  ruleRoles: z.boolean().default(true),
  ruleWebhooks: z.boolean().default(true),
  whitelist: z.array(z.string()).default([]),
  dryRun: z.boolean().default(false),
  guardEnabled: z.boolean().default(false),
  guardMode: z.enum(['alert', 'secure']).default('alert'),
  guardDangerousRoleIds: z.array(z.string()).default([]),
});
type Settings = z.infer<typeof settingsSchema>;

const joins = new SlidingCounter(60_000);
const nukes = new SlidingCounter(60_000);
const raids = new RaidState();
const simulatedRaids = new RaidState();
/** Incident persistant en cours par serveur (clé bot:guild). */
const activeIncidents = new Map<string, string>();
/** Derniers arrivants (60 s), pour appliquer l'action aussi à ceux qui ont précédé le déclenchement. */
const recent = new Map<string, Array<{ member: GuildMember; at: number }>>();

setInterval(() => {
  joins.prune();
  nukes.prune();
  const now = Date.now();
  for (const [k, list] of recent) {
    const keep = list.filter((x) => now - x.at < 60_000);
    if (keep.length) recent.set(k, keep);
    else recent.delete(k);
  }
}, 120_000).unref();

/** Cle partitionnee shard + guild + bot : aucun compteur partage entre deux guildes ou shards. */
const key = (ctx: ModuleContext, guildId: string) =>
  buildShardPartitionKey(guildId, buildShardPlan(), 'antiraid', ctx.botId) ?? `${ctx.botId}:${guildId}`;
const ownedGuild = (guildId: string) => shardOwnershipForGuild(guildId, buildShardPlan()).owned;

async function alert(ctx: ModuleContext, guild: Guild, title: string, description: string, simulated = false) {
  const cfg = await prisma.guildConfig
    .findUnique({ where: { botId_guildId: { botId: ctx.botId, guildId: guild.id } } })
    .catch(() => null);
  const logsRow = await prisma.moduleSettings
    .findUnique({ where: { guildId_moduleId: { guildId: guild.id, moduleId: ctx.botId + ':logs' } } })
    .catch(() => null);
  const routes = normalizeLogRoutes(((logsRow?.settings ?? {}) as Record<string, unknown>).channels);
  const destination = resolveLogChannel({ routes, legacyChannelId: cfg?.logChannelId ?? null }, 'moderation');
  const ch = destination ? guild.channels.cache.get(destination) : null;
  const shownTitle = antiRaidAlertTitle(title, simulated);
  if (ch && ch.isTextBased() && 'send' in ch) {
    const embed = new EmbedBuilder().setColor(simulated ? 0x7a8aa0 : uxColor('error')).setTitle(simulated ? shownTitle : uxTitle('error', shownTitle)).setDescription((simulated ? '[SIMULATION] ' : '') + description).setFooter({ text: simulated ? 'AntiRaid — simulation' : 'AntiRaid' }).setTimestamp();
    await ch.send({ embeds: [embed] }).catch(() => {});
  }
  await prisma.botEvent
    .create({ data: { botId: ctx.botId, kind: simulated ? 'antiraid-simulation' : 'antiraid', message: shownTitle + ' (' + guild.name + ')' } })
    .catch(() => {});
}

/**
 * Applique l'action graduée à un membre. Ne sanctionne jamais un bot, le
 * propriétaire ou un membre de confiance ; sans rôle de quarantaine, retombe
 * sur une alerte. Renvoie un libellé lisible de ce qui a été fait.
 */
async function applyAction(ctx: ModuleContext, member: GuildMember, s: Settings, urgency: 'calme' | 'vigilance' | 'alerte' | 'critique', incidentId?: string | null): Promise<string> {
  if (isExempt({ id: member.id, isBot: member.user.bot }, { ownerId: member.guild.ownerId, botId: ctx.client.user?.id, whitelist: s.whitelist })) {
    return 'membre protégé';
  }
  const plan = planAntiRaidAction({ dryRun: s.dryRun, action: s.action, urgency, hasQuarantineRole: Boolean(s.quarantineRoleId) });
  const act = plan.action;
  if (plan.simulated) {
    ctx.logger.info('Action AntiRaid simulée', { member: member.id, action: act, urgency });
    return plan.label;
  }
  if (act === 'alert') return ACTION_LABELS.alert;
  let ledgerKey: string | null = null;
  if (incidentId) {
    try {
      const begun = await beginAntiRaidAction(incidentId, act, member.id);
      if (begun.skip) return ACTION_LABELS[act] + ' (déjà appliquée)';
      ledgerKey = begun.key;
    } catch { /* registre indisponible : action directe */ }
  }
  try {
    if (act === 'quarantine' && s.quarantineRoleId) {
      await member.roles.add(s.quarantineRoleId, 'AntiRaid : quarantaine');
    } else if (act === 'timeout') {
      await member.timeout(s.raidMinutes * 60_000, 'AntiRaid : exclusion temporaire');
    } else if (act === 'kick') {
      await member.kick('AntiRaid : expulsion pendant un raid');
    }
    if (ledgerKey) await completeAntiRaidAction(ledgerKey);
    ctx.logger.info('Action AntiRaid appliquée', { member: member.id, action: act, urgency });
    return ACTION_LABELS[act];
  } catch (err) {
    const status = ledgerKey ? await failAntiRaidAction(ledgerKey, err) : failureStatus(err);
    ctx.logger.warn(status === 'UNKNOWN' ? 'Action AntiRaid au résultat incertain (timeout)' : 'Action AntiRaid impossible (permissions ou hiérarchie)', { member: member.id, action: act, urgency, status, error: String(err) });
    return status === 'UNKNOWN' ? 'résultat incertain (timeout)' : 'échec (permissions ou hiérarchie)';
  }
}

const onJoin: EventDefinition<'guildMemberAdd'> = {
  event: 'guildMemberAdd',
  async execute(ctx, member) {
    if (!ownedGuild(member.guild.id)) return;
    const s = await ctx.getSettings<Settings>(member.guild.id);
    // Aucune règle active : aucune sanction, aucun comptage.
    if (!s.enabled || member.user.bot) return;

    const k = key(ctx, member.guild.id);
    const list = recent.get(k) ?? [];
    list.push({ member, at: Date.now() });
    recent.set(k, list.slice(-50));

    const count = joins.hit(k);
    const verdict = assess(count, s.joinsPerMinute);
    const state = s.dryRun ? simulatedRaids : raids;
    if (!state.active(k) && verdict.hit) {
      state.start(k, s.raidMinutes * 60_000);
      joins.reset(k);
      const incident = s.dryRun ? null : await openAntiRaidIncident(ctx.botId, member.guild.id, 'raid', verdict.urgency).catch(() => null);
      if (incident) activeIncidents.set(k, incident.id);
      const planned = planAntiRaidAction({ dryRun: s.dryRun, action: s.action, urgency: verdict.urgency, hasQuarantineRole: Boolean(s.quarantineRoleId) });
      await alert(
        ctx,
        member.guild,
        verdict.urgency === 'critique' ? 'Raid critique détecté' : 'Raid détecté',
        `${count} arrivées en moins d'une minute (seuil ${s.joinsPerMinute}, urgence : ${verdict.urgency}). Mode raid actif ${s.raidMinutes} min, réaction : ${planned.label}.` +
          '\nUtilise `/antiraid lever` pour le terminer, et pense à monter le niveau de vérification du serveur.',
        s.dryRun,
      );
      const results = new Map<string, number>();
      for (const x of recent.get(k) ?? []) {
        const done = await applyAction(ctx, x.member, s, verdict.urgency, incident?.id ?? null);
        results.set(done, (results.get(done) ?? 0) + 1);
      }
      ctx.logger.info(s.dryRun ? 'Raid simulé' : 'Raid traité', { guild: member.guild.id, count, urgency: verdict.urgency, actions: Object.fromEntries(results) });
      return;
    }
    if (state.active(k)) await applyAction(ctx, member, s, 'alerte', activeIncidents.get(k) ?? null);
  },
};

type DestructionKind = 'channels' | 'roles' | 'webhooks';

/** Anti-saccage : suppressions en série de salons, rôles ou webhooks par la même personne. */
async function handleDestructor(ctx: ModuleContext, guild: Guild, who: string, kind: DestructionKind, what: string) {
  if (!ownedGuild(guild.id)) return;
  const s = await ctx.getSettings<Settings>(guild.id);
  if (!s.nukeEnabled) return;
  const ruleActive = kind === 'channels' ? s.ruleChannels : kind === 'roles' ? s.ruleRoles : s.ruleWebhooks;
  if (!ruleActive) return;
  const limit = kind === 'webhooks' ? s.webhookLimit : s.nukeLimit;
  if (isExempt({ id: who }, { ownerId: guild.ownerId, botId: ctx.client.user?.id, whitelist: s.whitelist })) return;

  const k = `${key(ctx, guild.id)}:${who}:${kind}`;
  const count = nukes.hit(k);
  const verdict = assess(count, limit);
  if (!verdict.hit) return;
  nukes.reset(k);

  if (s.dryRun) {
    const planned = verdict.urgency === 'critique'
      ? 'tous ses rôles auraient été retirés et une exclusion temporaire de ' + s.raidMinutes + ' min aurait été appliquée'
      : 'tous ses rôles auraient été retirés';
    await alert(
      ctx,
      guild,
      verdict.urgency === 'critique' ? 'Saccage critique détecté' : 'Saccage détecté',
      '<@' + who + '> a supprimé ' + count + ' ' + what + ' en moins d\'une minute (seuil ' + limit + ', urgence : ' + verdict.urgency + ') : [SIMULATION] ' + planned + '.',
      true,
    );
    ctx.logger.info('Saccage simulé', { guild: guild.id, who, kind, count, urgency: verdict.urgency });
    return;
  }

  let result = 'membre introuvable ou non sanctionnable (hiérarchie ou permissions)';
  const member = await guild.members.fetch(who).catch(() => null);
  if (member?.manageable) {
    const reason = 'AntiRaid : suppressions en série';
    const incident = await openAntiRaidIncident(ctx.botId, guild.id, 'nuke', verdict.urgency).catch(() => null);
    const ledger = incident ? await beginAntiRaidAction(incident.id, 'strip-roles', who).catch(() => null) : null;
    if (ledger?.skip) {
      result = 'action déjà appliquée, non rejouée';
    } else {
      try {
        await member.roles.set([], reason);
        result = 'tous ses rôles ont été retirés';
        if (verdict.urgency === 'critique') {
          await member.timeout(s.raidMinutes * 60_000, reason).catch(() => {});
          result += ` et exclusion temporaire de ${s.raidMinutes} min`;
        }
        if (ledger) await completeAntiRaidAction(ledger.key);
      } catch (err) {
        const status = ledger ? await failAntiRaidAction(ledger.key, err) : failureStatus(err);
        ctx.logger.warn(status === 'UNKNOWN' ? 'Sanction anti-saccage incertaine (timeout)' : 'Sanction anti-saccage impossible', { member: who, status, error: String(err) });
        result = status === 'UNKNOWN' ? 'résultat incertain (timeout)' : 'échec (permissions ou hiérarchie)';
      }
    }
    await resolveAntiRaidIncident(incident?.id);
  }
  await alert(
    ctx,
    guild,
    verdict.urgency === 'critique' ? 'Saccage critique détecté' : 'Saccage détecté',
    `<@${who}> a supprimé ${count} ${what} en moins d'une minute (seuil ${limit}, urgence : ${verdict.urgency}) : ${result}.`,
  );
  ctx.logger.info('Saccage traité', { guild: guild.id, who, kind, count, urgency: verdict.urgency });
}

async function onDestruction(ctx: ModuleContext, guild: Guild, type: AuditLogEvent, kind: DestructionKind, what: string) {
  const logs = await guild.fetchAuditLogs({ type, limit: 1 }).catch(() => null);
  const entry = logs?.entries.first();
  if (!entry?.executorId || Date.now() - entry.createdTimestamp > 5_000) return;
  await handleDestructor(ctx, guild, entry.executorId, kind, what);
}

/** Les suppressions de webhooks n'ont pas d'événement gateway : on lit les logs d'audit toutes les 30 s. */
const webhookSeen = new Map<string, number>();
const sensitiveSeen = new Map<string, number>();
const pollers = new Map<string, ReturnType<typeof setInterval>>();

async function pollWebhookAudit(ctx: ModuleContext) {
  for (const guild of ctx.client.guilds.cache.values()) {
    if (!ownedGuild(guild.id)) continue;
    const k = key(ctx, guild.id);
    const since = webhookSeen.get(k);
    if (since === undefined) {
      webhookSeen.set(k, Date.now());
      continue;
    }
    const s = await ctx.getSettings<Settings>(guild.id);
    if (!s.nukeEnabled || !s.ruleWebhooks) continue;
    const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.WebhookDelete, limit: 25 }).catch(() => null);
    if (!logs) continue;
    let max = since;
    const entries = [...logs.entries.values()]
      .filter((e) => e.createdTimestamp > since)
      .sort((a, b) => a.createdTimestamp - b.createdTimestamp);
    for (const e of entries) {
      if (e.createdTimestamp > max) max = e.createdTimestamp;
      if (e.executorId && Date.now() - e.createdTimestamp < 120_000) {
        await handleDestructor(ctx, guild, e.executorId, 'webhooks', 'webhooks');
      }
    }
    webhookSeen.set(k, max);
  }
}

function sensitiveActionFromAudit(action: AuditLogEvent): SensitiveAuditAction | null {
  switch (action) {
    case AuditLogEvent.WebhookCreate: return 'webhook_create';
    case AuditLogEvent.WebhookUpdate: return 'webhook_update';
    case AuditLogEvent.RoleCreate: return 'role_create';
    case AuditLogEvent.RoleUpdate: return 'role_update';
    case AuditLogEvent.ChannelUpdate: return 'channel_update';
    default: return null;
  }
}

async function handleSensitive(ctx: ModuleContext, guild: Guild, entry: { executorId?: string | null; id: string }, action: SensitiveAuditAction, reason: string) {
  const s = await ctx.getSettings<Settings>(guild.id);
  if (!s.guardEnabled) return;
  const who = entry.executorId;
  if (!who) return;
  if (isExempt({ id: who }, { ownerId: guild.ownerId, botId: ctx.client.user?.id, whitelist: s.whitelist })) return;
  let result = 'alerte seule';
  if (s.guardMode === 'secure') {
    if (s.dryRun) {
      result = '[SIMULATION] des rôles dangereux auraient été retirés';
    } else {
      const member = await guild.members.fetch(who).catch(() => null);
      if (member?.manageable) {
        const me = guild.members.me;
        const maxPosition = me?.roles.highest.position ?? 0;
        const roles = [...member.roles.cache.values()]
          .filter((role) => role.id !== guild.id)
          .map((role) => ({ id: role.id, permissions: role.permissions.bitfield, managed: role.managed, position: role.position }));
        const ids = selectDangerousRoles(roles, { configuredRoleIds: s.guardDangerousRoleIds, maxPosition });
        if (ids.length) {
          try {
            await member.roles.remove(ids, 'AntiRaid : garde ciblée');
            result = ids.length + ' rôle(s) dangereux retiré(s) à <@' + who + '>';
          } catch (err) {
            result = 'échec du retrait des rôles dangereux (permissions ou hiérarchie)';
            ctx.logger.warn('Garde ciblée : retrait des rôles impossible', { guild: guild.id, member: who, error: String(err) });
          }
        } else {
          result = 'aucun rôle dangereux retirable';
        }
      } else {
        result = 'membre introuvable ou non sanctionnable (hiérarchie ou permissions)';
      }
    }
  }
  await alert(
    ctx,
    guild,
    'Garde ciblée : ' + sensitiveActionLabel(action),
    '<@' + who + '> — ' + reason + '. ' + (s.guardMode === 'secure' ? 'Mode sécurisé : ' : 'Mode alerte : ') + result + '.',
    s.dryRun,
  );
  ctx.logger.info('Garde ciblée AntiRaid', { guild: guild.id, who, action, reason, mode: s.guardMode, result, simulated: s.dryRun });
}

async function pollSensitiveAudit(ctx: ModuleContext) {
  for (const guild of ctx.client.guilds.cache.values()) {
    if (!ownedGuild(guild.id)) continue;
    const k = key(ctx, guild.id);
    const since = sensitiveSeen.get(k);
    if (since === undefined) {
      sensitiveSeen.set(k, Date.now());
      continue;
    }
    const s = await ctx.getSettings<Settings>(guild.id);
    if (!s.guardEnabled) continue;
    const logs = await guild.fetchAuditLogs({ limit: 50 }).catch(() => null);
    if (!logs) continue;
    let max = since;
    const entries = [...logs.entries.values()]
      .filter((e) => e.createdTimestamp > since)
      .sort((a, b) => a.createdTimestamp - b.createdTimestamp);
    for (const entry of entries) {
      if (entry.createdTimestamp > max) max = entry.createdTimestamp;
      if (!entry.executorId || Date.now() - entry.createdTimestamp >= 120_000) continue;
      const action = sensitiveActionFromAudit(entry.action);
      if (!action) continue;
      const changes: SensitiveAuditChange[] = (entry.changes ?? []).map((c) => ({
        key: String(c.key),
        old_value: (c as unknown as { old_value?: unknown; old?: unknown }).old_value ?? (c as unknown as { old?: unknown }).old,
        new_value: (c as unknown as { new_value?: unknown; new?: unknown }).new_value ?? (c as unknown as { new?: unknown }).new,
      }));
      const verdict = classifySensitiveAudit(action, changes);
      if (!verdict.sensitive) continue;
      await handleSensitive(ctx, guild, entry, action, verdict.reason);
    }
    sensitiveSeen.set(k, max);
  }
}

const onChannelDelete: EventDefinition<'channelDelete'> = {
  event: 'channelDelete',
  async execute(ctx, channel) {
    if ('guild' in channel) await onDestruction(ctx, channel.guild, AuditLogEvent.ChannelDelete, 'channels', 'salons');
  },
};

const onRoleDelete: EventDefinition<'roleDelete'> = {
  event: 'roleDelete',
  async execute(ctx, role) {
    await onDestruction(ctx, role.guild, AuditLogEvent.RoleDelete, 'roles', 'rôles');
  },
};

const command = {
  data: new SlashCommandBuilder()
    .setName('antiraid')
    .setDescription('Protection contre les raids et le saccage du serveur')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((s) => s.setName('statut').setDescription('Affiche la configuration actuelle'))
    .addSubcommand((s) =>
      s
        .setName('activer')
        .setDescription('Active ou désactive la détection de raid')
        .addBooleanOption((o) => o.setName('actif').setDescription('Oui pour activer').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('seuil')
        .setDescription("Nombre d'arrivées par minute qui déclenche le mode raid")
        .addIntegerOption((o) => o.setName('arrivees').setDescription('Entre 3 et 50').setMinValue(3).setMaxValue(50).setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('action')
        .setDescription('Réaction envers les nouveaux arrivants pendant un raid')
        .addStringOption((o) =>
          o
            .setName('type')
            .setDescription('Que faire des nouveaux arrivants')
            .setRequired(true)
            .addChoices(
              { name: 'Alerte seule', value: 'alert' },
              { name: 'Quarantaine (rôle)', value: 'quarantine' },
              { name: 'Exclusion temporaire', value: 'timeout' },
              { name: 'Expulsion', value: 'kick' },
            ),
        )
        .addRoleOption((o) => o.setName('role').setDescription('Rôle de quarantaine (pour la quarantaine)')),
    )
    .addSubcommand((s) =>
      s
        .setName('saccage')
        .setDescription('Active ou désactive la protection contre les suppressions en série')
        .addBooleanOption((o) => o.setName('actif').setDescription('Oui pour activer').setRequired(true))
        .addIntegerOption((o) => o.setName('limite').setDescription('Suppressions par minute avant sanction (2 à 20)').setMinValue(2).setMaxValue(20))
        .addBooleanOption((o) => o.setName('webhooks').setDescription('Activer ou désactiver la règle webhooks')),
    )
    .addSubcommand((s) =>
      s
        .setName('simulation')
        .setDescription('Mode dry-run : détecte et journalise sans quarantaine, exclusion ni expulsion')
        .addBooleanOption((o) => o.setName('actif').setDescription('Oui pour activer la simulation').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('confiance')
        .setDescription('Ajoute ou retire un membre de la liste de confiance')
        .addUserOption((o) => o.setName('membre').setDescription('Le membre').setRequired(true))
        .addBooleanOption((o) => o.setName('ajouter').setDescription('Oui pour ajouter, non pour retirer').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('garde')
        .setDescription('Garde ciblée : webhooks et modifications sensibles, liste blanche et retrait de rôles dangereux')
        .addBooleanOption((o) => o.setName('actif').setDescription('Oui pour activer la garde ciblée').setRequired(true))
        .addStringOption((o) =>
          o
            .setName('mode')
            .setDescription('Alerte seule ou mode sécurisé avec retrait des rôles dangereux')
            .addChoices({ name: 'Alerte seule', value: 'alert' }, { name: 'Sécurisé (retrait des rôles dangereux)', value: 'secure' }),
        )
        .addRoleOption((o) => o.setName('role').setDescription('Rôle dangereux à cibler (sinon détection automatique)'))
        .addBooleanOption((o) => o.setName('retirer').setDescription('Retirer ce rôle de la liste des rôles dangereux')))
    .addSubcommand((s) => s.setName('lever').setDescription('Termine le mode raid en cours')),

  async execute(interaction: import('discord.js').ChatInputCommandInteraction, ctx: ModuleContext) {
    const guild = interaction.guild;
    if (!guild || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({ content: 'Il faut la permission « Gérer le serveur ».', ephemeral: true });
      return;
    }
    const s = await ctx.getSettings<Settings>(guild.id);
    const sub = interaction.options.getSubcommand();
    const k = key(ctx, guild.id);
    let patch: Record<string, unknown> | null = null;
    let message = '';

    if (sub === 'statut') {
      const rest = Math.ceil(raids.remaining(k) / 60_000);
      const embed = new EmbedBuilder()
        .setColor(uxColor(raids.active(k) ? 'error' : s.enabled ? 'success' : 'warn'))
        .setTitle(uxTitle(raids.active(k) ? 'error' : s.enabled ? 'success' : 'warn', 'AntiRaid'))
        .addFields(
          { name: 'Détection de raid', value: s.enabled ? `activée, seuil ${s.joinsPerMinute} arrivées/min` : 'désactivée', inline: true },
          { name: 'Réaction', value: ACTION_LABELS[s.action] + (s.action === 'quarantine' ? (s.quarantineRoleId ? ` (<@&${s.quarantineRoleId}>)` : ' (rôle manquant : alerte seule)') : ''), inline: true },
          { name: 'Mode raid', value: raids.active(k) ? `en cours (${rest} min restantes)` : simulatedRaids.active(k) ? '[SIMULATION] en cours' : 'inactif', inline: true },
          { name: 'Simulation', value: s.dryRun ? 'oui (dry-run, aucune sanction réelle)' : 'non', inline: true },
          { name: 'Anti-saccage', value: s.nukeEnabled ? `activé, seuil ${s.nukeLimit}/min — salons ${s.ruleChannels ? 'oui' : 'non'}, rôles ${s.ruleRoles ? 'oui' : 'non'}, webhooks ${s.ruleWebhooks ? `oui (${s.webhookLimit}/min)` : 'non'}` : 'désactivé', inline: false },
          { name: 'Garde ciblée', value: s.guardEnabled ? 'activée — ' + (s.guardMode === 'secure' ? 'mode sécurisé (retrait des rôles dangereux)' : 'alerte seule') : 'désactivée', inline: true },
          { name: 'Rôles dangereux ciblés', value: s.guardDangerousRoleIds.length ? s.guardDangerousRoleIds.map((id) => '<@&' + id + '>').join(', ') : 'détection automatique', inline: true },
          { name: 'Membres de confiance', value: s.whitelist.length ? s.whitelist.map((id) => '<@' + id + '>').join(', ') : 'aucun' },
        );
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }
    if (sub === 'lever') {
      raids.end(k);
      simulatedRaids.end(k);
      const incidentId = activeIncidents.get(k);
      activeIncidents.delete(k);
      await resolveAntiRaidIncident(incidentId);
      message = 'Mode raid terminé.';
    } else if (sub === 'activer') {
      const actif = interaction.options.getBoolean('actif', true);
      patch = { enabled: actif };
      message = actif ? 'Détection de raid activée. Il faut aussi l’intent « Server Members » dans le portail Discord.' : 'Détection de raid désactivée.';
    } else if (sub === 'seuil') {
      const n = interaction.options.getInteger('arrivees', true);
      patch = { joinsPerMinute: n };
      message = `Seuil réglé sur ${n} arrivées par minute.`;
    } else if (sub === 'action') {
      const type = interaction.options.getString('type', true) as 'alert' | 'quarantine' | 'timeout' | 'kick';
      const role = interaction.options.getRole('role');
      if (type === 'quarantine' && !role && !s.quarantineRoleId) {
        await interaction.reply({ content: 'Choisis aussi le rôle de quarantaine (option « role »).', ephemeral: true });
        return;
      }
      patch = { action: type, ...(role ? { quarantineRoleId: role.id } : {}) };
      message = `Réaction réglée sur « ${ACTION_LABELS[type]} ».`;
    } else if (sub === 'saccage') {
      const actif = interaction.options.getBoolean('actif', true);
      const limite = interaction.options.getInteger('limite');
      const webhooks = interaction.options.getBoolean('webhooks');
      patch = { nukeEnabled: actif, ...(limite ? { nukeLimit: limite } : {}), ...(webhooks !== null ? { ruleWebhooks: webhooks } : {}) };
      message = actif ? 'Protection anti-saccage activée. Le bot a besoin de « Voir les logs du serveur » et de « Gérer les rôles ».' : 'Protection anti-saccage désactivée.';
    } else if (sub === 'simulation') {
      const actif = interaction.options.getBoolean('actif', true);
      patch = { dryRun: actif };
      message = actif ? 'Mode simulation AntiRaid activé : détections et actions journalisées sans effet Discord réel.' : 'Mode simulation AntiRaid désactivé : actions réelles rétablies.';
    } else if (sub === 'garde') {
      const actif = interaction.options.getBoolean('actif', true);
      const mode = interaction.options.getString('mode') as 'alert' | 'secure' | null;
      const role = interaction.options.getRole('role');
      const retirer = interaction.options.getBoolean('retirer') === true;
      const list = new Set(s.guardDangerousRoleIds);
      if (role && retirer) list.delete(role.id);
      else if (role) list.add(role.id);
      patch = { guardEnabled: actif, ...(mode ? { guardMode: mode } : {}), ...(role ? { guardDangerousRoleIds: [...list].slice(0, 30) } : {}) };
      message = actif
        ? 'Garde ciblée activée : création/modification de webhooks, rôles et salons sensibles surveillés.' + (mode === 'secure' || (!mode && s.guardMode === 'secure') ? ' Mode sécurisé : les rôles dangereux de l’auteur seront retirés.' : ' Mode alerte seule.')
        : 'Garde ciblée désactivée.';
      if (role) message += retirer ? ' Rôle <@&' + role.id + '> retiré de la liste des rôles dangereux.' : ' Rôle <@&' + role.id + '> ajouté à la liste des rôles dangereux.';
    } else if (sub === 'confiance') {
      const user = interaction.options.getUser('membre', true);
      const ajouter = interaction.options.getBoolean('ajouter', true);
      const list = new Set(s.whitelist);
      if (ajouter) list.add(user.id);
      else list.delete(user.id);
      patch = { whitelist: [...list] };
      message = ajouter ? `<${user.id}> est maintenant de confiance.` : `<${user.id}> n’est plus de confiance.`;
    }

    if (patch) {
      await ctx.setSettings(guild.id, patch);
      await prisma.auditLog
        .create({ data: { actorId: interaction.user.id, action: `antiraid.${sub}`, target: guild.id, details: patch as never } })
        .catch(() => {});
    }
    await interaction.reply({ content: message, ephemeral: true });
  },
};

export default defineModule({
  id: 'antiraid',
  name: 'Antiraid',
  version: '1.3.0',
  settingsSchema,
  permissions: ['antiraid.manage'],
  commands: [command],
  events: [onJoin as EventDefinition, onChannelDelete as EventDefinition, onRoleDelete as EventDefinition],
  setup(ctx) {
    const id = ctx.botId;
    if (pollers.has(id)) return;
    const timer = setInterval(() => {
      void pollWebhookAudit(ctx).catch((err) => ctx.logger.warn('Audit webhooks impossible', { error: String(err) }));
      void pollSensitiveAudit(ctx).catch((err) => ctx.logger.warn('Audit sensible impossible', { error: String(err) }));
    }, 30_000);
    timer.unref?.();
    pollers.set(id, timer);
    void reloadAntiRaidLedger(id)
      .then((r) => ctx.logger.info('AntiRaid : registre rechargé', { bot: id, incidents: r.incidents.length, appliedSkipped: r.appliedSkipped, recoveredPending: r.recoveredPending }))
      .catch((err) => ctx.logger.warn('AntiRaid : rechargement du registre impossible', { error: String(err) }));
  },
});
