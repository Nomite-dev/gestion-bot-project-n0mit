import { defineModule, type EventDefinition, type ModuleContext } from '@nomite/core';
import { allLogChannels, LOG_ROUTE_CATEGORIES, normalizeLocale, normalizeLogRoutes, translate, uxColor, uxTitle, type LogRouteCategory, type UxTone } from '@nomite/core';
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
import { change, clip, diffFields, diffSets, isEmptyDiff, voiceMove } from './diff';
import { decideLog, pickAuditEntry, timeoutChange } from './policy';
import { diagnoseLogs } from './health';
import { LogLoopGuard } from './guard';
import { clampLogRetentionDays, LOG_PURGE_INTERVAL_MS, purgeOldLogMessages, type PurgeLogChannelLike } from './retention';
import type { LogGate, LogKind } from './types';

/**
 * Complète le journal intégré au bot (messages, arrivées/départs, création et suppression
 * de salons et de rôles) avec ce qui manquait : changements de rôles et de pseudo, exclusions,
 * bannissements, suppressions en masse, modifications de salons et de rôles, activité vocale.
 *
 * Il respecte les réglages existants : le salon de journal du serveur, le module « journal »
 * et les quatre interrupteurs (messages, membres, salons, modération) du panneau.
 */
const channelRoutesSchema = z.object({
  moderation: z.string().nullable().optional(),
  messages: z.string().nullable().optional(),
  members: z.string().nullable().optional(),
  vocal: z.string().nullable().optional(),
}).default({});
const settingsSchema = z.object({
  voice: z.boolean().default(true),
  ignoredChannels: z.array(z.string()).default([]),
  channels: channelRoutesSchema,
  retentionDays: z.number().int().min(7).max(365).default(90),
});
type Settings = z.infer<typeof settingsSchema>;

interface Gate extends LogGate {
  at: number;
  locale: 'fr' | 'en';
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));
const gates = new Map<string, Gate>();
const loopGuard = new LogLoopGuard();
const retentionTimers = new Map<string, ReturnType<typeof setInterval>>();
const GATE_TTL_MS = 60_000;

type Read<T> = { ok: true; value: T } | { ok: false; error: unknown };
async function read<T>(promise: Promise<T>): Promise<Read<T>> {
  try {
    return { ok: true, value: await promise };
  } catch (error) {
    return { ok: false, error };
  }
}

function settingsUnavailable(ctx: ModuleContext, guildId: string, error: unknown): null {
  ctx.logger.warn('Journal : réglages indisponibles, événement ignoré', { guildId, error: errorText(error) });
  return null;
}

async function gate(ctx: ModuleContext, guildId: string): Promise<Gate | null> {
  const key = `${ctx.botId}:${guildId}`;
  const hit = gates.get(key);
  if (hit && Date.now() - hit.at < GATE_TTL_MS) return hit;

  const id = (suffix: string) => ({ guildId_moduleId: { guildId, moduleId: `${ctx.botId}:${suffix}` } });
  const [moduleRes, flagsRes, cfgRes, logsRes] = await Promise.all([
    read(prisma.moduleSettings.findUnique({ where: id('journal') })),
    read(prisma.moduleSettings.findUnique({ where: id('journalfl') })),
    read(prisma.guildConfig.findUnique({ where: { botId_guildId: { botId: ctx.botId, guildId } } })),
    read(prisma.moduleSettings.findUnique({ where: id('logs') })),
  ]);
  if (!moduleRes.ok) return settingsUnavailable(ctx, guildId, moduleRes.error);
  if (!flagsRes.ok) return settingsUnavailable(ctx, guildId, flagsRes.error);
  if (!cfgRes.ok) return settingsUnavailable(ctx, guildId, cfgRes.error);
  if (!logsRes.ok) return settingsUnavailable(ctx, guildId, logsRes.error);

  const raw = (flagsRes.value?.settings ?? {}) as Record<string, unknown>;
  const rawLogs = (logsRes.value?.settings ?? {}) as Record<string, unknown>;
  const g: Gate = {
    on: moduleRes.value ? moduleRes.value.enabled : true,
    flags: {
      messages: raw.messages !== false,
      members: raw.members !== false,
      salons: raw.salons !== false,
      moderation: raw.moderation !== false,
    },
    logChannelId: cfgRes.value?.logChannelId ?? null,
    channels: normalizeLogRoutes(rawLogs.channels),
    locale: normalizeLocale(cfgRes.value?.locale),
    at: Date.now(),
  };
  gates.set(key, g);
  return g;
}

