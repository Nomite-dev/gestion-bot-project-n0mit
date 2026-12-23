import {
  EmbedBuilder,
  PermissionFlagsBits,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
  type Message,
} from 'discord.js';
import { createHash } from 'node:crypto';
import { prisma } from '@nomite/database';
import { PACKS } from './packs';
import { buildStatsV2Text } from './diagnostics-v2';
import { CommandRegistry } from './registry';
import { loadExtensions } from './extensions';
import { createExtensionRuntime, type ExtensionScope } from './extension-registry';
import { PrismaExtensionStateStore } from './extension-state-store';
import { FAQ_AUTO_EXTENSION_ID, type FaqAutoAnswer } from './faq-auto';
import { VEILLE_STATUTS_EXTENSION_ID, type VeilleStatutsAnswer } from './veille-statuts';
import { embedCharterColor, embedCharterTitle, resolveEmbedDomain } from './embed-charter';
import { EXTRA_PACKS } from './packs3';
import { addTempRole } from './temproles';
import { activeFlagsFromSettings, formatLogGuide } from './log-guide';
import { buildLogGuideV2Text, buildRoleListV2Text } from './structure-v2';
import { inferTone, uxColor, type UxTone } from '@nomite/core';
import { maskLicenceKey } from './licence-admin';
import { botInviteUrl } from './invite-permissions';
import { formatServerHealthForCommand, type ServerHealthSummary } from './server-summary';
import { buildTicketsPanelV2Text, sendTicketOpenedPanelWithV2Fallback } from './tickets-v2';
import { LEGAL_PAGE_PATHS } from './legal-pages';
import { attemptDiscordAction, clipActionText, failureEmbed, successEmbed } from './action-feedback';
import { boundedNotice, buildSanctionHistoryEmbed, checkPrefixInput, storageFailureEmbed } from './command-quality';
import { buildSanctionHistoryV2Text } from './moderation-v2';
import { matchOpenTicket } from './command-quality-lot2';
import { buildConfigNoticeEmbed, buildGiveawayEmbed, buildLicenceCommandEmbed, buildResponsibleEmbed, normalizeGiveawayWinners, parseGiveawayDuration } from './command-quality-lot3';

export interface EmbedSpec {
  title: string;
  tone?: UxTone;
  /** Domaine lisible de la charte (categorie de commande ou domaine explicite). */
  domain?: string;
  description?: string;
  footer?: string;
  fields?: Array<{ name: string; value: string; inline?: boolean }>;
  /** Texte Components V2 optionnel ; l'embed ci-dessus reste le repli automatique. */
  v2Text?: string;
}

export interface Ctx {
  botId: string;
  channelId: string;
  guild: Guild | null;
  member: GuildMember | null;
  args: string[];
  prefix: string;
  licence: string;
  plan: string;
  botName: string;
  guildCount: number;
  uptimeSec: number;
  pingMs: number;
  /** Synthese /health calculee cote bot pour les commandes de diagnostic. */
  health?: ServerHealthSummary;
  /** Périmètre serveur pour l'état persisté des extensions. */
  extensionScope?: ExtensionScope;
  /** Statut masqué du runtime Partenariats, sans clé complète. */
  partners?: { configured: boolean; running: boolean; connected: boolean; keyMasked: string | null; lastError?: string | null };
}

export interface CmdOption {
  name: string;
  description: string;
  type: 'string' | 'user' | 'member' | 'role' | 'integer';
  required?: boolean;
  autocomplete?: boolean;
}

export interface Command {
  name: string;
  category: string;
  description: string;
  options?: CmdOption[];
  alias?: string[];
  permission?: bigint;
  owner?: boolean;
  run: (ctx: Ctx, target?: { user?: string; member?: GuildMember | null; role?: string; value?: string; number?: number }) => Promise<EmbedSpec>;
}

export const CAT = {
  util: 'Utilite',
  mod: 'Moderation',
  admin: 'Administration',
  owner: 'Owner',
  fun: 'Jeux',
};

export const EXTENSIONS = loadExtensions();
export const EXTENSION_RUNTIME = createExtensionRuntime(EXTENSIONS, undefined, new PrismaExtensionStateStore());
console.log(JSON.stringify({ scope: 'bot', msg: 'Extensions chargées', dir: EXTENSIONS.dir, count: EXTENSIONS.extensions.length, commandes: EXTENSIONS.commands.length, details: EXTENSIONS.extensions.map((e) => ({ id: e.id, commands: e.commands, probleme: e.error ?? null })) }));

const EXTENSION_COMMANDS: Command[] = EXTENSIONS.commands.map((command) => ({
  ...command,
  run: async (ctx, target) => {
    const result = await EXTENSION_RUNTIME.runCommand(command.name, () => command.run(ctx, target), ctx.extensionScope);
    if (result.ok) return result.value;
    if (result.status === 'disabled') {
      return { title: 'Extension désactivée', description: 'Cette extension est désactivée par le manager.' };
    }
    return { title: 'Extension momentanément indisponible', description: 'Cette extension a rencontré une erreur isolée. Le bot continue de fonctionner.' };
  },
}));

