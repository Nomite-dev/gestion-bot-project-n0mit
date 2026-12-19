import { defineModule, type EventDefinition, type ModuleContext } from '@nomite/core';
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
import { RaidState, SlidingCounter } from './detector';

/**
 * Réglages. Les clés `enabled` et `joinsPerMinute` sont celles que le panneau
 * `!config` écrivait déjà : les serveurs existants gardent leur configuration.
 */
const settingsSchema = z.object({
  enabled: z.boolean().default(false),
  joinsPerMinute: z.number().min(3).max(50).default(8),
  action: z.enum(['alert', 'quarantine', 'timeout', 'kick']).default('alert'),
  quarantineRoleId: z.string().optional(),
  raidMinutes: z.number().min(1).max(120).default(10),
  nukeEnabled: z.boolean().default(false),
  nukeLimit: z.number().min(2).max(20).default(3),
  whitelist: z.array(z.string()).default([]),
});
type Settings = z.infer<typeof settingsSchema>;

const joins = new SlidingCounter(60_000);
const nukes = new SlidingCounter(60_000);
const raids = new RaidState();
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

const key = (ctx: ModuleContext, guildId: string) => `${ctx.botId}:${guildId}`;

async function alert(ctx: ModuleContext, guild: Guild, title: string, description: string) {
  const cfg = await prisma.guildConfig
    .findUnique({ where: { botId_guildId: { botId: ctx.botId, guildId: guild.id } } })
    .catch(() => null);
  const ch = cfg?.logChannelId ? guild.channels.cache.get(cfg.logChannelId) : null;
  if (ch && ch.isTextBased() && 'send' in ch) {
    const embed = new EmbedBuilder().setColor(0xd93f3f).setTitle(title).setDescription(description).setFooter({ text: 'Antiraid' });
    await ch.send({ embeds: [embed] }).catch(() => {});
  }
  await prisma.botEvent
    .create({ data: { botId: ctx.botId, kind: 'antiraid', message: `${title} (${guild.name})` } })
    .catch(() => {});
}

async function applyAction(ctx: ModuleContext, member: GuildMember, s: Settings) {
  try {
    if (s.whitelist.includes(member.id)) return;
    if (s.action === 'quarantine' && s.quarantineRoleId) {
      await member.roles.add(s.quarantineRoleId, 'Antiraid : quarantaine');
    } else if (s.action === 'timeout') {
      await member.timeout(s.raidMinutes * 60_000, 'Antiraid : exclusion temporaire');
    } else if (s.action === 'kick') {
      await member.kick('Antiraid : expulsion pendant un raid');
    }
  } catch (err) {
    ctx.logger.warn('Action antiraid impossible (permissions ou hiérarchie)', { member: member.id, error: String(err) });
  }
}

const onJoin: EventDefinition<'guildMemberAdd'> = {
  event: 'guildMemberAdd',
  async execute(ctx, member) {
    const s = await ctx.getSettings<Settings>(member.guild.id);
    if (!s.enabled || member.user.bot) return;

    const k = key(ctx, member.guild.id);
    const list = recent.get(k) ?? [];
    list.push({ member, at: Date.now() });
    recent.set(k, list.slice(-50));

    const count = joins.hit(k);
    if (!raids.active(k) && count >= s.joinsPerMinute) {
      raids.start(k, s.raidMinutes * 60_000);
      joins.reset(k);
      const actionLabel = { alert: 'alerte seule', quarantine: 'quarantaine', timeout: 'exclusion temporaire', kick: 'expulsion' }[s.action];
      await alert(
        ctx,
        member.guild,
        'Raid détecté',
        `${count} arrivées en moins d'une minute. Mode raid actif ${s.raidMinutes} min, réaction : ${actionLabel}.\n` +
          'Utilise `/antiraid lever` pour le terminer, et pense à monter le niveau de vérification du serveur.',
      );
      for (const x of recent.get(k) ?? []) await applyAction(ctx, x.member, s);
      return;
    }
    if (raids.active(k)) await applyAction(ctx, member, s);
  },
};