setInterval(() => {
  const now = Date.now();
  for (const [k, g] of gates) if (now - g.at > GATE_TTL_MS * 5) gates.delete(k);
}, 300_000).unref();

type ChannelAccess = { found: boolean; text: boolean; missing: string[] };

/** Vérifie sur Discord que le salon existe, accepte les messages et que le bot a les permissions utiles. */
async function channelAccess(guild: Guild, id: string): Promise<ChannelAccess> {
  let channel = guild.channels.cache.get(id) ?? null;
  if (!channel) channel = await guild.channels.fetch(id).catch(() => null);
  if (!channel) return { found: false, text: false, missing: [] };
  if (!channel.isTextBased() || !('send' in channel)) return { found: true, text: false, missing: [] };
  const missing: string[] = [];
  const me = guild.members.me;
  const permissionsFor = (channel as unknown as { permissionsFor?: (member: unknown) => { has(flag: bigint): boolean } | null }).permissionsFor;
  const permissions = me && permissionsFor ? permissionsFor.call(channel, me) : null;
  if (permissions) {
    const needed: Array<[bigint, string]> = [
      [PermissionFlagsBits.ViewChannel, 'Voir le salon'],
      [PermissionFlagsBits.SendMessages, 'Envoyer des messages'],
      [PermissionFlagsBits.EmbedLinks, 'Intégrer des liens'],
    ];
    for (const [flag, label] of needed) if (!permissions.has(flag)) missing.push(label);
  }
  return { found: true, text: true, missing };
}

type Filter = { channels?: readonly (string | null | undefined)[]; ignoredChannels?: readonly string[]; category?: LogRouteCategory };
type SendResult = 'sent' | 'skipped' | 'failed';

/** Envoie un embed dans le salon de journal si la décision de filtrage l'autorise. */
async function log(
  ctx: ModuleContext,
  guild: Guild,
  kind: LogKind,
  embed: EmbedBuilder,
  filter: Filter = {},
): Promise<SendResult> {
  const g = await gate(ctx, guild.id);
  if (!g) return 'skipped';
  const decision = decideLog(g, kind, filter);
  if (!decision.log) {
    ctx.logger.debug('Journal : envoi ignoré', { guildId: guild.id, kind, reason: decision.reason });
    return 'skipped';
  }

  let channel = guild.channels.cache.get(decision.channelId) ?? null;
  if (!channel) channel = await guild.channels.fetch(decision.channelId).catch(() => null);
  if (!channel || !channel.isTextBased() || !('send' in channel)) {
    ctx.logger.warn('Journal : salon introuvable ou non textuel', {
      guildId: guild.id,
      channelId: decision.channelId,
      kind,
    });
    return 'failed';
  }

  try {
    const sent = await channel.send({ embeds: [embed.setFooter({ text: translate(g.locale, 'logs.footer') }).setTimestamp()] });
    if (sent && typeof sent === 'object' && 'id' in sent) loopGuard.record(guild.id, String((sent as { id: string }).id), decision.channelId);
    return 'sent';
  } catch (err) {
    ctx.logger.error('Journal : échec de l’envoi du message', {
      guildId: guild.id,
      channelId: decision.channelId,
      kind,
      error: errorText(err),
    });
    return 'failed';
  }
}

async function settingsOf(ctx: ModuleContext, guildId: string): Promise<Settings | null> {
  try {
    return await ctx.getSettings<Settings>(guildId);
  } catch (err) {
    ctx.logger.error('Journal : lecture des réglages impossible', { guildId, error: errorText(err) });
    return null;
  }
}