export const COMMANDS: Command[] = [
  {
    name: 'aide',
    alias: ['help', 'h', 'commandes'],
    category: CAT.util,
    description: 'Liste les commandes disponibles, par catégorie.',
    run: async (ctx) => {
      const allowed = COMMANDS.filter((cmd) => !cmd.permission || (ctx.member?.permissions.has(cmd.permission) ?? false));
      const byCat = new Map<string, string[]>();
      for (const cmd of allowed) {
        const list = byCat.get(cmd.category) ?? [];
        list.push('\u0060' + ctx.prefix + cmd.name + '\u0060');
        byCat.set(cmd.category, list);
      }
      return {
        title: 'Aide de ' + ctx.botName,
        description: ctx.prefix + ' devant chaque nom, ou /commande en slash. En slash, /aide ouvre le menu par catégorie.',
        fields: [...byCat.entries()].map(([cat, list]) => ({ name: cat + ' (' + list.length + ')', value: list.join(' ') })),
        footer: allowed.length + ' commandes accessibles pour toi',
      };
    },
  },
  {
    name: 'ping',
    alias: ['latence'],
    category: CAT.util,
    description: 'Vérifie que le bot répond et affiche la latence.',
    run: async (ctx) => ({ title: 'Pong', description: 'Latence : ' + ctx.pingMs + ' ms', ...(ctx.health ? { fields: formatServerHealthForCommand(ctx.health).fields.slice(0, 5) } : {}) }),
  },
  {
    name: 'infos',
    category: CAT.util,
    description: 'Informations sur le bot, sa version et sa licence.',
    run: async (ctx) => {
      const publicUrl = (process.env.PUBLIC_URL || 'https://nomite-bot-aeus.onrender.com').replace(/\/+$/, '');
      return {
        title: ctx.botName,
        fields: [
          { name: 'Serveurs', value: String(ctx.guildCount), inline: true },
          { name: 'En ligne depuis', value: Math.floor(ctx.uptimeSec / 60) + ' min', inline: true },
          { name: 'Plan', value: ctx.plan, inline: true },
          { name: 'Licence', value: '\u0060' + ctx.licence + '\u0060', inline: false },
          { name: 'Confidentialité', value: '[Politique de confidentialité](' + publicUrl + LEGAL_PAGE_PATHS.privacy + ')', inline: false },
          { name: 'Conditions', value: "[Conditions d'utilisation](" + publicUrl + LEGAL_PAGE_PATHS.terms + ')', inline: false },
        ],
      };
    },
  },
  {
    name: 'serveur',
    alias: ['serverinfo', 'serveurinfo'],
    category: CAT.util,
    description: 'Informations sur le serveur où se trouve le bot.',
    run: async (ctx) => {
      if (!ctx.guild) return { title: 'Serveur', description: 'Commande utilisable seulement dans un serveur.' };
      const g = ctx.guild;
      return {
        title: g.name,
        fields: [
          { name: 'Membres', value: String(g.memberCount), inline: true },
          { name: 'Salons', value: String(g.channels.cache.size), inline: true },
          { name: 'Rôles', value: String(g.roles.cache.size), inline: true },
          { name: 'Propriétaire', value: '<@' + g.ownerId + '>', inline: true },
          { name: 'Créé le', value: g.createdAt.toLocaleDateString('fr-FR'), inline: true },
        ],
      };
    },
  },
  {
    name: 'utilisateur',
    alias: ['userinfo', 'qui'],
    category: CAT.util,
    description: 'Fiche d’un membre.',
    options: [{ name: 'membre', description: 'Membre à afficher', type: 'member' }],
    run: async (ctx, t) => {
      const m = t?.member ?? ctx.member;
      if (!m) return { title: 'Utilisateur', description: 'Aucun membre trouvé.' };
      return {
        title: m.user.tag,
        fields: [
          { name: 'Identifiant', value: m.id, inline: true },
          { name: 'Arrivé le', value: m.joinedAt ? m.joinedAt.toLocaleDateString('fr-FR') : 'inconnu', inline: true },
          { name: 'Compte créé le', value: m.user.createdAt.toLocaleDateString('fr-FR'), inline: true },
          { name: 'Rôles', value: m.roles.cache.filter((r) => r.name !== '@everyone').map((r) => r.name).join(', ') || 'aucun' },
        ],
      };
    },
  },
  {
    name: 'role',
    category: CAT.mod,
    description: 'Ajoute un rôle à un membre.',
    permission: PermissionFlagsBits.ManageRoles,
    options: [
      { name: 'membre', description: 'Membre cible', type: 'member', required: true },
      { name: 'role', description: 'Nom du rôle', type: 'role', required: true },
    ],
    run: async (ctx, t) => {
      const m = t?.member;
      const roleName = t?.role ?? ctx.args[1] ?? '';
      if (!m) return { title: 'Rôle', description: 'Membre introuvable.' };
      const role = ctx.guild?.roles.cache.find((r) => r.name.toLowerCase() === String(roleName).toLowerCase().replace(/^@/, ''));
      if (!role) return { title: 'Rôle', description: 'Rôle introuvable : ' + roleName };
      try {
        await m.roles.add(role);
        return { title: 'Rôle ajouté', description: role.name + ' ajouté à ' + m.user.tag };
      } catch (err) {
        return { title: 'Rôle', description: 'Impossible d’ajouter ce rôle : vérifie que le bot a la permission Gérer les rôles et que son rôle est au-dessus de celui à attribuer.' };
      }
    },
  },
  {
    name: 'prefixe',
    alias: ['prefix', 'setprefix'],
    category: CAT.admin,
    description: 'Change le préfixe des commandes sur ce serveur.',
    permission: PermissionFlagsBits.ManageGuild,
    options: [{ name: 'prefixe', description: 'Nouveau préfixe, par exemple ! ou .', type: 'string', required: true }],
    run: async (ctx, t) => {
      const checked = checkPrefixInput(t?.value ?? ctx.args[0] ?? '');
      if (!checked.ok) return boundedNotice('Prefixe invalide', checked.description);
      if (!ctx.guild) return failureEmbed('Prefixe impossible', { code: 10003 }, { action: 'Changer le prefixe' });
      return successEmbed('Prefixe mis a jour', 'Nouveau prefixe : ' + checked.value + '.', [
        { name: 'Astuce', value: 'Les commandes slash restent disponibles.', inline: false },
      ]);
    },
  },
  {
    name: 'licence',
    category: CAT.admin,
    description: 'Affiche la licence masquée du bot et son plan. Clé complète en MP au propriétaire.',
    options: [{ name: 'mode', description: 'Tape prive pour recevoir la clé complète en message privé (propriétaire uniquement)', type: 'string', required: false }],
    run: async (ctx) => buildLicenceCommandEmbed(ctx.licence, ctx.plan, ctx.prefix),
  },
  {
    name: 'annonce',
    alias: ['broadcast'],
    category: CAT.admin,
    description: 'Envoie une annonce dans le salon courant.',
    permission: PermissionFlagsBits.ManageGuild,
    options: [{ name: 'texte', description: 'Texte de l’annonce', type: 'string', required: true }],
    run: async (ctx, t) => {
      const raw = String(t?.value ?? ctx.args.join(' ')).trim();
      if (!raw) return boundedNotice('Annonce impossible', 'Le texte de l annonce est vide. Exemple : ' + ctx.prefix + 'annonce Votre message.');
      const guild = ctx.guild;
      const channel = guild?.channels?.cache?.get(ctx.channelId) as { id?: string; send?: (payload: unknown) => Promise<unknown> } | undefined;
      if (!guild || !channel || typeof channel.send !== 'function') return failureEmbed('Annonce impossible', { code: 10003 }, { action: 'Publier une annonce' });
      const clipped = clipActionText(raw, 1900);
      const sent = await attemptDiscordAction(() => channel.send!({ embeds: [toEmbed({ title: 'Annonce', description: clipped, footer: guild.name })] }));
      if (!sent.ok) return failureEmbed('Annonce impossible', sent.error, { action: 'Publier une annonce' });
      return successEmbed('Annonce envoyee', 'Annonce publiee dans <#' + (channel.id ?? ctx.channelId) + '>.', [{ name: 'Contenu', value: clipped, inline: false }]);
    },
  },
  {
    name: 'pileouface',
    alias: ['pile-face'],
    category: CAT.fun,
    description: 'Pile ou face.',
    run: async () => ({ title: 'Pile ou face', description: Math.random() < 0.5 ? 'Pile' : 'Face' }),
  },
  {
    name: 'de',
    category: CAT.fun,
    description: 'Lance un dé à six faces.',
    run: async () => ({ title: 'Dé', description: 'Résultat : ' + (1 + Math.floor(Math.random() * 6)) }),
  },
  {
    name: 'stats',
    category: CAT.owner,
    description: 'Statistiques du service et de la licence.',
    owner: true,
    run: async (ctx) => {
      const fields: Array<{ name: string; value: string; inline?: boolean }> = [
        { name: 'Serveurs', value: String(ctx.guildCount), inline: true },
        { name: 'Latence', value: ctx.pingMs + ' ms', inline: true },
        { name: 'Plan', value: ctx.plan, inline: true },
      ];
      if (!ctx.health) return { title: 'Statistiques', fields };
      const snapshot = ctx.health;
      const health = formatServerHealthForCommand(snapshot);
      return {
        title: 'Statistiques',
        description: health.description,
        fields: [...fields, ...health.fields],
        footer: health.footer,
        v2Text: buildStatsV2Text({
          health: snapshot,
          guilds: ctx.guildCount,
          pingMs: ctx.pingMs,
          plan: ctx.plan,
          version: snapshot.version ?? '',
        }),
      };
    },
  },

  {
    name: 'ban',
    alias: ['bannir'],
    category: CAT.mod,
    description: 'Bannit un membre du serveur.',
    permission: PermissionFlagsBits.BanMembers,
    options: [
      { name: 'membre', description: 'Membre à bannir', type: 'member', required: true },
      { name: 'raison', description: 'Raison du bannissement', type: 'string' },
      { name: 'duree', description: 'Durée en minutes pour un bannissement temporaire', type: 'integer' },
    ],
    run: async (ctx, target) => {
      if (!target?.member) return { title: 'Membre introuvable', description: 'Mentionne le membre à bannir.' };
      if (!target.member.bannable) return { title: 'Impossible', description: 'Ce membre a un rôle supérieur au mien.' };
      const rawDuration = typeof target.number === 'number' ? target.number : Number(ctx.args[1]);
      const minutes = Number.isFinite(rawDuration) && rawDuration > 0 ? Math.min(Math.floor(rawDuration), 525600) : 0;
      let reason = String(target.value || '').trim();
      if (!reason) reason = (minutes ? ctx.args.slice(2) : ctx.args.slice(1)).join(' ').trim();
      if (minutes && reason.startsWith(String(rawDuration) + ' ')) reason = reason.slice(String(rawDuration).length).trim();
      if (!reason) reason = 'aucune raison';
      await target.member.ban({ reason });
      const expiresAt = minutes ? new Date(Date.now() + minutes * 60000) : null;
      const row = ctx.guild
        ? await prisma.sanction.create({ data: { botId: ctx.botId, guildId: ctx.guild.id, userId: target.member.id, moderatorId: ctx.member?.id ?? 'inconnu', type: 'ban', reason, expiresAt } }).catch(() => null)
        : null;
      const fields = [
        ...(minutes ? [{ name: 'Durée', value: minutes + ' minutes', inline: true }] : []),
        ...(row && (row as any).caseNumber ? [{ name: 'Cas', value: '#' + (row as any).caseNumber, inline: true }] : []),
      ];
      return { title: minutes ? 'Membre banni temporairement' : 'Membre banni', description: target.member.user.tag + ' - ' + reason, ...(fields.length ? { fields } : {}) };
    },
  },
  {
    name: 'kick',
    alias: ['expulser'],
    category: CAT.mod,
    description: 'Expulse un membre du serveur.',
    permission: PermissionFlagsBits.KickMembers,
    options: [
      { name: 'membre', description: 'Membre à expulser', type: 'member', required: true },
      { name: 'raison', description: 'Raison de l’exclusion', type: 'string' },
    ],
    run: async (ctx, target) => {
      if (!target?.member) return { title: 'Membre introuvable', description: 'Mentionne le membre a expulser.' };
      if (!target.member.kickable) return { title: 'Impossible', description: 'Ce membre a un rôle supérieur au mien.' };
      const reason = target.value || 'aucune raison';
      await target.member.kick(reason);
      if (ctx.guild) {
        await prisma.sanction.create({ data: { botId: ctx.botId, guildId: ctx.guild.id, userId: target.member.id, moderatorId: ctx.member?.id ?? 'inconnu', type: 'kick', reason } }).catch(() => {});
      }
      return { title: 'Membre expulsé', description: target.member.user.tag + ' - ' + reason };
    },
  },
  {
    name: 'mute',
    alias: ['timeout'],
    category: CAT.mod,
    description: 'Rend un membre muet pendant un nombre de minutes.',
    permission: PermissionFlagsBits.ModerateMembers,
    options: [
      { name: 'membre', description: 'Membre à rendre muet', type: 'member', required: true },
      { name: 'minutes', description: 'Durée en minutes', type: 'integer' },
      { name: 'raison', description: 'Raison', type: 'string' },
    ],
    run: async (ctx, target) => {
      if (!target?.member) return { title: 'Membre introuvable', description: 'Mentionne le membre.' };
      const minutes = Math.min(Math.max(Number(target.number ?? ctx.args[1] ?? 10) || 10, 1), 10080);
      await target.member.timeout(minutes * 60000, target.value || undefined);
      if (ctx.guild) {
        await prisma.sanction.create({ data: { botId: ctx.botId, guildId: ctx.guild.id, userId: target.member.id, moderatorId: ctx.member?.id ?? 'inconnu', type: 'mute', reason: minutes + ' minutes' } }).catch(() => {});
      }
      return { title: 'Membre rendu muet', description: target.member.user.tag + ' pendant ' + minutes + ' minutes.' };
    },
  },
  {
    name: 'avertir',
    alias: ['warn', 'avertir2'],
    category: CAT.mod,
    description: 'Ajoute un avertissement à un membre.',
    permission: PermissionFlagsBits.ModerateMembers,
    options: [
      { name: 'membre', description: 'Membre à avertir', type: 'member', required: true },
      { name: 'raison', description: 'Raison de l’avertissement', type: 'string' },
    ],
    run: async (ctx, target) => {
      if (!target?.member || !ctx.guild) return { title: 'Membre introuvable', description: 'Mentionne le membre.' };
      const reason = target.value || 'aucune raison';
      await prisma.sanction.create({ data: { botId: ctx.botId, guildId: ctx.guild.id, userId: target.member.id, moderatorId: ctx.member?.id ?? 'inconnu', type: 'warn', reason } });
      const total = await prisma.sanction.count({ where: { guildId: ctx.guild.id, userId: target.member.id, type: 'warn' } });
      return { title: 'Avertissement enregistré', description: target.member.user.tag + ' - ' + reason, fields: [{ name: 'Total', value: String(total) + ' avertissement(s)' }] };
    },
  },
  {
    name: 'avertissements',
    alias: ['warns', 'warnings', 'casier', 'dossier', 'historique'],
    category: CAT.mod,
    description: 'Liste les avertissements d’un membre.',
    permission: PermissionFlagsBits.ModerateMembers,
    options: [{ name: 'membre', description: 'Membre à consulter', type: 'member', required: true }],
    run: async (ctx, target) => {
      const member = target?.member;
      if (!member || !ctx.guild) return failureEmbed('Membre introuvable', { code: 10007 }, { action: 'Lire les avertissements' });
      const tag = member.user?.tag ?? member.id;
      const where = { botId: ctx.botId, guildId: ctx.guild.id, userId: member.id };
      const loaded = await attemptDiscordAction(async () => {
        const [rows, total] = await Promise.all([
          prisma.sanction.findMany({ where, orderBy: { createdAt: 'desc' }, take: 15 }),
          prisma.sanction.count({ where }),
        ]);
        return { rows, total };
      });
      if (!loaded.ok) return storageFailureEmbed('Historique indisponible', 'La lecture des sanctions a echoue. Reessaie dans un instant.');
      const spec = buildSanctionHistoryEmbed(tag, loaded.value.rows, loaded.value.total);
      return { ...spec, v2Text: buildSanctionHistoryV2Text({ target: tag, rows: loaded.value.rows, total: loaded.value.total }) };
    },
  },
  {
    name: 'slowmode',
    alias: ['cooldown', 'mode-lent'],
    category: CAT.admin,
    description: 'Règle le mode lent du salon en secondes.',
    permission: PermissionFlagsBits.ManageChannels,
    options: [{ name: 'secondes', description: '0 pour désactiver', type: 'integer', required: true }],
    run: async (ctx, target) => {
      const sec = Math.min(Math.max(Number(target?.number ?? ctx.args[0] ?? 0) || 0, 0), 21600);
      const channel = ctx.guild?.channels.cache.get(ctx.channelId) ?? null;
      if (!channel || !('setRateLimitPerUser' in channel)) return { title: 'Salon introuvable', description: 'Utilise cette commande dans un salon textuel.' };
      await (channel as { setRateLimitPerUser: (n: number) => Promise<unknown> }).setRateLimitPerUser(sec);
      return { title: 'Mode lent réglé', description: sec ? sec + ' secondes entre deux messages.' : 'Mode lent désactivé.' };
    },
  },

  {
    name: 'unmute',
    alias: ['demute'],
    category: CAT.mod,
    description: 'Retire le mode muet (timeout) d’un membre.',
    permission: PermissionFlagsBits.ModerateMembers,
    options: [{ name: 'membre', description: 'Membre ciblé', type: 'member', required: true }],
    run: async (_ctx, target) => {
      const m = target?.member;
      if (!m) return { title: 'Membre introuvable', description: 'Mentionne un membre ou donne son identifiant.' };
      await m.timeout(null, 'Fin du mode muet');
      return { title: 'Mode muet retiré', description: m.user.tag + ' peut de nouveau écrire.' };
    },
  },
  {
    name: 'tempmute',
    category: CAT.mod,
    description: 'Rend un membre muet pendant un nombre de minutes.',
    permission: PermissionFlagsBits.ModerateMembers,
    options: [
      { name: 'membre', description: 'Membre visé', type: 'member', required: true },
      { name: 'minutes', description: 'Durée en minutes', type: 'integer', required: true },
      { name: 'raison', description: 'Raison', type: 'string' },
    ],
    run: async (ctx, target) => {
      const m = target?.member;
      if (!m) return { title: 'Membre introuvable', description: 'Mentionne un membre ou donne son identifiant.' };
      const min = Math.min(Math.max(Number(target?.number ?? ctx.args[1] ?? 10) || 10, 1), 40320);
      const raison = (target?.value || ctx.args.slice(2).join(' ')) || 'Aucune raison';
      await m.timeout(min * 60000, raison);
      await prisma.sanction.create({ data: { botId: ctx.botId, guildId: ctx.guild?.id ?? '', type: 'mute', userId: m.id, moderatorId: ctx.member?.id ?? '', reason: raison + ' (' + min + ' min)' } }).catch(() => {});
      return { title: 'Membre rendu muet', description: m.user.tag + ' pendant ' + min + ' minutes.', fields: [{ name: 'Raison', value: raison }] };
    },
  },
  {
    name: 'unban',
    category: CAT.mod,
    description: 'Lève le bannissement d’un identifiant.',
    permission: PermissionFlagsBits.BanMembers,
    options: [{ name: 'identifiant', description: 'Identifiant Discord du membre', type: 'string', required: true }],
    run: async (ctx, target) => {
      const id = (target?.value || ctx.args[0] || '').replace(/[^0-9]/g, '');
      if (!id || !ctx.guild) return { title: 'Identifiant invalide', description: 'Donne l’identifiant numérique du membre.' };
      const ban = await ctx.guild.bans.fetch(id).catch(() => null);
      if (!ban) return { title: 'Pas de bannissement', description: 'Cet identifiant n’est pas banni de ce serveur.' };
      await ctx.guild.bans.remove(id, 'Débannissement');
      return { title: 'Bannissement levé', description: ban.user.tag + ' peut revenir.' };
    },
  },
  {
    name: 'banlist',
    category: CAT.mod,
    description: 'Liste les membres bannis du serveur.',
    permission: PermissionFlagsBits.BanMembers,
    run: async (ctx) => {
      if (!ctx.guild) return { title: 'Serveur uniquement' };
      const bans = await ctx.guild.bans.fetch().catch(() => null);
      if (!bans) return { title: 'Liste indisponible', description: 'Vérifie la permission Bannir des membres.' };
      if (!bans.size) return { title: 'Aucun banni', description: 'La liste est vide.' };
      const lignes = [...bans.values()].slice(0, 25).map((b) => b.user.tag + ' - ' + (b.reason || 'sans raison'));
      return { title: bans.size + ' bannissement(s)', description: lignes.join('\n') + (bans.size > 25 ? '\n...' : '') };
    },
  },
  {
    name: 'purge',
    alias: ['clear', 'clean', 'nettoyer'],
    category: CAT.mod,
    description: 'Supprime un nombre de messages dans le salon.',
    permission: PermissionFlagsBits.ManageMessages,
    options: [{ name: 'nombre', description: 'Entre 1 et 100', type: 'integer', required: true }],
    run: async (ctx, target) => {
      const n = Math.min(Math.max(Number(target?.number ?? ctx.args[0] ?? 10) || 10, 1), 100);
      const channel = ctx.guild?.channels.cache.get(ctx.channelId) as { bulkDelete?: (n: number, f?: boolean) => Promise<unknown> } | undefined;
      if (!channel || typeof channel.bulkDelete !== 'function') return failureEmbed('Suppression impossible', { code: 10003 }, { action: 'Nettoyage du salon' });
      const removed = await attemptDiscordAction(() => channel.bulkDelete!(n, true));
      if (!removed.ok) return failureEmbed('Suppression impossible', removed.error, { action: 'Nettoyage du salon', target: n + ' messages' });
      return successEmbed('Messages supprimés', n + ' messages ont été supprimés.');
    },
  },
  {
    name: 'lock',
    alias: ['verrouiller'],
    category: CAT.mod,
    description: 'Empêche les membres d’écrire dans le salon.',
    permission: PermissionFlagsBits.ManageChannels,
    run: async (ctx) => {
      const channel = ctx.guild?.channels.cache.get(ctx.channelId);
      if (!channel || !('permissionOverwrites' in channel)) return { title: 'Salon introuvable' };
      await (channel as { permissionOverwrites: { edit: (id: string, o: unknown) => Promise<unknown> } }).permissionOverwrites.edit(ctx.guild!.id, { SendMessages: false }).catch(() => {});
      return { title: 'Salon verrouillé', description: 'Seuls les modérateurs peuvent écrire.' };
    },
  },
  {
    name: 'unlock',
    alias: ['deverrouiller'],
    category: CAT.mod,
    description: 'Rouvre le salon à tous les membres.',
    permission: PermissionFlagsBits.ManageChannels,
    run: async (ctx) => {
      const channel = ctx.guild?.channels.cache.get(ctx.channelId);
      if (!channel || !('permissionOverwrites' in channel)) return { title: 'Salon introuvable' };
      await (channel as { permissionOverwrites: { edit: (id: string, o: unknown) => Promise<unknown> } }).permissionOverwrites.edit(ctx.guild!.id, { SendMessages: null }).catch(() => {});
      return { title: 'Salon rouvert', description: 'Tout le monde peut de nouveau ecrire.' };
    },
  },
  {
    name: 'avatar',
    alias: ['pic', 'pdp', 'pp', 'monavatar'],
    category: CAT.util,
    description: 'Affiche l’avatar d’un membre.',
    options: [{ name: 'membre', description: 'Membre visé', type: 'member' }],
    run: async (ctx, target) => {
      const m = target?.member ?? ctx.member;
      const url = m?.displayAvatarURL({ size: 512 });
      return { title: 'Avatar de ' + (m?.user.tag ?? 'inconnu'), description: url ? '[Ouvrir en grand](' + url + ')' : 'Aucun avatar.' };
    },
  },
  {
    name: 'banniere',
    alias: ['banner'],
    category: CAT.util,
    description: 'Affiche la bannière de profil d un membre.',
    options: [{ name: 'membre', description: 'Membre visé', type: 'member' }],
    run: async (ctx, target) => {
      const m = target?.member ?? ctx.member;
      const url = m?.user.bannerURL({ size: 1024 });
      return { title: 'Bannière de ' + (m?.user.tag ?? 'inconnu'), description: url ? '[Ouvrir en grand](' + url + ')' : 'Ce membre n’a pas de bannière.' };
    },
  },
  {
    name: 'serveuricone',
    category: CAT.util,
    description: 'Affiche l’icône du serveur.',
    run: async (ctx) => {
      const url = ctx.guild?.iconURL({ size: 1024 });
      return { title: 'Icône de ' + (ctx.guild?.name ?? 'serveur'), description: url ? '[Ouvrir en grand](' + url + ')' : 'Aucune icône.' };
    },
  },
  {
    name: 'roles',
    alias: ['liste-rôles', 'liste-roles'],
    category: CAT.util,
    description: 'Liste les rôles du serveur.',
    run: async (ctx) => {
      if (!ctx.guild) return { title: 'Serveur uniquement' };
      const list = [...ctx.guild.roles.cache.values()].filter((r) => r.name !== '@everyone').sort((a, b) => b.position - a.position);
      return {
        title: list.length + ' rôles',
        description: list.slice(0, 40).map((r) => r.name + ' (' + r.members.size + ')').join(', '),
        v2Text: buildRoleListV2Text(list.slice(0, 40).map((r) => ({ name: r.name, members: r.members.size })), list.length),
      };
    },
  },
  {
    name: 'roleinfo',
    category: CAT.util,
    description: 'Détails d’un rôle par nom ou identifiant.',
    options: [{ name: 'role', description: 'Rôle visé', type: 'role', required: true }],
    run: async (ctx, target) => {
      const key = (target?.role || ctx.args.join(' ')).toLowerCase();
      const role = ctx.guild?.roles.cache.find((r) => r.name.toLowerCase() === key || r.id === key);
      if (!role) return { title: 'Rôle introuvable', description: 'Vérifie le nom exact.' };
      return {
        title: role.name,
        fields: [
          { name: 'Identifiant', value: role.id, inline: true },
          { name: 'Membres', value: String(role.members.size), inline: true },
          { name: 'Couleur', value: role.hexColor, inline: true },
          { name: 'Position', value: String(role.position), inline: true },
          { name: 'Mentionnable', value: role.mentionable ? 'oui' : 'non', inline: true },
        ],
      };
    },
  },
  {
    name: 'saloninfo',
    category: CAT.util,
    description: 'Informations sur le salon courant ou un salon cité.',
    run: async (ctx) => {
      const channel = ctx.guild?.channels.cache.get(ctx.channelId);
      if (!channel) return { title: 'Salon introuvable' };
      return { title: '#' + channel.name, fields: [{ name: 'Identifiant', value: channel.id, inline: true }, { name: 'Type', value: String(channel.type), inline: true }, { name: 'Créé le', value: channel.createdAt ? channel.createdAt.toLocaleDateString('fr-FR') : '-', inline: true }] };
    },
  },
  {
    name: 'membres',
    category: CAT.util,
    description: 'Compte les membres, bots et membres présents.',
    run: async (ctx) => {
      if (!ctx.guild) return { title: 'Serveur uniquement' };
      const total = ctx.guild.memberCount;
      const bots = ctx.guild.members.cache.filter((m) => m.user.bot).size;
      return { title: total + ' membres', fields: [{ name: 'Humains', value: String(total - bots), inline: true }, { name: 'Bots', value: String(bots), inline: true }, { name: 'En ligne', value: String(ctx.guild.presences.cache.size), inline: true }] };
    },
  },
  {
    name: 'uptime',
    category: CAT.util,
    description: 'Depuis combien de temps le bot tourne.',
    run: async (ctx) => {
      const h = Math.floor(ctx.uptimeSec / 3600), m = Math.floor((ctx.uptimeSec % 3600) / 60), s = ctx.uptimeSec % 60;
      return { title: 'En ligne depuis', description: h + ' h ' + m + ' min ' + s + ' s', fields: [{ name: 'Ping', value: ctx.pingMs + ' ms', inline: true }, { name: 'Préfixe', value: ctx.prefix, inline: true }] };
    },
  },
  {
    name: 'invite',
    category: CAT.util,
    description: 'Lien pour ajouter ce bot sur un autre serveur.',
    run: async (ctx) => {
      const id = ctx.botId;
      return { title: 'Ajouter ' + ctx.botName, description: '[Clique ici pour inviter le bot](' + botInviteUrl(id) + ')' };
    },
  },
  {
    name: 'emojis',
    category: CAT.util,
    description: 'Liste et compte les emojis du serveur.',
    run: async (ctx) => {
      if (!ctx.guild) return { title: 'Serveur uniquement' };
      const list = [...ctx.guild.emojis.cache.values()];
      return { title: list.length + ' emojis', description: list.slice(0, 30).map((e) => '<' + (e.animated ? 'a' : '') + ':' + e.name + ':' + e.id + '>').join(' ') || 'Aucun emoji.' };
    },
  },
  {
    name: 'boosts',
    category: CAT.util,
    description: 'Niveau de boost et nombre de boosters.',
    run: async (ctx) => {
      if (!ctx.guild) return { title: 'Serveur uniquement' };
      return { title: 'Niveau de boost ' + ctx.guild.premiumTier, fields: [{ name: 'Boosts', value: String(ctx.guild.premiumSubscriptionCount ?? 0), inline: true }, { name: 'Membres', value: String(ctx.guild.memberCount), inline: true }] };
    },
  },
  {
    name: 'horloge',
    category: CAT.util,
    description: 'Heure actuelle du bot.',
    run: async () => {
      const now = new Date();
      return { title: 'Horloge', description: now.toLocaleString('fr-FR', { timeZone: 'Europe/Paris' }), footer: 'Heure de Paris' };
    },
  },
  {
    name: 'id',
    alias: ['monid'],
    category: CAT.util,
    description: 'Donne l’identifiant d’un membre.',
    options: [{ name: 'membre', description: 'Membre visé', type: 'member' }],
    run: async (ctx, target) => {
      const m = target?.member ?? ctx.member;
      return { title: 'Identifiant', description: m ? m.user.tag + ' : ' + m.id : 'Membre introuvable.' };
    },
  },
  {
    name: 'calcul',
    alias: ['calc'],
    category: CAT.util,
    description: 'Calcule une opération simple, par exemple 12*3+4.',
    options: [{ name: 'texte', description: 'Opération à calculer', type: 'string', required: true }],
    run: async (ctx, target) => {
      const expr = (target?.value || ctx.args.join(' ')).replace(/[^0-9+\-*/(). %]/g, '');
      if (!expr) return { title: 'Rien à calculer' };
      let out: number;
      try {
        out = Number(new Function('return (' + expr + ')')());
      } catch {
        return { title: 'Opération invalide', description: 'Utilise uniquement des chiffres et + - * /.' };
      }
      if (!Number.isFinite(out)) return { title: 'Résultat impossible' };
      return { title: 'Résultat', description: expr + ' = ' + out };
    },
  },
  {
    name: 'roleadd',
    alias: ['addrole'],
    category: CAT.admin,
    description: 'Ajoute un rôle à un membre.',
    permission: PermissionFlagsBits.ManageRoles,
    options: [{ name: 'membre', description: 'Membre visé', type: 'member', required: true }, { name: 'role', description: 'Rôle à ajouter', type: 'role', required: true }],
    run: async (ctx, target) => {
      const m = target?.member;
      const key = (target?.role || ctx.args[1] || '').toLowerCase();
      const role = ctx.guild?.roles.cache.find((r) => r.name.toLowerCase() === key || r.id === key);
      if (!m || !role) return { title: 'Cible introuvable', description: 'Vérifie le membre et le rôle.' };
      await m.roles.add(role, 'Ajout par commande');
      return { title: 'Rôle ajouté', description: role.name + ' ajouté à ' + m.user.tag + '.' };
    },
  },
  {
    name: 'roledel',
    category: CAT.admin,
    description: 'Retire un rôle à un membre.',
    permission: PermissionFlagsBits.ManageRoles,
    options: [{ name: 'membre', description: 'Membre visé', type: 'member', required: true }, { name: 'role', description: 'Rôle à retirer', type: 'role', required: true }],
    run: async (ctx, target) => {
      const m = target?.member;
      const key = (target?.role || ctx.args[1] || '').toLowerCase();
      const role = ctx.guild?.roles.cache.find((r) => r.name.toLowerCase() === key || r.id === key);
      if (!m || !role) return { title: 'Cible introuvable', description: 'Vérifie le membre et le rôle.' };
      await m.roles.remove(role, 'Retrait par commande');
      return { title: 'Rôle retiré', description: role.name + ' retiré à ' + m.user.tag + '.' };
    },
  },
  {
    name: 'say',
    category: CAT.admin,
    description: 'Fait parler le bot dans le salon.',
    permission: PermissionFlagsBits.ManageMessages,
    options: [{ name: 'texte', description: 'Message à envoyer', type: 'string', required: true }],
    run: async (ctx, target) => {
      const text = target?.value || ctx.args.join(' ');
      const channel = ctx.guild?.channels.cache.get(ctx.channelId);
      if (text && channel && 'send' in channel) await (channel as { send: (s: string) => Promise<unknown> }).send(text).catch(() => {});
      return { title: 'Message envoyé', description: 'Le bot a parlé à ta place.' };
    },
  },
  {
    name: 'embed',
    category: CAT.admin,
    description: 'Envoie un embed avec un titre et un texte.',
    permission: PermissionFlagsBits.ManageMessages,
    options: [{ name: 'titre', description: 'Titre de l’embed', type: 'string', required: true }, { name: 'texte', description: 'Contenu', type: 'string', required: true }],
    run: async (ctx, target) => {
      const args = target?.value ? [target.value] : ctx.args;
      const titre = args[0] || 'Annonce';
      const texte = args.slice(1).join(' ') || ' ';
      const channel = ctx.guild?.channels.cache.get(ctx.channelId);
      if (channel && 'send' in channel) await (channel as { send: (o: unknown) => Promise<unknown> }).send({ embeds: [toEmbed({ title: titre, description: texte })] }).catch(() => {});
      return { title: 'Embed envoyé', description: 'Titre : ' + titre };
    },
  },
  {
    name: 'sondage',
    alias: ['poll'],
    category: CAT.admin,
    description: 'Lance un sondage oui ou non avec réactions.',
    permission: PermissionFlagsBits.ManageMessages,
    options: [{ name: 'question', description: 'Question du sondage', type: 'string', required: true }],
    run: async (ctx, target) => {
      const q = target?.value || ctx.args.join(' ') || 'Sondage';
      const channel = ctx.guild?.channels.cache.get(ctx.channelId);
      if (channel && 'send' in channel) {
        const msg = await (channel as { send: (o: unknown) => Promise<Message> }).send({ embeds: [toEmbed({ title: 'Sondage', description: q, footer: 'Vote avec les réactions' })] }).catch(() => null);
        if (msg) { await msg.react('👍').catch(() => {}); await msg.react('👎').catch(() => {}); }
      }
      return { title: 'Sondage lancé', description: q };
    },
  },
  {
    name: '8ball',
    category: CAT.fun,
    description: 'Répond à une question par oui ou non.',
    options: [{ name: 'question', description: 'Ta question', type: 'string', required: true }],
    run: async (ctx, target) => {
      const q = target?.value || ctx.args.join(' ') || 'Question';
      const answers = ['Oui, clairement.', 'Non.', 'Peut-être.', 'Sans aucun doute.', 'Je ne pense pas.', 'Demande plus tard.', 'C’est certain.', 'Très improbable.', 'Compte dessus.', 'Oublie.'];
      return { title: q.slice(0, 200), description: answers[Math.floor(Math.random() * answers.length)] };
    },
  },
  {
    name: 'blague',
    category: CAT.fun,
    description: 'Raconte une blague.',
    run: async () => {
      const j = ['Pourquoi les plongeurs plongent-ils toujours en arrière ? Parce que sinon ils tombent dans le bateau.', 'Que dit un informaticien quand il a faim ? Ctrl + Alt + Delicious.', 'Un octet rencontre un autre octet : tu es sûr de toi ? Oui, je suis un bit sûr.', 'Pourquoi le livre de maths est triste ? Parce qu’il a trop de problèmes.', 'Que fait une fraise sur un cheval ? Tagada tagada.'];
      return { title: 'Blague', description: j[Math.floor(Math.random() * j.length)] };
    },
  },
  {
    name: 'citation',
    category: CAT.fun,
    description: 'Affiche une citation.',
    run: async () => {
      const c = ['Le succès c’est tomber sept fois et se relever huit.', 'La simplicité est la sophistication suprême.', 'Ce qui se conçoit bien s’énonce clairement.', 'Le meilleur moyen de prédire l’avenir, c’est de le créer.', 'Un voyage de mille lieues commence par un pas.'];
      return { title: 'Citation', description: c[Math.floor(Math.random() * c.length)] };
    },
  },
  {
    name: 'choix',
    category: CAT.fun,
    description: 'Choisit une option parmi celles séparées par une barre verticale.',
    options: [{ name: 'texte', description: 'ex : pizza | sushi | burger', type: 'string', required: true }],
    run: async (ctx, target) => {
      const raw = target?.value || ctx.args.join(' ');
      const opts = raw.split('|').map((s) => s.trim()).filter(Boolean);
      if (opts.length < 2) return { title: 'Donne au moins deux options', description: 'Sépare-les par une barre verticale.' };
      return { title: 'Mon choix', description: opts[Math.floor(Math.random() * opts.length)] };
    },
  },
  {
    name: 'chifoumi',
    category: CAT.fun,
    description: 'Joue à pierre feuille ciseaux contre le bot.',
    options: [{ name: 'texte', description: 'pierre, feuille ou ciseaux', type: 'string', required: true }],
    run: async (ctx, target) => {
      const mine = ['pierre', 'feuille', 'ciseaux'];
      const joueur = (target?.value || ctx.args[0] || '').toLowerCase();
      if (!mine.includes(joueur)) return { title: 'Choisis pierre, feuille ou ciseaux' };
      const bot = mine[Math.floor(Math.random() * 3)];
      const gagne = (joueur === 'pierre' && bot === 'ciseaux') || (joueur === 'feuille' && bot === 'pierre') || (joueur === 'ciseaux' && bot === 'feuille');
      return { title: gagne ? 'Tu gagnes' : joueur === bot ? 'Égalité' : 'Je gagne', description: 'Toi : ' + joueur + ' - moi : ' + bot };
    },
  },
  {
    name: 'nombre',
    category: CAT.fun,
    description: 'Tire un nombre au hasard.',
    options: [{ name: 'texte', description: 'Maximum, 100 par défaut', type: 'integer' }],
    run: async (ctx, target) => {
      const max = Math.min(Math.max(Number(target?.number ?? ctx.args[0] ?? 100) || 100, 2), 1000000);
      return { title: 'Nombre tiré', description: String(Math.floor(Math.random() * max) + 1) };
    },
  },

  {
    name: 'ticket',
    alias: ['support'],
    category: CAT.admin,
    description: 'Ouvre un salon privé de support pour toi.',
    permission: PermissionFlagsBits.ManageChannels,
    options: [{ name: 'sujet', description: 'Sujet du ticket', type: 'string' }],
    run: async (ctx, target) => {
      if (!ctx.guild || !ctx.member) return { title: 'Serveur uniquement', description: 'Ouvre un ticket depuis un serveur.' };
      const sujet = (target?.value || ctx.args.join(' ') || 'Support').slice(0, 80);
      const deja = await prisma.ticket.findFirst({ where: { botId: ctx.botId, guildId: ctx.guild.id, userId: ctx.member.id, status: 'open' } }).catch(() => null);
      if (deja) return { title: 'Ticket déjà ouvert', description: 'Tu as déjà un ticket ouvert.', fields: [{ name: 'Salon', value: '<#' + deja.channelId + '>', inline: false }] };
      const channel = await ctx.guild.channels.create({
        name: 'ticket-' + ctx.member.user.username.slice(0, 20),
        permissionOverwrites: [
          { id: ctx.guild.id, deny: [PermissionFlagsBits.ViewChannel] },
          { id: ctx.member.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] },
        ],
      });
      await prisma.ticket.create({ data: { botId: ctx.botId, guildId: ctx.guild.id, channelId: channel.id, userId: ctx.member.id, subject: sujet } }).catch(() => {});
      if ('send' in channel) await sendTicketOpenedPanelWithV2Fallback(channel as unknown as { send: (o: any) => Promise<unknown> }, { subject: sujet, memberTag: ctx.member.user.tag }).catch(() => {});
      const ticketSpec = {
        title: 'Ticket ouvert',
        description: 'Ton salon privé est prêt.',
        fields: [
          { name: 'Salon', value: '<#' + channel.id + '>', inline: true },
          { name: 'Sujet', value: sujet, inline: false },
        ],
        footer: 'Ferme avec /close',
      };
      return { ...ticketSpec, v2Text: buildTicketsPanelV2Text('ticket', ticketSpec) };
    },
  },
  {
    name: 'close',
    alias: ['ticket-fermer2'],
    category: CAT.admin,
    description: 'Ferme le ticket du salon courant.',
    permission: PermissionFlagsBits.ManageChannels,
    options: [{ name: 'identifiant', description: 'Ticket à fermer (vide = ticket courant)', type: 'string', required: false, autocomplete: true }],
    run: async (ctx) => {
      if (!ctx.guild) return boundedNotice('Serveur uniquement', 'Ferme un ticket depuis un serveur.');
      const guildId = ctx.guild.id;
      const wanted = ctx.args.join(' ').trim();
      let channelId = String(ctx.channelId);
      let ticketId: string | null = null;
      if (wanted) {
        const rowsAttempt = await attemptDiscordAction(() => prisma.ticket.findMany({
          where: { botId: ctx.botId, guildId, status: 'open' },
          orderBy: { createdAt: 'desc' },
          take: 200,
        }));
        if (!rowsAttempt.ok) return storageFailureEmbed('Fermeture impossible', 'La recherche du ticket a échoué. Le ticket reste ouvert.');
        const match = matchOpenTicket(rowsAttempt.value, wanted);
        if (!match.ok) return boundedNotice('Ticket introuvable', match.reason === 'ambiguous' ? 'Identifiant ambigu, choisis une suggestion.' : 'Aucun ticket ouvert ne correspond.');
        ticketId = String(match.ticket.id ?? '');
        channelId = String(match.ticket.channelId ?? '');
        if (!ticketId || !channelId) return boundedNotice('Fermeture impossible', 'Le ticket ne référence pas de salon valide.');
      } else {
        const ticketAttempt = await attemptDiscordAction(() => prisma.ticket.findFirst({
          where: { botId: ctx.botId, guildId, channelId: ctx.channelId, status: 'open' },
        }));
        if (!ticketAttempt.ok) return storageFailureEmbed('Fermeture impossible', 'La vérification du ticket a échoué. Le ticket reste ouvert.');
        if (!ticketAttempt.value) return boundedNotice('Pas un ticket', 'Ce salon ne correspond à aucun ticket ouvert.');
        ticketId = String(ticketAttempt.value.id);
        channelId = String(ticketAttempt.value.channelId ?? ctx.channelId);
      }
      if (!ticketId) return boundedNotice('Fermeture impossible', 'Ticket introuvable.');
      const updated = await attemptDiscordAction(() => prisma.ticket.update({
        where: { id: ticketId },
        data: { status: 'closed', closedAt: new Date() },
      }));
      if (!updated.ok) return storageFailureEmbed('Fermeture impossible', 'Le statut du ticket n a pas pu être enregistré. Le ticket reste ouvert.');
      const channelAttempt = await attemptDiscordAction<unknown>(async () => {
        const cached = ctx.guild!.channels.cache.get(channelId);
        if (cached) return cached;
        return await (ctx.guild!.channels as any).fetch(channelId);
      });
      const channel = (channelAttempt.ok ? channelAttempt.value : null) as { delete?: (reason?: string) => Promise<unknown> } | null;
      const isCurrent = String(channelId) === String(ctx.channelId);
      const canDelete = Boolean(channel && isCurrent && typeof channel.delete === 'function');
      if (canDelete) {
        setTimeout(() => { void Promise.resolve(channel!.delete!('Ticket fermé')).catch(() => {}); }, 4000);
      }
      const description = channel
        ? isCurrent
          ? canDelete
            ? 'Le salon sera supprimé dans quelques secondes.'
            : 'Le ticket est fermé ; la suppression du salon doit être faite manuellement.'
          : 'Le ticket est fermé. Le salon reste conservé.'
        : channelAttempt.ok
          ? 'Le salon était déjà introuvable ; le statut du ticket a été mis à jour.'
          : 'Le statut du ticket a été mis à jour, mais le salon n a pas pu être récupéré.';
      return successEmbed('Ticket fermé', description, [
        { name: 'Ticket', value: '#' + clipActionText(ticketId, 80), inline: true },
        { name: 'Salon', value: channelId ? '<#' + clipActionText(channelId, 32) + '>' : 'inconnu', inline: true },
      ]);
    },
  },
  {
    name: 'niveau',
    alias: ['level', 'rank'],
    category: CAT.util,
    description: 'Affiche le niveau et l’expérience d’un membre.',
    options: [{ name: 'membre', description: 'Membre visé', type: 'member' }],
    run: async (ctx, target) => {
      const m = target?.member ?? ctx.member;
      if (!ctx.guild || !m) return { title: 'Serveur uniquement' };
      const row = await prisma.level.findUnique({ where: { botId_guildId_userId: { botId: ctx.botId, guildId: ctx.guild.id, userId: m.id } } }).catch(() => null);
      const xp = row?.xp ?? 0;
      const level = Math.floor(Math.sqrt(xp / 50));
      const next = Math.pow(level + 1, 2) * 50;
      return { title: 'Niveau de ' + m.user.tag, fields: [{ name: 'Niveau', value: String(level), inline: true }, { name: 'XP', value: String(xp), inline: true }, { name: 'Messages', value: String(row?.messages ?? 0), inline: true }, { name: 'Prochain niveau', value: String(Math.max(next - xp, 0)) + ' XP restants', inline: true }] };
    },
  },
  {
    name: 'topniveau',
    alias: ['top', 'classement', 'leaderboard'],
    category: CAT.util,
    description: 'Classement des membres les plus actifs.',
    run: async (ctx) => {
      if (!ctx.guild) return { title: 'Serveur uniquement' };
      const rows = await prisma.level.findMany({ where: { botId: ctx.botId, guildId: ctx.guild.id }, orderBy: { xp: 'desc' }, take: 10 }).catch(() => []);
      if (!rows.length) return { title: 'Classement vide', description: 'Écrivez quelques messages pour démarrer.' };
      const lignes = rows.map((r, i) => (i + 1) + '. <@' + r.userId + '> - niveau ' + Math.floor(Math.sqrt(r.xp / 50)) + ' (' + r.xp + ' XP)');
      return { title: 'Classement du serveur', description: lignes.join('\n') };
    },
  },
  {
    name: 'tag',
    category: CAT.util,
    description: 'Affiche un tag, ou le crée si tu donnes un contenu.',
    options: [{ name: 'nom', description: 'Nom du tag', type: 'string', required: true, autocomplete: true }, { name: 'contenu', description: 'Contenu, pour créer le tag', type: 'string' }],
    run: async (ctx, target) => {
      if (!ctx.guild) return { title: 'Serveur uniquement' };
      const name = (ctx.args[0] || target?.value || '').toLowerCase().slice(0, 40);
      const content = ctx.args.slice(1).join(' ');
      if (!name) return { title: 'Nom manquant', description: 'Exemple : tag règles' };
      const existing = await prisma.tag.findUnique({ where: { botId_guildId_name: { botId: ctx.botId, guildId: ctx.guild.id, name } } }).catch(() => null);
      if (content && (!existing || ctx.member?.permissions.has(PermissionFlagsBits.ManageMessages))) {
        await prisma.tag.upsert({ where: { botId_guildId_name: { botId: ctx.botId, guildId: ctx.guild.id, name } }, update: { content }, create: { botId: ctx.botId, guildId: ctx.guild.id, name, content, authorId: ctx.member?.id ?? '' } }).catch(() => {});
        return { title: 'Tag enregistré', description: '#' + name + ' est prêt.' };
      }
      if (!existing) return { title: 'Tag introuvable', description: 'Aucun tag nommé ' + name + '. Ajoute un contenu pour le creer.' };
      await prisma.tag.update({ where: { id: existing.id }, data: { uses: existing.uses + 1 } }).catch(() => {});
      return { title: '#' + name, description: existing.content };
    },
  },
  {
    name: 'tags',
    category: CAT.util,
    description: 'Liste les tags du serveur.',
    run: async (ctx) => {
      if (!ctx.guild) return { title: 'Serveur uniquement' };
      const rows = await prisma.tag.findMany({ where: { botId: ctx.botId, guildId: ctx.guild.id }, orderBy: { uses: 'desc' }, take: 30 }).catch(() => []);
      if (!rows.length) return { title: 'Aucun tag', description: 'Crée le premier avec /tag nom contenu.' };
      return { title: rows.length + ' tags', description: rows.map((r) => '#' + r.name + ' (' + r.uses + ')').join(', ') };
    },
  },
  {
    name: 'giveaway',
    alias: ['tirage'],
    category: CAT.admin,
    description: 'Lance un tirage au sort avec une durée.',
    permission: PermissionFlagsBits.ManageGuild,
    options: [{ name: 'duree', description: 'ex : 10m, 2h, 3j', type: 'string', required: true }, { name: 'prix', description: 'Ce qui est à gagner', type: 'string', required: true }, { name: 'gagnants', description: 'Nombre de gagnants', type: 'integer' }],
    run: async (ctx) => {
      if (!ctx.guild) return boundedNotice('Serveur uniquement', 'Lance un tirage depuis un serveur.');
      const duration = parseGiveawayDuration(ctx.args[0] || '10m');
      if (!duration.ok) return boundedNotice('Duree invalide', duration.description);
      const rawArgs = ctx.args.slice(1);
      const hasWinnerArg = rawArgs.length > 1 && /^\d+$/.test(rawArgs[rawArgs.length - 1] ?? '');
      const prizeParts = hasWinnerArg ? rawArgs.slice(0, -1) : rawArgs;
      const prize = clipActionText(prizeParts.join(' ') || 'Un prix', 180) || 'Un prix';
      const winners = normalizeGiveawayWinners(hasWinnerArg ? rawArgs[rawArgs.length - 1] : 1);
      const endsAt = new Date(Date.now() + duration.ms);
      const channel = ctx.guild.channels.cache.get(ctx.channelId) as { send?: (payload: unknown) => Promise<{ id?: string; react?: (emoji: string) => Promise<unknown>; delete?: () => Promise<unknown> }> } | undefined;
      if (!channel || typeof channel.send !== 'function') return failureEmbed('Salon introuvable', { code: 10003 }, { action: 'Lancer un tirage' });
      const sent = await attemptDiscordAction(() => channel.send!({ embeds: [toEmbed(buildGiveawayEmbed(prize, endsAt, winners))] }));
      if (!sent.ok) return failureEmbed('Envoi impossible', sent.error, { action: 'Publier le tirage' });
      const msg = sent.value;
      if (!msg || typeof msg.react !== 'function') return failureEmbed('Tirage non lance', { code: 50035 }, { action: 'Ajouter la reaction du tirage' });
      if (!msg.id) {
        if (typeof msg.delete === 'function') await attemptDiscordAction(() => msg.delete!());
        return failureEmbed('Tirage non enregistre', { code: 50035 }, { action: 'Enregistrer le tirage' });
      }
      const reacted = await attemptDiscordAction(() => msg.react!('🎉'));
      if (!reacted.ok) {
        if (typeof msg.delete === 'function') await attemptDiscordAction(() => msg.delete!());
        return failureEmbed('Tirage non lance', reacted.error, { action: 'Ajouter la reaction du tirage' });
      }
      const saved = await attemptDiscordAction(() => prisma.giveaway.create({ data: { botId: ctx.botId, guildId: ctx.guild!.id, channelId: ctx.channelId, messageId: msg.id!, prize, hostId: ctx.member?.id ?? '', winners, endsAt } }));
      if (!saved.ok) {
        if (typeof msg.delete === 'function') await attemptDiscordAction(() => msg.delete!());
        return failureEmbed('Enregistrement du tirage impossible', saved.error, { action: 'Enregistrer le tirage' });
      }
      return {
        ...successEmbed('Tirage lance', prize + ' se termine dans ' + duration.label + '.', [
          { name: 'Prix', value: prize, inline: true },
          { name: 'Duree', value: duration.label, inline: true },
          { name: 'Gagnants', value: String(winners), inline: true },
        ]),
        footer: 'n0mit GestionBot -Ext · tirages',
      };
    },
  },
  {
    name: 'autorole',
    alias: ['autoroles'],
    category: CAT.admin,
    description: 'Attribue automatiquement un rôle aux nouveaux membres.',
    permission: PermissionFlagsBits.ManageGuild,
    options: [{ name: 'role', description: 'Rôle automatique, ou aucun pour désactiver', type: 'role' }],
    run: async (ctx, target) => {
      if (!ctx.guild) return { title: 'Serveur uniquement' };
      const key = (target?.role || ctx.args.join(' ') || '').toLowerCase();
      if (!key || key === 'aucun' || key === 'non') {
        await prisma.guildConfig.update({ where: { botId_guildId: { botId: ctx.botId, guildId: ctx.guild.id } }, data: { autoRoleId: null } }).catch(() => {});
        return { title: 'Autorole désactivé' };
      }
      const role = ctx.guild.roles.cache.find((r) => r.name.toLowerCase() === key || r.id === key);
      if (!role) return { title: 'Rôle introuvable', description: 'Vérifie le nom exact du rôle.' };
      await prisma.guildConfig.update({ where: { botId_guildId: { botId: ctx.botId, guildId: ctx.guild.id } }, data: { autoRoleId: role.id } }).catch(() => {});
      return { title: 'Autorole actif', description: 'Chaque nouveau membre recevra ' + role.name + '.' };
    },
  },
  {
    name: 'bienvenue',
    alias: ['welcome'],
    category: CAT.admin,
    description: 'Règle le texte de bienvenue. Variables : {membre} et {serveur}.',
    permission: PermissionFlagsBits.ManageGuild,
    options: [{ name: 'texte', description: 'Texte de bienvenue, vide pour le message par défaut', type: 'string' }],
    run: async (ctx, target) => {
      if (!ctx.guild) return { title: 'Serveur uniquement' };
      const texte = (target?.value || ctx.args.join(' ') || '').slice(0, 500);
      await prisma.guildConfig.update({ where: { botId_guildId: { botId: ctx.botId, guildId: ctx.guild.id } }, data: { welcomeText: texte || null } }).catch(() => {});
      return { title: 'Bienvenue enregistrée', description: texte || 'Message par défaut rétabli.' };
    },
  },
  {
    name: 'automod',
    alias: ['modauto'],
    category: CAT.admin,
    description: 'Active ou coupe la modération automatique : invitations et spam.',
    permission: PermissionFlagsBits.ManageGuild,
    options: [{ name: 'etat', description: 'oui ou non', type: 'string', required: true }],
    run: async (ctx, target) => {
      if (!ctx.guild) return { title: 'Serveur uniquement', description: 'Réglage disponible seulement dans un serveur.' };
      const v = (target?.value || ctx.args[0] || '').toLowerCase();
      const on = v === 'oui' || v === 'on' || v === 'activer' || v === 'true';
      await prisma.guildConfig.update({ where: { botId_guildId: { botId: ctx.botId, guildId: ctx.guild.id } }, data: { automod: on } }).catch(() => {});
      return {
        title: 'Automod ' + (on ? 'activé' : 'désactivé'),
        description: on ? 'Les invitations Discord et le spam seront supprimés automatiquement.' : 'Aucune suppression automatique.',
        fields: [
          { name: 'État', value: on ? '🟢 Activé' : '🔴 Désactivé', inline: true },
          { name: 'Filtres', value: 'Invitations et spam', inline: true },
        ],
        footer: 'n0mit GestionBot -Ext · automod',
      };
    },
  },
  {
    name: 'extensions',
    category: CAT.owner,
    description: 'Panneau manager : état, activation et isolement des extensions.',
    permission: PermissionFlagsBits.ManageGuild,
    run: async (ctx) => {
      const entries = EXTENSION_RUNTIME.snapshot(ctx.extensionScope);
      const installed = entries.filter((entry) => entry.status === 'installed_default');
      const active = installed.filter((entry) => entry.active);
      return {
        title: 'Extensions',
        description: 'Le panneau manager détaille la santé et permet d’activer, désactiver ou isoler une extension sans interrompre le bot.',
        fields: [
          { name: 'Installées', value: active.length + ' active(s) sur ' + installed.length, inline: true },
          { name: 'Bientôt disponible', value: String(entries.filter((entry) => entry.status === 'coming_soon').length), inline: true },
          { name: 'Invalide', value: String(entries.filter((entry) => entry.status === 'invalid').length), inline: true },
        ],
      };
    },
  },
  {
    name: 'faq-auto',
    category: CAT.util,
    description: 'Répond automatiquement aux questions fréquentes.',
    options: [{ name: 'question', description: 'Question à rechercher dans la FAQ', type: 'string', required: true }],
    run: async (ctx) => {
      const query = ctx.args.join(' ').trim();
      const result = await EXTENSION_RUNTIME.runExtension<FaqAutoAnswer>(FAQ_AUTO_EXTENSION_ID, query, ctx.extensionScope);
      if (!result.ok) {
        if (result.status === 'disabled') return { title: 'Extension désactivée', description: 'Cette extension est désactivée par le manager.' };
        return { title: 'Extension momentanément indisponible', description: 'Cette extension a rencontré une erreur isolée. Le bot continue de fonctionner.' };
      }
      const answer = result.value;
      return {
        title: answer.matched ? 'FAQ automatique' : 'FAQ automatique · aucune correspondance',
        description: answer.answer,
        ...(answer.question ? { footer: 'Question reconnue : ' + answer.question } : {}),
        ...(answer.suggestions?.length ? { fields: [{ name: 'Suggestions', value: answer.suggestions.map((question) => '• ' + question).join('\n'), inline: false }] } : {}),
      };
    },
  },
  {
    name: 'veille-statuts',
    category: CAT.util,
    description: 'Surveille l’état des services et résume les incidents.',
    options: [{ name: 'etat', description: 'Contrôles service=statut, ex. bot=ok render=ok', type: 'string', required: true }],
    run: async (ctx) => {
      if (!EXTENSION_RUNTIME.isInstalled(VEILLE_STATUTS_EXTENSION_ID, ctx.extensionScope)) {
        const installed = EXTENSION_RUNTIME.install(ctx.plan, VEILLE_STATUTS_EXTENSION_ID, ctx.extensionScope);
        if (installed.ok) await EXTENSION_RUNTIME.flush();
        if (!installed.ok) {
          if (installed.code === 'quota') {
            return { title: 'Quota d’extensions atteint', description: 'Le plan gratuit autorise une seule extension comptabilisée. Passe en Premium pour installer d’autres extensions.' };
          }
          return { title: 'Extension momentanément indisponible', description: 'Cette extension n’a pas pu être installée. Le bot continue de fonctionner.' };
        }
      }
      const result = await EXTENSION_RUNTIME.runExtension<VeilleStatutsAnswer>(VEILLE_STATUTS_EXTENSION_ID, ctx.args.join(' ').trim(), ctx.extensionScope);
      if (!result.ok) {
        if (result.status === 'disabled') return { title: 'Extension désactivée', description: 'Cette extension est désactivée par le manager.' };
        return { title: 'Extension momentanément indisponible', description: 'Cette extension a rencontré une erreur isolée. Le bot continue de fonctionner.' };
      }
      const report = result.value;
      return {
        title: 'Veille des statuts · ' + report.label,
        description: report.summary,
        ...(report.issues.length ? { fields: [{ name: 'Points d’attention', value: report.issues.map((issue) => '• ' + issue).join('\n'), inline: false }] } : {}),
        footer: report.checks.length ? report.checks.length + ' service(s) contrôlé(s)' : 'Aucun contrôle fourni',
      };
    },
  },
  ...PACKS,
  ...EXTENSION_COMMANDS,

  {
    name: 'config',
    alias: ['paramètres', 'settings', 'réglages'],
    category: CAT.admin,
    description: 'Ouvre le menu de configuration du serveur.',
    permission: PermissionFlagsBits.ManageGuild,
    run: async (ctx) => buildConfigNoticeEmbed(ctx.prefix),
  },

  {
    name: 'responsable',
    alias: ['owner'],
    category: CAT.admin,
    description: 'Affiche qui doit valider la configuration du serveur.',
    run: async (ctx) => {
      if (!ctx.guild) return boundedNotice('Serveur uniquement', 'Cette commande ne fonctionne que dans un serveur.');
      const guild = ctx.guild;
      const ownerAttempt = await attemptDiscordAction(() => guild.members.fetch(guild.ownerId));
      const member = ownerAttempt.ok ? ownerAttempt.value : null;
      const rowAttempt = await attemptDiscordAction(() => prisma.moduleSettings.findUnique({ where: { guildId_moduleId: { guildId: '__owner__', moduleId: ctx.botId } } }));
      if (!rowAttempt.ok) return storageFailureEmbed('Responsable indisponible', 'La configuration du proprietaire du bot n a pas pu etre lue. Reessaie dans un instant.');
      const value = rowAttempt.value ? ((rowAttempt.value.settings ?? {}) as any) : null;
      const botOwnerId = value && typeof value.discordId === 'string' ? value.discordId : null;
      return buildResponsibleEmbed({
        guildOwnerId: String(guild.ownerId),
        guildOwnerTag: member?.user?.tag ?? null,
        botOwnerId,
        botOwnerTag: value && typeof value.tag === 'string' ? value.tag : null,
        memberId: ctx.member?.id ?? null,
        prefix: ctx.prefix,
        botName: ctx.botName,
        ownerLookupFailed: !ownerAttempt.ok,
      });
    },
  },
  {
    name: 'modpanel',
    alias: ['sanctions', 'modération'],
    category: CAT.mod,
    description: 'Ouvre le panneau de sanctions rapides.',
    permission: PermissionFlagsBits.ModerateMembers,
    run: async (ctx) => successEmbed('Modération', 'Utilise le panneau interactif : /modpanel ou !modpanel.', [
      { name: 'Actions disponibles', value: 'Bannir · Expulser · Timeout 10 min · Avertir', inline: false },
      { name: 'Permissions', value: 'Modérer les membres requis.', inline: true },
      { name: 'Suivi', value: 'Chaque action réussie est enregistrée dans le dossier du membre.', inline: false },
    ]),
  },
  {
    name: 'base64',
    category: CAT.util,
    description: 'Encode un texte en base64.',
    options: [{ name: 'texte', description: 'Texte a encoder', type: 'string', required: true }],
    run: async (ctx, target) => {
      const text = target?.value || ctx.args.join(' ');
      if (!text) return { title: 'Texte manquant' };
      const out = Buffer.from(text, 'utf8').toString('base64');
      return { title: 'Base64', description: out.slice(0, 1800) };
    },
  },
  {
    name: 'unbase64',
    alias: ['debase64'],
    category: CAT.util,
    description: 'Décode un texte base64.',
    options: [{ name: 'texte', description: 'Texte encodé', type: 'string', required: true }],
    run: async (ctx, target) => {
      const text = (target?.value || ctx.args.join(' ')).trim();
      if (!text) return { title: 'Texte manquant' };
      const out = Buffer.from(text, 'base64').toString('utf8');
      if (!out || out.indexOf('\uFFFD') >= 0) return { title: 'Base64 invalide' };
      return { title: 'Texte décodé', description: out.slice(0, 1800) };
    },
  },
  {
    name: 'sha256',
    alias: ['hash'],
    category: CAT.util,
    description: 'Empreinte SHA-256 d’un texte.',
    options: [{ name: 'texte', description: 'Texte à hacher', type: 'string', required: true }],
    run: async (ctx, target) => {
      const text = target?.value || ctx.args.join(' ');
      if (!text) return { title: 'Texte manquant' };
      const out = createHash('sha256').update(text, 'utf8').digest('hex');
      return { title: 'SHA-256', description: out };
    },
  },
  {
    name: 'timestamp',
    alias: ['horodatage'],
    category: CAT.util,
    description: 'Convertit une date ou un horodatage.',
    options: [{ name: 'texte', description: 'Date lisible ou nombre epoch', type: 'string', required: true }],
    run: async (ctx, target) => {
      const raw = (target?.value || ctx.args.join(' ')).trim();
      if (!raw) return { title: 'Valeur manquante' };
      const ms = /^[0-9]{9,13}$/.test(raw) ? (raw.length <= 10 ? Number(raw) * 1000 : Number(raw)) : Date.parse(raw);
      if (!Number.isFinite(ms) || ms <= 0) return { title: 'Date non reconnue', description: 'Exemple : 2026-12-25 18:00 ou 1798000000' };
      const sec = Math.floor(ms / 1000);
      return {
        title: 'Horodatage',
        fields: [
          { name: 'Discord', value: '<t:' + sec + ':F> (<t:' + sec + ':R>)' },
          { name: 'Epoch', value: String(sec) },
          { name: 'ISO', value: new Date(ms).toISOString() },
        ],
      };
    },
  },
  {
    name: 'renommer',
    alias: ['nick', 'surnom', 'pseudo'],
    category: CAT.util,
    permission: PermissionFlagsBits.ManageNicknames,
    description: 'Change le surnom d’un membre.',
    options: [
      { name: 'membre', description: 'Membre visé', type: 'member', required: true },
      { name: 'nom', description: 'Nouveau surnom', type: 'string', required: true },
    ],
    run: async (ctx, target) => {
      const m = target?.member;
      const nom = (target?.value || '').trim().slice(0, 32);
      if (!m) return { title: 'Membre introuvable' };
      if (!nom) return { title: 'Nom manquant' };
      try {
        await m.setNickname(nom);
        return { title: 'Surnom changé', description: m.user.tag + ' est maintenant ' + nom + '.' };
      } catch {
        return { title: 'Impossible', description: 'Le bot doit avoir Gérer les pseudonymes et un rôle supérieur.' };
      }
    },
  },
  {
    name: 'temprole',
    alias: ['roletemp', 'roletemporaire', 'role-temporaire'],
    category: CAT.admin,
    permission: PermissionFlagsBits.ManageRoles,
    description: 'Donne un rôle pendant une durée limitée, retiré automatiquement.',
    options: [
      { name: 'membre', description: 'Membre visé', type: 'member', required: true },
      { name: 'role', description: 'Rôle à donner', type: 'role', required: true },
      { name: 'minutes', description: 'Durée en minutes', type: 'integer', required: true },
      { name: 'raison', description: 'Raison', type: 'string' },
    ],
    run: async (ctx, target) => {
      const m = target?.member;
      if (!m || !ctx.guild) return { title: 'Membre introuvable' };
      const rawRole: any = target?.role ?? ctx.args[1] ?? '';
      const needle = String(typeof rawRole === 'object' && rawRole ? rawRole.id : rawRole).trim();
      const role = ctx.guild.roles.cache.find((r) => r.id === needle || r.name.toLowerCase() === needle.toLowerCase());
      if (!role) return { title: 'Rôle introuvable', description: 'Donne le nom exact ou la mention du rôle.' };
      const minutes = Math.min(Math.max(Number(target?.number ?? ctx.args[2] ?? 60) || 60, 1), 525600);
      const raison = (target?.value || ctx.args.slice(3).join(' ')) || 'Rôle temporaire';
      try {
        await m.roles.add(role, raison);
      } catch {
        return { title: 'Impossible', description: 'Le rôle du bot doit être au-dessus de ' + role.name + '.' };
      }
      const expiresAt = Date.now() + minutes * 60000;
      await addTempRole(ctx.botId, { guildId: ctx.guild.id, userId: m.id, roleId: role.id, expiresAt, reason: raison }).catch(() => 0);
      return {
        title: 'Rôle temporaire attribué',
        description: role.name + ' pour ' + m.user.tag + '.',
        fields: [
          { name: 'Durée', value: minutes + ' minutes' },
          { name: 'Fin', value: '<t:' + Math.floor(expiresAt / 1000) + ':F>' },
        ],
      };
    },
  },
  {
    name: 'rolemenu',
    alias: ['rolesmenu', 'menu-rôle'],
    category: CAT.admin,
    description: 'Publie un menu de rôles à réaction dans le salon.',
    permission: PermissionFlagsBits.ManageRoles,
    run: async () => ({ title: 'Menu de rôles', description: 'Utilise /rolemenu pour publier le menu dans ce salon.' }),
  },
  {
    name: 'raid',
    alias: ['anti-raid', 'antiraid-statut'],
    category: CAT.admin,
    description: "Affiche l'état de la protection AntiRaid du serveur.",
    permission: PermissionFlagsBits.ManageGuild,
    run: async (ctx) => {
      if (!ctx.guild) return { title: 'AntiRaid', description: 'Commande réservée à un serveur.' };
      const row = await prisma.moduleSettings
        .findUnique({ where: { guildId_moduleId: { guildId: ctx.guild.id, moduleId: ctx.botId + ':antiraid' } } })
        .catch(() => null);
      const s = (row?.settings ?? {}) as Record<string, unknown>;
      const enabled = s.enabled === true;
      const seuil = typeof s.joinsPerMinute === 'number' ? s.joinsPerMinute : 8;
      const action = typeof s.action === 'string' ? s.action : 'alert';
      const labels: Record<string, string> = { alert: 'alerte seule', quarantine: 'quarantaine', timeout: 'exclusion temporaire', kick: 'expulsion' };
      const nuke = s.nukeEnabled === true;
      const limite = typeof s.nukeLimit === 'number' ? s.nukeLimit : 3;
      return {
        title: 'AntiRaid',
        description: enabled ? 'Protection contre les raids activée.' : 'Protection contre les raids désactivée.',
        fields: [
          { name: 'Détection de raid', value: enabled ? seuil + ' arrivées par minute' : 'désactivée', inline: true },
          { name: 'Réaction', value: labels[action] ?? action, inline: true },
          { name: 'Anti-saccage', value: nuke ? 'activé, seuil ' + limite + ' par minute' : 'désactivé', inline: true },
          { name: 'Réglage complet', value: 'Utilise /antiraid statut pour la configuration détaillée.' },
        ],
      };
    },
  },
];

