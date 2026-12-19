import { defineModule, type EventDefinition, type ModuleContext } from '@nomite/core';
import { prisma } from '@nomite/database';
import {
  AuditLogEvent,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Guild,
} from 'discord.js';
import { z } from 'zod';
import { change, clip, diffSets, isEmptyDiff, voiceMove } from './diff';

/**
 * Complète le journal intégré au bot (messages, arrivées/départs, création et suppression
 * de salons et de rôles) avec ce qui manquait : changements de rôles et de pseudo, exclusions,
 * bannissements, suppressions en masse, modifications de salons et de rôles, activité vocale.
 *
 * Il respecte les réglages existants : le salon de journal du serveur, le module « journal »
 * et les quatre interrupteurs (messages, membres, salons, modération) du panneau.
 */
const settingsSchema = z.object({
  voice: z.boolean().default(true),
  ignoredChannels: z.array(z.string()).default([]),
});
type Settings = z.infer<typeof settingsSchema>;
type Kind = 'messages' | 'members' | 'salons' | 'moderation';

interface Gate {
  on: boolean;
  flags: Record<Kind, boolean>;
  logChannelId: string | null;
  at: number;
}
const gates = new Map<string, Gate>();
const GATE_TTL_MS = 60_000;

async function gate(ctx: ModuleContext, guildId: string): Promise<Gate> {
  const key = `${ctx.botId}:${guildId}`;
  const hit = gates.get(key);
  if (hit && Date.now() - hit.at < GATE_TTL_MS) return hit;

  const id = (suffix: string) => ({ guildId_moduleId: { guildId, moduleId: `${ctx.botId}:${suffix}` } });
  const [moduleRow, flagsRow, cfg] = await Promise.all([
    prisma.moduleSettings.findUnique({ where: id('journal') }).catch(() => null),
    prisma.moduleSettings.findUnique({ where: id('journalfl') }).catch(() => null),
    prisma.guildConfig.findUnique({ where: { botId_guildId: { botId: ctx.botId, guildId } } }).catch(() => null),
  ]);
  const raw = (flagsRow?.settings ?? {}) as Record<string, unknown>;
  const g: Gate = {
    on: moduleRow ? moduleRow.enabled : true,
    flags: {
      messages: raw.messages !== false,
      members: raw.members !== false,
      salons: raw.salons !== false,
      moderation: raw.moderation !== false,
    },
    logChannelId: cfg?.logChannelId ?? null,
    at: Date.now(),
  };
  gates.set(key, g);
  return g;
}

setInterval(() => {
  const now = Date.now();
  for (const [k, g] of gates) if (now - g.at > GATE_TTL_MS * 5) gates.delete(k);
}, 300_000).unref();

/** Envoie un embed dans le salon de journal si la catégorie est active. */
async function log(ctx: ModuleContext, guild: Guild, kind: Kind, embed: EmbedBuilder) {
  const g = await gate(ctx, guild.id);
  if (!g.on || !g.flags[kind] || !g.logChannelId) return;
  const ch = guild.channels.cache.get(g.logChannelId);
  if (ch && ch.isTextBased() && 'send' in ch) await ch.send({ embeds: [embed.setFooter({ text: 'Journal' }).setTimestamp()] }).catch(() => {});
}

const box = (title: string, description: string, color = 0x2f62f0) =>
  new EmbedBuilder().setColor(color).setTitle(title).setDescription(description);

/** Qui a fait l'action, d'après le journal d'audit (nécessite « Voir les logs du serveur »). */
async function executorOf(guild: Guild, type: AuditLogEvent, targetId: string) {
  const logs = await guild.fetchAuditLogs({ type, limit: 5 }).catch(() => null);
  const entry = logs?.entries.find((e) => e.targetId === targetId && Date.now() - e.createdTimestamp < 10_000);
  return entry ? { id: entry.executorId, reason: entry.reason } : null;
}

const prop = (obj: unknown, key: string): unknown => (obj as Record<string, unknown>)[key];

/* ---------------------------------------------------------------- événements */