/** Purge bornée des salons de journal d'un bot, au plus 100 suppressions par salon et par passage. */
async function runLogRetention(ctx: ModuleContext): Promise<void> {
  for (const guild of ctx.client.guilds.cache.values()) {
    const [cfg, row] = await Promise.all([
      prisma.guildConfig.findUnique({ where: { botId_guildId: { botId: ctx.botId, guildId: guild.id } } }).catch(() => null),
      prisma.moduleSettings.findUnique({ where: { guildId_moduleId: { guildId: guild.id, moduleId: ctx.botId + ':logs' } } }).catch(() => null),
    ]);
    const rawSettings = (row?.settings ?? {}) as Record<string, unknown>;
    const routes = normalizeLogRoutes(Object.prototype.hasOwnProperty.call(rawSettings, 'channels') ? rawSettings.channels : {});
    const ids = allLogChannels({ routes, legacyChannelId: cfg?.logChannelId ?? null });
    for (const id of ids) {
      const channel = guild.channels.cache.get(id) as unknown as (PurgeLogChannelLike & { isTextBased?: () => boolean }) | undefined;
      const textBased = channel && typeof channel.isTextBased === 'function' ? channel.isTextBased() : true;
      if (!channel || !textBased || !channel.messages) continue;
      try {
        const result = await purgeOldLogMessages({ channel, channelId: id, retentionDays: rawSettings.retentionDays ?? 90 });
        if (result.deleted || result.failed) ctx.logger.info('Journal : purge de rétention', { guildId: guild.id, ...result });
      } catch (err) {
        ctx.logger.warn('Journal : purge de rétention impossible', { guildId: guild.id, channelId: id, error: errorText(err) });
      }
    }
  }
}

const box = (title: string, description: string, color = 0x2f62f0) =>
  new EmbedBuilder().setColor(color).setTitle(title).setDescription(description);

/** Qui a fait l'action, d'après le journal d'audit (nécessite « Voir les logs du serveur »). */
async function executorOf(ctx: ModuleContext, guild: Guild, type: AuditLogEvent, targetId: string) {
  const logs = await guild.fetchAuditLogs({ type, limit: 5 }).catch((err) => {
    ctx.logger.warn('Journal : journal d’audit inaccessible', { guildId: guild.id, type, error: errorText(err) });
    return null;
  });
  const entry = logs ? pickAuditEntry([...logs.entries.values()], targetId) : null;
  return entry ? { id: entry.executorId as string, reason: entry.reason ?? null } : null;
}

const prop = (obj: unknown, key: string): unknown => (obj as Record<string, unknown>)[key];

/* ---------------------------------------------------------------- événements */

const onMemberUpdate: EventDefinition<'guildMemberUpdate'> = {
  event: 'guildMemberUpdate',
  async execute(ctx, before, after) {
    if (before.partial || after.user.bot) return;
    const locale = (await gate(ctx, after.guild.id))?.locale ?? 'fr';
    const lines: string[] = [];

    const roles = diffSets(before.roles.cache.keys(), after.roles.cache.keys());
    if (roles.added.length) lines.push(translate(locale, 'logs.member.roles_added') + ' ' + roles.added.map((r) => `<@&${r}>`).join(', '));
    if (roles.removed.length) lines.push(translate(locale, 'logs.member.roles_removed') + ' ' + roles.removed.map((r) => `<@&${r}>`).join(', '));
    if (before.nickname !== after.nickname) lines.push(translate(locale, 'logs.member.nickname') + ' ' + change(before.nickname, after.nickname));

    const timeout = timeoutChange(
      before.communicationDisabledUntilTimestamp,
      after.communicationDisabledUntilTimestamp,
    );
    if (timeout) lines.push(timeout);

    if (!lines.length) return;
    await log(ctx, after.guild, 'members', box(translate(locale, 'logs.member.updated'), `<@${after.id}> (${after.user.username})\n` + lines.join('\n')));
  },
};

const onBanAdd: EventDefinition<'guildBanAdd'> = {
  event: 'guildBanAdd',
  async execute(ctx, ban) {
    const who = await executorOf(ctx, ban.guild, AuditLogEvent.MemberBanAdd, ban.user.id);
    if (who?.id === ctx.client.user?.id) return; // le bot journalise déjà ses propres sanctions
    const locale = (await gate(ctx, ban.guild.id))?.locale ?? 'fr';
    const by = who?.id ? '\n' + translate(locale, 'logs.ban.by') + ' <@' + who.id + '>' : '';
    const reason = translate(locale, 'logs.ban.reason') + ' ' + clip(who?.reason ?? ban.reason, 200);
    await log(ctx, ban.guild, 'moderation', box(translate(locale, 'logs.ban.added'), `${ban.user.username} (<@${ban.user.id}>)${by}\n${reason}`, 0xd93f3f));
  },
};