const LOG_GUIDE_COMMANDS = new Set(['guide-logs', 'aide-logs']);

for (const extra of EXTRA_PACKS) {
  if (COMMANDS.some((c) => c.name === extra.name || (c.alias ?? []).includes(extra.name))) continue;
  if (LOG_GUIDE_COMMANDS.has(extra.name)) {
    COMMANDS.push({
      ...extra,
      run: async (ctx) => {
        if (!ctx.guild) return { title: 'Journalisation', description: 'Commande réservée à un serveur.' };
        const guildId = ctx.guild.id;
        const [cfg, flagsRow] = await Promise.all([
          prisma.guildConfig.findUnique({ where: { botId_guildId: { botId: ctx.botId, guildId } } }).catch(() => null),
          prisma.moduleSettings.findUnique({ where: { guildId_moduleId: { guildId, moduleId: ctx.botId + ':journalfl' } } }).catch(() => null),
        ]);
        const logFlags = activeFlagsFromSettings(flagsRow?.settings);
        return {
          ...formatLogGuide({ logChannelId: cfg?.logChannelId ?? null, flags: logFlags }),
          v2Text: buildLogGuideV2Text({ logChannelId: cfg?.logChannelId ?? null, flags: logFlags }),
        };
      },
    });
    continue;
  }
  COMMANDS.push(extra);
}