/** Anti-saccage : trop de salons ou de rôles supprimés par la même personne en une minute. */
async function onDestruction(ctx: ModuleContext, guild: Guild, type: AuditLogEvent, what: string) {
  const s = await ctx.getSettings<Settings>(guild.id);
  if (!s.nukeEnabled) return;

  const logs = await guild.fetchAuditLogs({ type, limit: 1 }).catch(() => null);
  const entry = logs?.entries.first();
  if (!entry?.executorId || Date.now() - entry.createdTimestamp > 5_000) return;

  const who = entry.executorId;
  if (who === ctx.client.user?.id || who === guild.ownerId || s.whitelist.includes(who)) return;

  const k = `${key(ctx, guild.id)}:${who}`;
  const count = nukes.hit(k);
  if (count < s.nukeLimit) return;
  nukes.reset(k);

  let result = 'impossible de le sanctionner (introuvable ou hiérarchie)';
  const member = await guild.members.fetch(who).catch(() => null);
  if (member?.manageable) {
    result = await member.roles
      .set([], 'Antisaccage : suppressions en série')
      .then(() => 'tous ses rôles ont été retirés')
      .catch(() => result);
  }
  await alert(ctx, guild, 'Saccage détecté', `<@${who}> a supprimé ${count} ${what} en moins d'une minute : ${result}.`);
}

const onChannelDelete: EventDefinition<'channelDelete'> = {
  event: 'channelDelete',
  async execute(ctx, channel) {
    if ('guild' in channel) await onDestruction(ctx, channel.guild, AuditLogEvent.ChannelDelete, 'salons');
  },
};

const onRoleDelete: EventDefinition<'roleDelete'> = {
  event: 'roleDelete',
  async execute(ctx, role) {
    await onDestruction(ctx, role.guild, AuditLogEvent.RoleDelete, 'rôles');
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
        .addIntegerOption((o) => o.setName('limite').setDescription('Suppressions par minute avant sanction (2 à 20)').setMinValue(2).setMaxValue(20)),
    )
    .addSubcommand((s) =>
      s
        .setName('confiance')
        .setDescription('Ajoute ou retire un membre de la liste de confiance')
        .addUserOption((o) => o.setName('membre').setDescription('Le membre').setRequired(true))
        .addBooleanOption((o) => o.setName('ajouter').setDescription('Oui pour ajouter, non pour retirer').setRequired(true)),
    )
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
      const embed = new EmbedBuilder()
        .setColor(0x2f62f0)
        .setTitle('Antiraid')
        .addFields(
          { name: 'Détection de raid', value: s.enabled ? `activée, seuil ${s.joinsPerMinute} arrivées/min` : 'désactivée', inline: true },
          { name: 'Réaction', value: s.action + (s.action === 'quarantine' ? (s.quarantineRoleId ? ` (<@&${s.quarantineRoleId}>)` : ' (rôle manquant !)') : ''), inline: true },
          { name: 'Mode raid', value: raids.active(k) ? 'en cours' : 'inactif', inline: true },
          { name: 'Anti-saccage', value: s.nukeEnabled ? `activé, limite ${s.nukeLimit}/min` : 'désactivé', inline: true },
          { name: 'Membres de confiance', value: s.whitelist.length ? s.whitelist.map((id) => `<@${id}>`).join(', ') : 'aucun' },
        );
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }
    if (sub === 'lever') {
      raids.end(k);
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
      const type = interaction.options.getString('type', true);
      const role = interaction.options.getRole('role');
      if (type === 'quarantine' && !role && !s.quarantineRoleId) {
        await interaction.reply({ content: 'Choisis aussi le rôle de quarantaine (option « role »).', ephemeral: true });
        return;
      }
      patch = { action: type, ...(role ? { quarantineRoleId: role.id } : {}) };
      message = `Réaction réglée sur « ${type} ».`;
    } else if (sub === 'saccage') {
      const actif = interaction.options.getBoolean('actif', true);
      const limite = interaction.options.getInteger('limite');
      patch = { nukeEnabled: actif, ...(limite ? { nukeLimit: limite } : {}) };
      message = actif ? 'Protection anti-saccage activée. Le bot a besoin de « Voir les logs du serveur » et de « Gérer les rôles ».' : 'Protection anti-saccage désactivée.';
    } else if (sub === 'confiance') {
      const user = interaction.options.getUser('membre', true);
      const ajouter = interaction.options.getBoolean('ajouter', true);
      const list = new Set(s.whitelist);
      if (ajouter) list.add(user.id);
      else list.delete(user.id);
      patch = { whitelist: [...list] };
      message = ajouter ? `<@${user.id}> est maintenant de confiance.` : `<@${user.id}> n’est plus de confiance.`;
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
  version: '1.0.0',
  settingsSchema,
  permissions: ['antiraid.manage'],
  commands: [command],
  events: [onJoin as EventDefinition, onChannelDelete as EventDefinition, onRoleDelete as EventDefinition],
});