const onBanRemove: EventDefinition<'guildBanRemove'> = {
  event: 'guildBanRemove',
  async execute(ctx, ban) {
    const who = await executorOf(ctx, ban.guild, AuditLogEvent.MemberBanRemove, ban.user.id);
    if (who?.id === ctx.client.user?.id) return;
    const locale = (await gate(ctx, ban.guild.id))?.locale ?? 'fr';
    const by = who?.id ? '\n' + translate(locale, 'logs.ban.by') + ' <@' + who.id + '>' : '';
    await log(ctx, ban.guild, 'moderation', box(translate(locale, 'logs.ban.removed'), `${ban.user.username} (<@${ban.user.id}>)${by}`, 0x2e9e5b));
  },
};

const onBulkDelete: EventDefinition<'messageDeleteBulk'> = {
  event: 'messageDeleteBulk',
  async execute(ctx, messages, channel) {
    const s = await settingsOf(ctx, channel.guild.id);
    if (!s) return;
    const keys = [...messages.keys()];
    if (keys.length && keys.every((id) => loopGuard.isJournalMessage(channel.guild.id, id))) return;
    const locale = (await gate(ctx, channel.guild.id))?.locale ?? 'fr';
    await log(ctx, channel.guild, 'messages', box(translate(locale, 'logs.bulk_deleted'), translate(locale, 'logs.bulk_deleted_desc', { count: messages.size, channel: '<#' + channel.id + '>' }), 0xe0a800), {
      channels: [channel.id],
      ignoredChannels: s.ignoredChannels,
    });
  },
};