export const REGISTRY = new CommandRegistry().register(COMMANDS);
const PAYLOADS = REGISTRY.slashPayloads();
export const SLASH_JSON = [...PAYLOADS.global, ...PAYLOADS.perGuild];

const FR_WORDS: Array<[RegExp, string]> = [
  [/\bparametres\b/gi, 'paramètres'], [/\bparametre\b/gi, 'paramètre'],
  [/\bproprietaire\b/gi, 'propriétaire'], [/\bsecurite\b/gi, 'sécurité'],
  [/\breglages\b/gi, 'réglages'], [/\breglage\b/gi, 'réglage'],
  [/\bmoderation\b/gi, 'modération'], [/\bactivite\b/gi, 'activité'],
  [/\bpredefinis\b/gi, 'prédéfinis'], [/\bpredefinie\b/gi, 'prédéfinie'], [/\bpredefini\b/gi, 'prédéfini'],
  [/\bsysteme\b/gi, 'système'], [/\breussie\b/gi, 'réussie'], [/\breussi\b/gi, 'réussi'],
  [/\bechec\b/gi, 'échec'], [/\bequipes\b/gi, 'équipes'], [/\bequipe\b/gi, 'équipe'],
  [/\begalite\b/gi, 'égalité'], [/\breponse\b/gi, 'réponse'], [/\bduree\b/gi, 'durée'],
  [/\bdeja\b/gi, 'déjà'], [/\bapres\b/gi, 'après'], [/\bmeme\b/gi, 'même'], [/\bvoila\b/gi, 'voilà'],
  [/\btres\b/gi, 'très'], [/\betre\b/gi, 'être'], [/\bresultat\b/gi, 'résultat'], [/\bresultats\b/gi, 'résultats'],
  [/\boperation\b/gi, 'opération'], [/\boperations\b/gi, 'opérations'], [/\breaction\b/gi, 'réaction'], [/\breactions\b/gi, 'réactions'],
  [/\bdefaut\b/gi, 'défaut'], [/\bnumero\b/gi, 'numéro'], [/\bnumerique\b/gi, 'numérique'],
  [/\bcategorie\b/gi, 'catégorie'], [/\bcategories\b/gi, 'catégories'], [/\bcaractere\b/gi, 'caractère'], [/\bcaracteres\b/gi, 'caractères'],
  [/\bderniere\b/gi, 'dernière'], [/\bprecedent\b/gi, 'précédent'], [/\bprecedente\b/gi, 'précédente'],
  [/\bcle\b/gi, 'clé'], [/\bdonnees\b/gi, 'données'], [/\bdonnee\b/gi, 'donnée'],
  [/\bdesactivee\b/gi, 'désactivée'], [/\bdesactive\b/gi, 'désactivé'],
  [/\bdesactivees\b/gi, 'désactivées'], [/\bdesactives\b/gi, 'désactivés'],
  [/\bcreee\b/gi, 'créée'], [/\bcree\b/gi, 'créé'], [/\benregistree\b/gi, 'enregistrée'], [/\benvoyee\b/gi, 'envoyée'], [/\benvoye\b/gi, 'envoyé'],
  [/\bpret\b/gi, 'prêt'], [/\bprete\b/gi, 'prête'], [/\bprets\b/gi, 'prêts'], [/\bpretes\b/gi, 'prêtes'],
  [/\betait\b/gi, 'était'], [/\betaient\b/gi, 'étaient'], [/\betais\b/gi, 'étais'], [/\betes\b/gi, 'êtes'],
  [/\barriere\b/gi, 'arrière'], [/\breussir\b/gi, 'réussir'], [/\breussite\b/gi, 'réussite'], [/\bcoeur\b/gi, 'cœur'],
  [/\bmise a jour\b/gi, 'mise à jour'], [/\ba jour\b/gi, 'à jour'], [/\bdes que\b/gi, 'dès que'], [/\bdes maintenant\b/gi, 'dès maintenant'],
  [/\bmembre trouve\b/gi, 'membre trouvé'], [/\bmembres trouves\b/gi, 'membres trouvés'], [/\baucun membre trouve\b/gi, 'aucun membre trouvé'],
  [/\bmessage envoye\b/gi, 'message envoyé'], [/\bembed envoye\b/gi, 'embed envoyé'], [/\bsondage lance\b/gi, 'sondage lancé'], [/\btirage lance\b/gi, 'tirage lancé'],
  [/mètrès/g, 'mètres'], [/kilomètres/g, 'kilomètres'], [/\bcarres\b/gi, 'carrés'], [/\bcarre\b/gi, 'carré'],
  [/\bsucces\b/gi, 'succès'], [/\bchargees\b/gi, 'chargées'], [/\bchargee\b/gi, 'chargée'], [/\bRole\b/g, 'Rôle'], [/\bRoles\b/g, 'Rôles'], [/\bPrefixe\b/g, 'Préfixe'],
  [/\bDuree\b/g, 'Durée'], [/\bEtat\b/g, 'État'],
  [/\bpeut-etre\b/gi, 'peut-être'], [/Lance deux des/g, 'Lance deux dés'], [/Deux des/g, 'Deux dés'],
];