const onMemberUpdate: EventDefinition<'guildMemberUpdate'> = {
  event: 'guildMemberUpdate',
  async execute(ctx, before, after) {
    if (before.partial || after.user.bot) return;
    const lines: string[] = [];

    const roles = diffSets(before.roles.cache.keys(), after.roles.cache.keys());
    if (roles.added.length) lines.push('Rôles ajoutés : ' + roles.added.map((r) => `<@&${r}>`).join(', '));
    if (roles.removed.length) lines.push('Rôles retirés : ' + roles.removed.map((r) => `<@&${r}>`).join(', '));
    if (before.nickname !== after.nickname) lines.push('Pseudo : ' + change(before.nickname, after.nickname));

    const t0 = before.communicationDisabledUntilTimestamp;
    const t1 = after.communicationDisabledUntilTimestamp;
    const now = Date.now();
    if ((t1 ?? 0) > now && (t0 ?? 0) <= now) lines.push(`Exclu temporairement jusqu'au <t:${Math.floor((t1 as number) / 1000)}:f>`);
    else if ((t0 ?? 0) > now && (t1 ?? 0) <= now) lines.push('Exclusion temporaire levée');

    if (!lines.length) return;
    await log(ctx, after.guild, 'members', box('Membre modifié', `<@${after.id}> (${after.user.username})\n` + lines.join('\n')));
  },
};

const onBanAdd: EventDefinition<'guildBanAdd'> = {
  event: 'guildBanAdd',
  async execute(ctx, ban) {
    const who = await executorOf(ban.guild, AuditLogEvent.MemberBanAdd, ban.user.id);
    if (who?.id === ctx.client.user?.id) return; // le bot journalise déjà ses propres sanctions
    const by = who?.id ? `\nPar : <@${who.id}>` : '';
    await log(ctx, ban.guild, 'moderation', box('Bannissement', `${ban.user.username} (<@${ban.user.id}>)${by}\nRaison : ${clip(who?.reason ?? ban.reason, 200)}`, 0xd93f3f));
  },
};

const onBanRemove: EventDefinition<'guildBanRemove'> = {
  event: 'guildBanRemove',
  async execute(ctx, ban) {
    const who = await executorOf(ban.guild, AuditLogEvent.MemberBanRemove, ban.user.id);
    if (who?.id === ctx.client.user?.id) return;
    const by = who?.id ? `\nPar : <@${who.id}>` : '';
    await log(ctx, ban.guild, 'moderation', box('Débannissement', `${ban.user.username} (<@${ban.user.id}>)${by}`, 0x2e9e5b));
  },
};

const onBulkDelete: EventDefinition<'messageDeleteBulk'> = {
  event: 'messageDeleteBulk',
  async execute(ctx, messages, channel) {
    const s = await ctx.getSettings<Settings>(channel.guild.id);
    if (s.ignoredChannels.includes(channel.id)) return;
    await log(ctx, channel.guild, 'messages', box('Suppression en masse', `${messages.size} messages supprimés dans <#${channel.id}>.`, 0xe0a800));
  },
};

const onChannelUpdate: EventDefinition<'channelUpdate'> = {
  event: 'channelUpdate',
  async execute(ctx, before, after) {
    if (!('guild' in after)) return;
    const lines: string[] = [];
    if (prop(before, 'name') !== after.name) lines.push('Nom : ' + change(prop(before, 'name'), after.name));
    if (prop(before, 'topic') !== prop(after, 'topic')) lines.push('Sujet : ' + change(clip(prop(before, 'topic') as string, 80), clip(prop(after, 'topic') as string, 80)));
    if (prop(before, 'parentId') !== prop(after, 'parentId')) lines.push('Catégorie : ' + change(prop(before, 'parentId') ? `<#${prop(before, 'parentId')}>` : null, prop(after, 'parentId') ? `<#${prop(after, 'parentId')}>` : null));
    if (prop(before, 'nsfw') !== prop(after, 'nsfw')) lines.push('Salon sensible : ' + change(prop(before, 'nsfw'), prop(after, 'nsfw')));
    if (!lines.length) return;
    await log(ctx, after.guild, 'salons', box('Salon modifié', `<#${after.id}>\n` + lines.join('\n')));
  },
};

const onRoleUpdate: EventDefinition<'roleUpdate'> = {
  event: 'roleUpdate',
  async execute(ctx, before, after) {
    const lines: string[] = [];
    if (before.name !== after.name) lines.push('Nom : ' + change(before.name, after.name));
    if (before.hexColor !== after.hexColor) lines.push('Couleur : ' + change(before.hexColor, after.hexColor));
    const perms = diffSets(before.permissions.toArray(), after.permissions.toArray());
    if (!isEmptyDiff(perms)) {
      if (perms.added.length) lines.push('Permissions ajoutées : ' + perms.added.join(', '));
      if (perms.removed.length) lines.push('Permissions retirées : ' + perms.removed.join(', '));
    }
    if (!lines.length) return;
    await log(ctx, after.guild, 'salons', box('Rôle modifié', `<@&${after.id}>\n` + lines.join('\n')));
  },
};