const onChannelUpdate: EventDefinition<'channelUpdate'> = {
  event: 'channelUpdate',
  async execute(ctx, before, after) {
    if (!('guild' in after)) return;
    const parent = (value: unknown) => (value ? `<#${value}>` : null);
    const topic = (value: unknown) => {
      const text = clip(typeof value === 'string' ? value : null, 80);
      return text === '(vide)' ? null : text;
    };
    const lines = diffFields([
      { label: 'Nom', before: prop(before, 'name'), after: after.name },
      {
        label: 'Sujet',
        before: topic(prop(before, 'topic')),
        after: topic(prop(after, 'topic')),
      },
      {
        label: 'Catégorie',
        before: parent(prop(before, 'parentId')),
        after: parent(prop(after, 'parentId')),
      },
      { label: 'Salon sensible', before: prop(before, 'nsfw'), after: prop(after, 'nsfw') },
    ]);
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

    const s = await settingsOf(ctx, after.guild.id);
    if (!s || !s.voice) return;
    const watched = [before.channelId, after.channelId].filter((c): c is string => Boolean(c));

    const text =
      move.kind === 'join' ? `<@${member.id}> a rejoint <#${move.to}>`
      : move.kind === 'leave' ? `<@${member.id}> a quitté <#${move.from}>`
      : `<@${member.id}> est passé de <#${move.from}> à <#${move.to}>`;
    await log(ctx, after.guild, 'members', box('Vocal', text, 0x7a8aa0), {
      channels: watched,
      ignoredChannels: s.ignoredChannels,
      category: 'vocal',
    });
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
    )
    .addSubcommand((s) =>
      s
        .setName('configurer')
        .setDescription('Choisit le salon général ou un salon dédié par catégorie')
        .addChannelOption((o) => o.setName('salon').setDescription('Salon textuel du journal'))
        .addStringOption((o) => o.setName('categorie').setDescription('Catégorie dédiée (sinon salon général)').addChoices({ name: 'Modération', value: 'moderation' }, { name: 'Messages', value: 'messages' }, { name: 'Membres', value: 'members' }, { name: 'Vocal', value: 'vocal' }))
        .addBooleanOption((o) => o.setName('desactiver').setDescription('Retire le salon général ou le salon de la catégorie')),
    )
    .addSubcommand((s) =>
      s
        .setName('retention')
        .setDescription('Durée de conservation des messages de journal (7 à 365 jours)')
        .addIntegerOption((o) => o.setName('jours').setDescription('Entre 7 et 365 jours').setMinValue(7).setMaxValue(365).setRequired(true)),
    )
    .addSubcommand((s) => s.setName('purger').setDescription('Purge bornée des anciens messages de journal'))
    .addSubcommand((s) => s.setName('diagnostic').setDescription('Vérifie le salon, les permissions et les catégories actives')),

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
      if (!g) {
        await interaction.reply({ content: 'Réglages du journal momentanément indisponibles. Réessaie dans un instant.', ephemeral: true });
        return;
      }
      const yn = (v: boolean) => (v ? 'oui' : 'non');
      const embed = new EmbedBuilder()
        .setColor(uxColor(g.logChannelId && g.on ? 'info' : 'warn'))
        .setTitle(uxTitle(g.logChannelId && g.on ? 'info' : 'warn', 'Journal avancé'))
        .addFields(
          { name: 'Salon général', value: g.logChannelId ? `<#${g.logChannelId}>` : '**non défini** (réglé dans /config)', inline: true },
          { name: 'Modération', value: g.channels?.moderation ? `<#${g.channels.moderation}>` : 'salon général', inline: true },
          { name: 'Messages', value: g.channels?.messages ? `<#${g.channels.messages}>` : 'salon général', inline: true },
          { name: 'Membres', value: g.channels?.members ? `<#${g.channels.members}>` : 'salon général', inline: true },
          { name: 'Vocal', value: g.channels?.vocal ? `<#${g.channels.vocal}>` : 'salon général', inline: true },
          { name: 'Rétention', value: s.retentionDays + ' jours', inline: true },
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

    if (sub === 'configurer') {
      const selected = interaction.options.getChannel('salon');
      const desactiver = interaction.options.getBoolean('desactiver') ?? false;
      const category = interaction.options.getString('categorie') as LogRouteCategory | null;
      if (category) {
        if (!LOG_ROUTE_CATEGORIES.includes(category)) {
          await interaction.reply({ content: 'Catégorie de journal invalide.', ephemeral: true });
          return;
        }
        if (desactiver && selected) {
          await interaction.reply({ content: 'Choisis soit un salon, soit l’option désactiver, pas les deux.', ephemeral: true });
          return;
        }
        if (!desactiver && !selected) {
          await interaction.reply({ content: 'Choisis un salon pour cette catégorie ou active « desactiver ».', ephemeral: true });
          return;
        }
        const selectedIsText = Boolean(selected && 'isTextBased' in selected && (selected as { isTextBased(): boolean }).isTextBased());
        if (selected && !selectedIsText) {
          await interaction.reply({ content: 'Choisis un salon textuel pour cette catégorie.', ephemeral: true });
          return;
        }
        const routes = normalizeLogRoutes(s.channels);
        if (desactiver) delete routes[category];
        else routes[category] = selected!.id;
        await ctx.setSettings(guild.id, { channels: routes });
        gates.delete(ctx.botId + ':' + guild.id);
        await prisma.auditLog
          .create({ data: { actorId: interaction.user.id, action: 'logs.configurer.categorie', target: guild.id, details: { category, channelId: desactiver ? null : selected!.id } as never } })
          .catch(() => {});
        await interaction.reply({ content: desactiver ? 'Salon dédié retiré pour la catégorie ' + category + '.' : 'Les journaux ' + category + ' seront envoyés dans <#' + selected!.id + '>.', ephemeral: true });
        return;
      }
      if (desactiver && selected) {
        await interaction.reply({ content: 'Choisis soit un salon, soit l’option désactiver, pas les deux.', ephemeral: true });
        return;
      }
      if (!desactiver && !selected) {
        await interaction.reply({ content: 'Choisis un salon avec l’option « salon » ou active « desactiver ».', ephemeral: true });
        return;
      }
      const selectedIsText = Boolean(selected && 'isTextBased' in selected && (selected as { isTextBased(): boolean }).isTextBased());
      if (selected && !selectedIsText) {
        await interaction.reply({ content: 'Choisis un salon textuel pour recevoir les journaux.', ephemeral: true });
        return;
      }
      const logChannelId = desactiver ? null : selected!.id;
      const access = logChannelId ? await channelAccess(guild, logChannelId) : null;
      await prisma.guildConfig.upsert({
        where: { botId_guildId: { botId: ctx.botId, guildId: guild.id } },
        update: { logChannelId },
        create: { botId: ctx.botId, guildId: guild.id, logChannelId },
      });
      gates.delete(`${ctx.botId}:${guild.id}`);
      await prisma.auditLog
        .create({ data: { actorId: interaction.user.id, action: 'logs.configurer', target: guild.id, details: { logChannelId } as never } })
        .catch((err) =>
          ctx.logger.warn('Journal : réglage non inscrit au journal d’audit', {
            guildId: guild.id,
            action: 'logs.configurer',
            error: errorText(err),
          }),
        );
      const missing = access?.missing ?? [];
      const embed = new EmbedBuilder()
        .setColor(uxColor(desactiver || missing.length ? 'warn' : 'success'))
        .setTitle(uxTitle(desactiver || missing.length ? 'warn' : 'success', desactiver ? 'Salon de journal retiré' : 'Salon de journal enregistré'))
        .setDescription(desactiver ? 'Les journaux ne seront plus envoyés dans aucun salon.' : 'Les journaux seront envoyés dans <#' + logChannelId + '>.')
        .addFields({ name: missing.length ? 'Attention' : 'Vérification', value: missing.length ? 'Permissions manquantes dans ce salon : ' + missing.join(', ') + '. Utilise /logs diagnostic pour le détail.' : 'Utilise /logs diagnostic pour contrôler les permissions et les catégories actives.', inline: false });
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }

    if (sub === 'retention') {
      const days = clampLogRetentionDays(interaction.options.getInteger('jours', true));
      await ctx.setSettings(guild.id, { retentionDays: days });
      await prisma.auditLog
        .create({ data: { actorId: interaction.user.id, action: 'logs.retention', target: guild.id, details: { retentionDays: days } as never } })
        .catch(() => {});
      await interaction.reply({ content: 'Rétention des journaux réglée sur ' + days + ' jours.' });
      return;
    }

    if (sub === 'purger') {
      const g = await gate(ctx, guild.id);
      if (!g) {
        await interaction.reply({ content: 'Réglages du journal momentanément indisponibles. Réessaie dans un instant.', ephemeral: true });
        return;
      }
      await interaction.deferReply({ ephemeral: true });
      const ids = allLogChannels({ routes: g.channels, legacyChannelId: g.logChannelId });
      let deleted = 0;
      let failed = 0;
      let scanned = 0;
      for (const id of ids) {
        const channel = guild.channels.cache.get(id) as unknown as (PurgeLogChannelLike & { isTextBased?: () => boolean }) | undefined;
        const textBased = channel && typeof channel.isTextBased === 'function' ? channel.isTextBased() : true;
        if (!channel || !textBased || !channel.messages) continue;
        try {
          const result = await purgeOldLogMessages({ channel, channelId: id, retentionDays: s.retentionDays });
          deleted += result.deleted;
          failed += result.failed;
          scanned += result.scanned;
        } catch {
          failed += 1;
        }
      }
      await interaction.editReply({ content: 'Purge bornée terminée : ' + deleted + ' message(s) supprimé(s), ' + failed + ' échec(s), ' + scanned + ' analysé(s), rétention ' + clampLogRetentionDays(s.retentionDays) + ' jours.' });
      return;
    }

    if (sub === 'diagnostic') {
      const g = await gate(ctx, guild.id);
      if (!g) {
        await interaction.reply({ content: 'Réglages du journal momentanément indisponibles. Réessaie dans un instant.', ephemeral: true });
        return;
      }
      const primary = g.logChannelId ?? Object.values(normalizeLogRoutes(g.channels))[0] ?? null;
      const access: ChannelAccess = primary ? await channelAccess(guild, primary) : { found: false, text: false, missing: [] };
      const health = diagnoseLogs({
        moduleEnabled: g.on,
        channelId: primary,
        channelFound: access.found,
        channelText: access.text,
        missingPermissions: access.missing,
        flags: g.flags,
        voice: s.voice,
        ignoredCount: s.ignoredChannels.length,
      });
      const tone: UxTone = health.state === 'ok' ? 'success' : health.state === 'attention' ? 'warn' : 'error';
      const embed = new EmbedBuilder().setColor(uxColor(tone)).setTitle(uxTitle(tone, health.title)).setDescription(health.summary).addFields(...health.fields.map((f) => ({ name: f.name, value: f.value, inline: f.inline })));
      if (health.advice) embed.addFields({ name: 'À faire', value: health.advice, inline: false });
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
      .catch((err) =>
        ctx.logger.warn('Journal : réglage non inscrit au journal d’audit', {
          guildId: guild.id,
          action: `logs.${sub}`,
          error: errorText(err),
        }),
      );
    await interaction.reply({ content: message, ephemeral: true });
  },
};

export default defineModule({
  id: 'logs',
  name: 'Journal avancé',
  version: '1.3.0',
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
  setup(ctx) {
    if (retentionTimers.has(ctx.botId)) return;
    const timer = setInterval(() => {
      void runLogRetention(ctx).catch((err) => ctx.logger.warn('Journal : balayage de rétention impossible', { error: errorText(err) }));
    }, LOG_PURGE_INTERVAL_MS);
    timer.unref?.();
    retentionTimers.set(ctx.botId, timer);
  },
});