/** Nettoie un texte affiché : accents français, espaces, ponctuation, sans écraser les retours à la ligne. */
export function polishFr(text: string): string {
  let t = String(text ?? '').replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').split('\n').map((line) => line.trim()).join('\n').trim();
  t = t
    .replace(/\b([cdjlmnst]) (?=[aeiouyàâäéèêëîïôöûüù])/giu, '$1’')
    .replace(/\bqu (?=[aeiouyàâäéèêëîïôöûüù])/giu, 'qu’')
    .replace(/(\p{L})'(\p{L})/gu, '$1’$2');
  for (const [re, rep] of FR_WORDS) t = t.replace(re, (m) => (m.charAt(0) === m.charAt(0).toUpperCase() && m.charAt(0) !== m.charAt(0).toLowerCase() ? rep.charAt(0).toUpperCase() + rep.slice(1) : rep));
  return t.replace(/\.\.\.$/, '…');
}

/** Met une majuscule initiale à un titre ou un nom de champ, sans toucher aux sigles. */
export function capFirst(text: string): string {
  let t = polishFr(text).replace(/:$/, '');
  if (!t) return t;
  t = t.charAt(0).toUpperCase() + t.slice(1);
  for (const [re, rep] of FR_WORDS) t = t.replace(re, (m) => (m.charAt(0) === m.charAt(0).toUpperCase() && m.charAt(0) !== m.charAt(0).toLowerCase() ? rep.charAt(0).toUpperCase() + rep.slice(1) : rep));
  return t;
}

export function toEmbed(spec: EmbedSpec, color?: number, domain?: string): EmbedBuilder {
  const scope = resolveEmbedDomain(domain ?? spec.domain ?? spec.title + ' ' + (spec.description ?? ''));
  const tone = spec.tone ?? inferTone(spec.title + ' ' + (spec.description ?? ''));
  const charted = scope !== 'general';
  const title = charted ? embedCharterTitle(scope, capFirst(spec.title)) : capFirst(spec.title);
  const palette = charted ? embedCharterColor(scope) : uxColor(tone);
  const e = new EmbedBuilder().setColor(color ?? palette).setTitle(title).setTimestamp();
  if (spec.description) e.setDescription(polishFr(spec.description));
  if (spec.fields?.length) e.addFields(spec.fields.map((f) => ({ name: capFirst(f.name), value: f.value ? polishFr(f.value) : '-', inline: Boolean(f.inline) })));
  if (spec.footer) e.setFooter({ text: polishFr(spec.footer) });
  return e;
}

export function findCommand(name: string): Command | undefined {
  return REGISTRY.get(name);
}

export type { ChatInputCommandInteraction, Message };