const onVoice: EventDefinition<'voiceStateUpdate'> = {
  event: 'voiceStateUpdate',
  async execute(ctx, before, after) {
    const member = after.member ?? before.member;
    if (!member || member.user.bot) return;
    const move = voiceMove(before.channelId, after.channelId);
    if (!move) return;

    const s = await ctx.getSettings<Settings>(after.guild.id);
    if (!s.voice) return;
    const watched = [before.channelId, after.channelId].filter((c): c is string => Boolean(c));
    if (watched.some((c) => s.ignoredChannels.includes(c))) return;

    const text =
      move.kind === 'join' ? `<@${member.id}> a rejoint <#${move.to}>`
      : move.kind === 'leave' ? `<@${member.id}> a quitté <#${move.from}>`
      : `<@${member.id}> est passé de <#${move.from}> à <#${move.to}>`;
    await log(ctx, after.guild, 'members', box('Vocal', text, 0x7a8aa0));
  },
};

/* ------------------------------------------------------------------ commande */

const command = {
  data: new SlashCommandBuilder()
    .setName('logs')
    .setDescription('Journal avancé : activité vocale, rôles, bannissements, salons')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((s) => s.setName('statut').setDescription('Affiche ce qui est journalisé'))
    .addSubcommand((s) =>
      s
        .setName('vocal')
        .setDescription("Active ou désactive le journal de l'activité vocale")
        .addBooleanOption((o) => o.setName('actif').setDescription('Oui pour activer').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('ignorer')
        .setDescription('Ne plus journaliser un salon (vocal et suppressions en masse)')
        .addChannelOption((o) => o.setName('salon').setDescription('Le salon').setRequired(true))
        .addBooleanOption((o) => o.setName('ignorer').setDescription('Oui pour ignorer, non pour reprendre').setRequired(true)),
    ),

  async execute(interaction: ChatInputCommandInteraction, ctx: ModuleContext) {
    const guild = interaction.guild;
    if (!guild || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({ content: 'Il faut la permission « Gérer le serveur ».', ephemeral: true });
      return;
    }
    const s = await ctx.getSettings<Settings>(guild.id);
    const sub = interaction.options.getSubcommand();

    if (sub === 'statut') {
      const g = await gate(ctx, guild.id);
      const yn = (v: boolean) => (v ? 'oui' : 'non');
      const embed = new EmbedBuilder()
        .setColor(0x2f62f0)
        .setTitle('Journal avancé')
        .addFields(
          { name: 'Salon de journal', value: g.logChannelId ? `<#${g.logChannelId}>` : '**non défini** (réglé dans /config)', inline: true },
          { name: 'Journal actif', value: yn(g.on), inline: true },
          { name: 'Membres (rôles, pseudo, exclusions, vocal)', value: yn(g.flags.members), inline: true },
          { name: 'Modération (bans)', value: yn(g.flags.moderation), inline: true },
          { name: 'Salons et rôles', value: yn(g.flags.salons), inline: true },
          { name: 'Messages (suppressions en masse)', value: yn(g.flags.messages), inline: true },
          { name: 'Vocal', value: yn(s.voice), inline: true },
          { name: 'Salons ignorés', value: s.ignoredChannels.length ? s.ignoredChannels.map((c) => `<#${c}>`).join(', ') : 'aucun' },
        );
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    let patch: Record<string, unknown>;
    let message: string;
    if (sub === 'vocal') {
      const actif = interaction.options.getBoolean('actif', true);
      patch = { voice: actif };
      message = actif ? 'Journal vocal activé.' : 'Journal vocal désactivé.';
    } else {
      const channel = interaction.options.getChannel('salon', true);
      const ignorer = interaction.options.getBoolean('ignorer', true);
      const list = new Set(s.ignoredChannels);
      if (ignorer) list.add(channel.id);
      else list.delete(channel.id);
      patch = { ignoredChannels: [...list] };
      message = ignorer ? `<#${channel.id}> n’est plus journalisé.` : `<#${channel.id}> est de nouveau journalisé.`;
    }

    await ctx.setSettings(guild.id, patch);
    await prisma.auditLog
      .create({ data: { actorId: interaction.user.id, action: `logs.${sub}`, target: guild.id, details: patch as never } })
      .catch(() => {});
    await interaction.reply({ content: message, ephemeral: true });
  },
};

export default defineModule({
  id: 'logs',
  name: 'Journal avancé',
  version: '1.0.0',
  settingsSchema,
  permissions: ['logs.manage'],
  commands: [command],
  events: [
    onMemberUpdate as EventDefinition,
    onBanAdd as EventDefinition,
    onBanRemove as EventDefinition,
    onBulkDelete as EventDefinition,
    onChannelUpdate as EventDefinition,
    onRoleUpdate as EventDefinition,
    onVoice as EventDefinition,
  ],
});
