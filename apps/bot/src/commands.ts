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
import { CommandRegistry } from './registry';
import { loadExtensions } from './extensions';
import { EXTRA_PACKS } from './packs3';
import { addTempRole } from './temproles';

export interface EmbedSpec {
  title: string;
  description?: string;
  footer?: string;
  fields?: Array<{ name: string; value: string; inline?: boolean }>;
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
}

export interface CmdOption {
  name: string;
  description: string;
  type: 'string' | 'user' | 'member' | 'role' | 'integer';
  required?: boolean;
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
console.log(JSON.stringify({ scope: 'bot', msg: 'Extensions chargees', dir: EXTENSIONS.dir, count: EXTENSIONS.extensions.length, commandes: EXTENSIONS.commands.length, details: EXTENSIONS.extensions.map((e) => ({ id: e.id, commands: e.commands, probleme: e.error ?? null })) }));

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
    run: async (ctx) => ({ title: 'Pong', description: 'Latence : ' + ctx.pingMs + ' ms' }),
  },
  {
    name: 'infos',
    category: CAT.util,
    description: 'Informations sur le bot, sa version et sa licence.',
    run: async (ctx) => ({
      title: ctx.botName,
      fields: [
        { name: 'Serveurs', value: String(ctx.guildCount), inline: true },
        { name: 'En ligne depuis', value: Math.floor(ctx.uptimeSec / 60) + ' min', inline: true },
        { name: 'Plan', value: ctx.plan, inline: true },
        { name: 'Licence', value: '\u0060' + ctx.licence + '\u0060', inline: false },
      ],
    }),
  },
  {
    name: 'serveur',
    alias: ['serverinfo', 'serveurinfo'],
    category: CAT.util,
    description: 'Informations sur le serveur ou se trouve le bot.',
    run: async (ctx) => {
      if (!ctx.guild) return { title: 'Serveur', description: 'Commande utilisable seulement dans un serveur.' };
      const g = ctx.guild;
      return {
        title: g.name,
        fields: [
          { name: 'Membres', value: String(g.memberCount), inline: true },
          { name: 'Salons', value: String(g.channels.cache.size), inline: true },
          { name: 'Roles', value: String(g.roles.cache.size), inline: true },
          { name: 'Proprietaire', value: '<@' + g.ownerId + '>', inline: true },
          { name: 'Cree le', value: g.createdAt.toLocaleDateString('fr-FR'), inline: true },
        ],
      };
    },
  },
  {
    name: 'utilisateur',
    alias: ['userinfo', 'qui'],
    category: CAT.util,
    description: 'Fiche d un membre.',
    options: [{ name: 'membre', description: 'Membre a afficher', type: 'member' }],
    run: async (ctx, t) => {
      const m = t?.member ?? ctx.member;
      if (!m) return { title: 'Utilisateur', description: 'Aucun membre trouve.' };
      return {
        title: m.user.tag,
        fields: [
          { name: 'Identifiant', value: m.id, inline: true },
          { name: 'Arrive le', value: m.joinedAt ? m.joinedAt.toLocaleDateString('fr-FR') : 'inconnu', inline: true },
          { name: 'Compte cree le', value: m.user.createdAt.toLocaleDateString('fr-FR'), inline: true },
          { name: 'Roles', value: m.roles.cache.filter((r) => r.name !== '@everyone').map((r) => r.name).join(', ') || 'aucun' },
        ],
      };
    },
  },
  {
    name: 'clean',
    category: CAT.mod,
    description: 'Supprime les derniers messages du salon.',
    permission: PermissionFlagsBits.ManageMessages,
    options: [{ name: 'nombre', description: 'Nombre de messages (1 a 100)', type: 'integer', required: true }],
    // Avant : affichait « demande enregistrée » sans rien supprimer. On délègue à purge, qui supprime réellement.
    run: async (ctx, t) => {
      const purge = COMMANDS.find((c) => c.name === 'purge');
      return purge ? purge.run(ctx, t) : { title: 'Nettoyage', description: 'Commande purge introuvable.' };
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
        return { title: 'Rôle ajoute', description: role.name + ' ajoute a ' + m.user.tag };
      } catch (err) {
        return { title: 'Rôle', description: 'Impossible : ' + String(err).slice(0, 150) };
      }
    },
  },
  {
    name: 'prefixe',
    alias: ['prefix', 'setprefix'],
    category: CAT.admin,
    description: 'Change le prefixe des commandes sur ce serveur.',
    permission: PermissionFlagsBits.ManageGuild,
    options: [{ name: 'prefixe', description: 'Nouveau prefixe, par exemple ! ou .', type: 'string', required: true }],
    run: async (ctx, t) => {
      const p = String(t?.value ?? ctx.args[0] ?? '').trim();
      if (!p || p.length > 3) return { title: 'Prefixe', description: 'Choisis un prefixe de 1 a 3 caractères.' };
      return { title: 'Prefixe', description: 'Nouveau prefixe : ' + p, fields: [{ name: 'astuce', value: 'Les commandes slash restent disponibles.' }] };
    },
  },
  {
    name: 'licence',
    category: CAT.admin,
    description: 'Affiche la licence du bot et son plan.',
    run: async (ctx) => ({
      title: 'Licence',
      fields: [
        { name: 'Cle', value: '\u0060' + ctx.licence + '\u0060' },
        { name: 'Plan', value: ctx.plan },
        { name: 'Passer en premium', value: 'Depuis le tableau de bord, panneau du bot.' },
      ],
    }),
  },
  {
    name: 'annonce',
    alias: ['broadcast'],
    category: CAT.admin,
    description: 'Envoie une annonce dans le salon courant.',
    permission: PermissionFlagsBits.ManageGuild,
    options: [{ name: 'texte', description: 'Texte de l annonce', type: 'string', required: true }],
    run: async (ctx, t) => {
      const txt = String(t?.value ?? ctx.args.join(' ')).trim();
      if (!txt) return { title: 'Annonce', description: 'Texte vide.' };
      return { title: 'Annonce', description: txt };
    },
  },
  {
    name: 'pileouface',
    category: CAT.fun,
    description: 'Pile ou face.',
    run: async () => ({ title: 'Pile ou face', description: Math.random() < 0.5 ? 'Pile' : 'Face' }),
  },
  {
    name: 'de',
    category: CAT.fun,
    description: 'Lance un de a six faces.',
    run: async () => ({ title: 'De', description: 'Resultat : ' + (1 + Math.floor(Math.random() * 6)) }),
  },
  {
    name: 'stats',
    category: CAT.owner,
    description: 'Statistiques du service et de la licence.',
    owner: true,
    run: async (ctx) => ({
      title: 'Statistiques',
      fields: [
        { name: 'Serveurs', value: String(ctx.guildCount), inline: true },
        { name: 'Latence', value: ctx.pingMs + ' ms', inline: true },
        { name: 'Plan', value: ctx.plan, inline: true },
      ],
    }),
  },

  {
    name: 'ban',
    alias: ['bannir'],
    category: CAT.mod,
    description: 'Bannit un membre du serveur.',
    permission: PermissionFlagsBits.BanMembers,
    options: [
      { name: 'membre', description: 'Membre a bannir', type: 'member', required: true },
      { name: 'raison', description: 'Raison du bannissement', type: 'string' },
    ],
    run: async (ctx, target) => {
      if (!target?.member) return { title: 'Membre introuvable', description: 'Mentionne le membre a bannir.' };
      if (!target.member.bannable) return { title: 'Impossible', description: 'Ce membre a un rôle superieur au mien.' };
      const reason = target.value || 'aucune raison';
      await target.member.ban({ reason });
      if (ctx.guild) {
        await prisma.sanction.create({ data: { botId: ctx.botId, guildId: ctx.guild.id, userId: target.member.id, moderatorId: ctx.member?.id ?? 'inconnu', type: 'ban', reason } }).catch(() => {});
      }
      return { title: 'Membre banni', description: target.member.user.tag + ' - ' + reason };
    },
  },
  {
    name: 'kick',
    alias: ['expulser'],
    category: CAT.mod,
    description: 'Expulse un membre du serveur.',
    permission: PermissionFlagsBits.KickMembers,
    options: [
      { name: 'membre', description: 'Membre a expulser', type: 'member', required: true },
      { name: 'raison', description: 'Raison de l exclusion', type: 'string' },
    ],
    run: async (ctx, target) => {
      if (!target?.member) return { title: 'Membre introuvable', description: 'Mentionne le membre a expulser.' };
      if (!target.member.kickable) return { title: 'Impossible', description: 'Ce membre a un rôle superieur au mien.' };
      const reason = target.value || 'aucune raison';
      await target.member.kick(reason);
      if (ctx.guild) {
        await prisma.sanction.create({ data: { botId: ctx.botId, guildId: ctx.guild.id, userId: target.member.id, moderatorId: ctx.member?.id ?? 'inconnu', type: 'kick', reason } }).catch(() => {});
      }
      return { title: 'Membre expulse', description: target.member.user.tag + ' - ' + reason };
    },
  },
  {
    name: 'mute',
    alias: ['tempmute', 'timeout'],
    category: CAT.mod,
    description: 'Rend un membre muet pendant un nombre de minutes.',
    permission: PermissionFlagsBits.ModerateMembers,
    options: [
      { name: 'membre', description: 'Membre a rendre muet', type: 'member', required: true },
      { name: 'minutes', description: 'Duree en minutes', type: 'integer' },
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
    alias: ['warn'],
    category: CAT.mod,
    description: 'Ajoute un avertissement a un membre.',
    permission: PermissionFlagsBits.ModerateMembers,
    options: [
      { name: 'membre', description: 'Membre a avertir', type: 'member', required: true },
      { name: 'raison', description: 'Raison de l avertissement', type: 'string' },
    ],
    run: async (ctx, target) => {
      if (!target?.member || !ctx.guild) return { title: 'Membre introuvable', description: 'Mentionne le membre.' };
      const reason = target.value || 'aucune raison';
      await prisma.sanction.create({ data: { botId: ctx.botId, guildId: ctx.guild.id, userId: target.member.id, moderatorId: ctx.member?.id ?? 'inconnu', type: 'warn', reason } });
      const total = await prisma.sanction.count({ where: { guildId: ctx.guild.id, userId: target.member.id, type: 'warn' } });
      return { title: 'Avertissement enregistre', description: target.member.user.tag + ' - ' + reason, fields: [{ name: 'Total', value: String(total) + ' avertissement(s)' }] };
    },
  },
  {
    name: 'avertissements',
    alias: ['warns', 'warnings', 'casier', 'dossier', 'historique'],
    category: CAT.mod,
    description: 'Liste les avertissements d un membre.',
    permission: PermissionFlagsBits.ModerateMembers,
    options: [{ name: 'membre', description: 'Membre a consulter', type: 'member', required: true }],
    run: async (ctx, target) => {
      if (!target?.member || !ctx.guild) return { title: 'Membre introuvable', description: 'Mentionne le membre.' };
      const rows = await prisma.sanction.findMany({ where: { guildId: ctx.guild.id, userId: target.member.id }, orderBy: { createdAt: 'desc' }, take: 15 });
      return {
        title: 'Historique de ' + target.member.user.tag,
        description: rows.length ? rows.map((r) => r.type + ' - ' + r.reason + ' (' + r.createdAt.toLocaleDateString('fr-FR') + ')').join('\n') : 'Aucune sanction enregistree.',
      };
    },
  },
  {
    name: 'slowmode',
    alias: ['cooldown'],
    category: CAT.admin,
    description: 'Regle le mode lent du salon en secondes.',
    permission: PermissionFlagsBits.ManageChannels,
    options: [{ name: 'secondes', description: '0 pour desactiver', type: 'integer', required: true }],
    run: async (ctx, target) => {
      const sec = Math.min(Math.max(Number(target?.number ?? ctx.args[0] ?? 0) || 0, 0), 21600);
      const channel = ctx.guild?.channels.cache.get(ctx.channelId) ?? null;
      if (!channel || !('setRateLimitPerUser' in channel)) return { title: 'Salon introuvable', description: 'Utilise cette commande dans un salon textuel.' };
      await (channel as { setRateLimitPerUser: (n: number) => Promise<unknown> }).setRateLimitPerUser(sec);
      return { title: 'Mode lent regle', description: sec ? sec + ' secondes entre deux messages.' : 'Mode lent desactive.' };
    },
  },

  {
    name: 'unmute',
    alias: ['demute'],
    category: CAT.mod,
    description: 'Retire le mode muet (timeout) d un membre.',
    permission: PermissionFlagsBits.ModerateMembers,
    options: [{ name: 'membre', description: 'Membre a demute', type: 'member', required: true }],
    run: async (_ctx, target) => {
      const m = target?.member;
      if (!m) return { title: 'Membre introuvable', description: 'Mentionne un membre ou donne son identifiant.' };
      await m.timeout(null, 'Fin du mode muet');
      return { title: 'Mode muet retire', description: m.user.tag + ' peut de nouveau ecrire.' };
    },
  },
  {
    name: 'tempmute',
    category: CAT.mod,
    description: 'Rend un membre muet pendant un nombre de minutes.',
    permission: PermissionFlagsBits.ModerateMembers,
    options: [
      { name: 'membre', description: 'Membre vise', type: 'member', required: true },
      { name: 'minutes', description: 'Duree en minutes', type: 'integer', required: true },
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
    description: 'Leve le bannissement d un identifiant.',
    permission: PermissionFlagsBits.BanMembers,
    options: [{ name: 'identifiant', description: 'Identifiant Discord du membre', type: 'string', required: true }],
    run: async (ctx, target) => {
      const id = (target?.value || ctx.args[0] || '').replace(/[^0-9]/g, '');
      if (!id || !ctx.guild) return { title: 'Identifiant invalide', description: 'Donne l identifiant numerique du membre.' };
      const ban = await ctx.guild.bans.fetch(id).catch(() => null);
      if (!ban) return { title: 'Pas de bannissement', description: 'Cet identifiant n est pas banni de ce serveur.' };
      await ctx.guild.bans.remove(id, 'Debannissement');
      return { title: 'Bannissement leve', description: ban.user.tag + ' peut revenir.' };
    },
  },
  {
    name: 'banlist',
    category: CAT.mod,
    description: 'Liste les membres bannis du serveur.',
    permission: PermissionFlagsBits.BanMembers,
    run: async (ctx) => {
      if (!ctx.guild) return { title: 'Serveur seulement' };
      const bans = await ctx.guild.bans.fetch().catch(() => null);
      if (!bans) return { title: 'Liste indisponible', description: 'Vérifie la permission Bannir des membres.' };
      if (!bans.size) return { title: 'Aucun banni', description: 'La liste est vide.' };
      const lignes = [...bans.values()].slice(0, 25).map((b) => b.user.tag + ' - ' + (b.reason || 'sans raison'));
      return { title: bans.size + ' bannissement(s)', description: lignes.join('\n') + (bans.size > 25 ? '\n...' : '') };
    },
  },
  {
    name: 'purge',
    alias: ['clear'],
    category: CAT.mod,
    description: 'Supprime un nombre de messages dans le salon.',
    permission: PermissionFlagsBits.ManageMessages,
    options: [{ name: 'nombre', description: 'Entre 1 et 100', type: 'integer', required: true }],
    run: async (ctx, target) => {
      const n = Math.min(Math.max(Number(target?.number ?? ctx.args[0] ?? 10) || 10, 1), 100);
      const channel = ctx.guild?.channels.cache.get(ctx.channelId);
      if (!channel || !('bulkDelete' in channel)) return { title: 'Salon introuvable' };
      const removed = await (channel as { bulkDelete: (n: number, f?: boolean) => Promise<unknown> }).bulkDelete(n, true).catch(() => null);
      return { title: 'Messages supprimes', description: removed ? n + ' messages ont ete supprimes.' : 'Suppression impossible (messages de plus de 14 jours).' };
    },
  },
  {
    name: 'lock',
    category: CAT.mod,
    description: 'Empeche les membres d ecrire dans le salon.',
    permission: PermissionFlagsBits.ManageChannels,
    run: async (ctx) => {
      const channel = ctx.guild?.channels.cache.get(ctx.channelId);
      if (!channel || !('permissionOverwrites' in channel)) return { title: 'Salon introuvable' };
      await (channel as { permissionOverwrites: { edit: (id: string, o: unknown) => Promise<unknown> } }).permissionOverwrites.edit(ctx.guild!.id, { SendMessages: false }).catch(() => {});
      return { title: 'Salon verrouille', description: 'Seuls les moderateurs peuvent ecrire.' };
    },
  },
  {
    name: 'unlock',
    category: CAT.mod,
    description: 'Rouvre le salon a tous les membres.',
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
    alias: ['pic', 'pdp', 'pp'],
    category: CAT.util,
    description: 'Affiche l avatar d un membre.',
    options: [{ name: 'membre', description: 'Membre vise', type: 'member' }],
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
    options: [{ name: 'membre', description: 'Membre vise', type: 'member' }],
    run: async (ctx, target) => {
      const m = target?.member ?? ctx.member;
      const url = m?.user.bannerURL({ size: 1024 });
      return { title: 'Banniere de ' + (m?.user.tag ?? 'inconnu'), description: url ? '[Ouvrir en grand](' + url + ')' : 'Ce membre n a pas de bannière.' };
    },
  },
  {
    name: 'serveuricone',
    category: CAT.util,
    description: 'Affiche l icône du serveur.',
    run: async (ctx) => {
      const url = ctx.guild?.iconURL({ size: 1024 });
      return { title: 'Icone de ' + (ctx.guild?.name ?? 'serveur'), description: url ? '[Ouvrir en grand](' + url + ')' : 'Aucune icône.' };
    },
  },
  {
    name: 'roles',
    alias: ['liste-rôles'],
    category: CAT.util,
    description: 'Liste les rôles du serveur.',
    run: async (ctx) => {
      if (!ctx.guild) return { title: 'Serveur seulement' };
      const list = [...ctx.guild.roles.cache.values()].filter((r) => r.name !== '@everyone').sort((a, b) => b.position - a.position);
      return { title: list.length + ' rôles', description: list.slice(0, 40).map((r) => r.name + ' (' + r.members.size + ')').join(', ') };
    },
  },
  {
    name: 'roleinfo',
    category: CAT.util,
    description: 'Détails d un rôle par nom ou identifiant.',
    options: [{ name: 'role', description: 'Rôle vise', type: 'role', required: true }],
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
    description: 'Informations sur le salon courant ou un salon cite.',
    run: async (ctx) => {
      const channel = ctx.guild?.channels.cache.get(ctx.channelId);
      if (!channel) return { title: 'Salon introuvable' };
      return { title: '#' + channel.name, fields: [{ name: 'Identifiant', value: channel.id, inline: true }, { name: 'Type', value: String(channel.type), inline: true }, { name: 'Cree le', value: channel.createdAt ? channel.createdAt.toLocaleDateString('fr-FR') : '-', inline: true }] };
    },
  },
  {
    name: 'membres',
    category: CAT.util,
    description: 'Compte les membres, bots et membres presents.',
    run: async (ctx) => {
      if (!ctx.guild) return { title: 'Serveur seulement' };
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
      return { title: 'En ligne depuis', description: h + ' h ' + m + ' min ' + s + ' s', fields: [{ name: 'Ping', value: ctx.pingMs + ' ms', inline: true }, { name: 'Prefixe', value: ctx.prefix, inline: true }] };
    },
  },
  {
    name: 'invite',
    category: CAT.util,
    description: 'Lien pour ajouter ce bot sur un autre serveur.',
    run: async (ctx) => {
      const id = ctx.botId;
      return { title: 'Ajouter ' + ctx.botName, description: '[Clique ici pour inviter le bot](https://discord.com/oauth2/authorize?client_id=' + id + '&permissions=8&scope=bot%20applications.commands)' };
    },
  },
  {
    name: 'emojis',
    category: CAT.util,
    description: 'Liste et compte les emojis du serveur.',
    run: async (ctx) => {
      if (!ctx.guild) return { title: 'Serveur seulement' };
      const list = [...ctx.guild.emojis.cache.values()];
      return { title: list.length + ' emojis', description: list.slice(0, 30).map((e) => '<' + (e.animated ? 'a' : '') + ':' + e.name + ':' + e.id + '>').join(' ') || 'Aucun emoji.' };
    },
  },
  {
    name: 'boosts',
    category: CAT.util,
    description: 'Niveau de boost et nombre de boosters.',
    run: async (ctx) => {
      if (!ctx.guild) return { title: 'Serveur seulement' };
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
    category: CAT.util,
    description: 'Donne l identifiant d un membre.',
    options: [{ name: 'membre', description: 'Membre vise', type: 'member' }],
    run: async (ctx, target) => {
      const m = target?.member ?? ctx.member;
      return { title: 'Identifiant', description: m ? m.user.tag + ' : ' + m.id : 'Membre introuvable.' };
    },
  },
  {
    name: 'calcul',
    category: CAT.util,
    description: 'Calcule une operation simple, par exemple 12*3+4.',
    options: [{ name: 'texte', description: 'Operation a calculer', type: 'string', required: true }],
    run: async (ctx, target) => {
      const expr = (target?.value || ctx.args.join(' ')).replace(/[^0-9+\-*/(). %]/g, '');
      if (!expr) return { title: 'Rien a calculer' };
      let out: number;
      try {
        out = Number(new Function('return (' + expr + ')')());
      } catch {
        return { title: 'Operation invalide', description: 'Utilise uniquement des chiffres et + - * /.' };
      }
      if (!Number.isFinite(out)) return { title: 'Resultat impossible' };
      return { title: 'Resultat', description: expr + ' = ' + out };
    },
  },
  {
    name: 'roleadd',
    alias: ['addrole'],
    category: CAT.admin,
    description: 'Ajoute un rôle à un membre.',
    permission: PermissionFlagsBits.ManageRoles,
    options: [{ name: 'membre', description: 'Membre vise', type: 'member', required: true }, { name: 'role', description: 'Rôle a ajouter', type: 'role', required: true }],
    run: async (ctx, target) => {
      const m = target?.member;
      const key = (target?.role || ctx.args[1] || '').toLowerCase();
      const role = ctx.guild?.roles.cache.find((r) => r.name.toLowerCase() === key || r.id === key);
      if (!m || !role) return { title: 'Cible introuvable', description: 'Vérifie le membre et le rôle.' };
      await m.roles.add(role, 'Ajout par commande');
      return { title: 'Rôle ajoute', description: role.name + ' ajoute a ' + m.user.tag + '.' };
    },
  },
  {
    name: 'roledel',
    alias: ['delrole'],
    category: CAT.admin,
    description: 'Retire un rôle à un membre.',
    permission: PermissionFlagsBits.ManageRoles,
    options: [{ name: 'membre', description: 'Membre vise', type: 'member', required: true }, { name: 'role', description: 'Rôle a retirer', type: 'role', required: true }],
    run: async (ctx, target) => {
      const m = target?.member;
      const key = (target?.role || ctx.args[1] || '').toLowerCase();
      const role = ctx.guild?.roles.cache.find((r) => r.name.toLowerCase() === key || r.id === key);
      if (!m || !role) return { title: 'Cible introuvable', description: 'Vérifie le membre et le rôle.' };
      await m.roles.remove(role, 'Retrait par commande');
      return { title: 'Rôle retire', description: role.name + ' retire a ' + m.user.tag + '.' };
    },
  },
  {
    name: 'say',
    category: CAT.admin,
    description: 'Fait parler le bot dans le salon.',
    permission: PermissionFlagsBits.ManageMessages,
    options: [{ name: 'texte', description: 'Message a envoyer', type: 'string', required: true }],
    run: async (ctx, target) => {
      const text = target?.value || ctx.args.join(' ');
      const channel = ctx.guild?.channels.cache.get(ctx.channelId);
      if (text && channel && 'send' in channel) await (channel as { send: (s: string) => Promise<unknown> }).send(text).catch(() => {});
      return { title: 'Message envoye', description: 'Le bot a parle a ta place.' };
    },
  },
  {
    name: 'embed',
    category: CAT.admin,
    description: 'Envoie un embed avec un titre et un texte.',
    permission: PermissionFlagsBits.ManageMessages,
    options: [{ name: 'titre', description: 'Titre de l embed', type: 'string', required: true }, { name: 'texte', description: 'Contenu', type: 'string', required: true }],
    run: async (ctx, target) => {
      const args = target?.value ? [target.value] : ctx.args;
      const titre = args[0] || 'Annonce';
      const texte = args.slice(1).join(' ') || ' ';
      const channel = ctx.guild?.channels.cache.get(ctx.channelId);
      if (channel && 'send' in channel) await (channel as { send: (o: unknown) => Promise<unknown> }).send({ embeds: [toEmbed({ title: titre, description: texte })] }).catch(() => {});
      return { title: 'Embed envoye', description: 'Titre : ' + titre };
    },
  },
  {
    name: 'sondage',
    alias: ['poll'],
    category: CAT.admin,
    description: 'Lance un sondage oui ou non avec reactions.',
    permission: PermissionFlagsBits.ManageMessages,
    options: [{ name: 'question', description: 'Question du sondage', type: 'string', required: true }],
    run: async (ctx, target) => {
      const q = target?.value || ctx.args.join(' ') || 'Sondage';
      const channel = ctx.guild?.channels.cache.get(ctx.channelId);
      if (channel && 'send' in channel) {
        const msg = await (channel as { send: (o: unknown) => Promise<Message> }).send({ embeds: [toEmbed({ title: 'Sondage', description: q, footer: 'Vote avec les reactions' })] }).catch(() => null);
        if (msg) { await msg.react('👍').catch(() => {}); await msg.react('👎').catch(() => {}); }
      }
      return { title: 'Sondage lance', description: q };
    },
  },
  {
    name: '8ball',
    category: CAT.fun,
    description: 'Répond a une question par oui ou non.',
    options: [{ name: 'question', description: 'Ta question', type: 'string', required: true }],
    run: async (ctx, target) => {
      const q = target?.value || ctx.args.join(' ') || 'Question';
      const answers = ['Oui, clairement.', 'Non.', 'Peut-etre.', 'Sans aucun doute.', 'Je ne pense pas.', 'Demande plus tard.', 'C est certain.', 'Tres improbable.', 'Compte dessus.', 'Oublie.'];
      return { title: q.slice(0, 200), description: answers[Math.floor(Math.random() * answers.length)] };
    },
  },
  {
    name: 'blague',
    category: CAT.fun,
    description: 'Raconte une blague.',
    run: async () => {
      const j = ['Pourquoi les plongeurs plongent-ils toujours en arriere ? Parce que sinon ils tombent dans le bateau.', 'Que dit un informaticien quand il a faim ? Ctrl + Alt + Delicious.', 'Un octet rencontre un autre octet : tu es sur de toi ? Oui, je suis un bit sur.', 'Pourquoi le livre de maths est triste ? Parce qu il a trop de problemes.', 'Que fait une fraise sur un cheval ? Tagada tagada.'];
      return { title: 'Blague', description: j[Math.floor(Math.random() * j.length)] };
    },
  },
  {
    name: 'citation',
    category: CAT.fun,
    description: 'Affiche une citation.',
    run: async () => {
      const c = ['Le succes c est tomber sept fois et se relever huit.', 'La simplicite est la sophistication supreme.', 'Ce qui se concoit bien s enonce clairement.', 'Le meilleur moyen de predire l avenir, c est de le creer.', 'Un voyage de mille lieues commence par un pas.'];
      return { title: 'Citation', description: c[Math.floor(Math.random() * c.length)] };
    },
  },
  {
    name: 'choix',
    category: CAT.fun,
    description: 'Choisit une option parmi celles separees par une barre verticale.',
    options: [{ name: 'texte', description: 'ex : pizza | sushi | burger', type: 'string', required: true }],
    run: async (ctx, target) => {
      const raw = target?.value || ctx.args.join(' ');
      const opts = raw.split('|').map((s) => s.trim()).filter(Boolean);
      if (opts.length < 2) return { title: 'Donne au moins deux options', description: 'Separe les par une barre verticale.' };
      return { title: 'Mon choix', description: opts[Math.floor(Math.random() * opts.length)] };
    },
  },
  {
    name: 'chifoumi',
    category: CAT.fun,
    description: 'Joue a pierre feuille ciseaux contre le bot.',
    options: [{ name: 'texte', description: 'pierre, feuille ou ciseaux', type: 'string', required: true }],
    run: async (ctx, target) => {
      const mine = ['pierre', 'feuille', 'ciseaux'];
      const joueur = (target?.value || ctx.args[0] || '').toLowerCase();
      if (!mine.includes(joueur)) return { title: 'Choisis pierre, feuille ou ciseaux' };
      const bot = mine[Math.floor(Math.random() * 3)];
      const gagne = (joueur === 'pierre' && bot === 'ciseaux') || (joueur === 'feuille' && bot === 'pierre') || (joueur === 'ciseaux' && bot === 'feuille');
      return { title: gagne ? 'Tu gagnes' : joueur === bot ? 'Egalite' : 'Je gagne', description: 'Toi : ' + joueur + ' - moi : ' + bot };
    },
  },
  {
    name: 'nombre',
    category: CAT.fun,
    description: 'Tire un nombre au hasard.',
    options: [{ name: 'texte', description: 'Maximum, 100 par defaut', type: 'integer' }],
    run: async (ctx, target) => {
      const max = Math.min(Math.max(Number(target?.number ?? ctx.args[0] ?? 100) || 100, 2), 1000000);
      return { title: 'Nombre tire', description: String(Math.floor(Math.random() * max) + 1) };
    },
  },

  {
    name: 'ticket',
    alias: ['support'],
    category: CAT.admin,
    description: 'Ouvre un salon prive de support pour toi.',
    permission: PermissionFlagsBits.ManageChannels,
    options: [{ name: 'sujet', description: 'Sujet du ticket', type: 'string' }],
    run: async (ctx, target) => {
      if (!ctx.guild || !ctx.member) return { title: 'Serveur seulement' };
      const sujet = (target?.value || ctx.args.join(' ') || 'Support').slice(0, 80);
      const deja = await prisma.ticket.findFirst({ where: { botId: ctx.botId, guildId: ctx.guild.id, userId: ctx.member.id, status: 'open' } }).catch(() => null);
      if (deja) return { title: 'Ticket deja ouvert', description: 'Tu as deja un ticket ouvert : <#' + deja.channelId + '>' };
      const channel = await ctx.guild.channels.create({
        name: 'ticket-' + ctx.member.user.username.slice(0, 20),
        permissionOverwrites: [
          { id: ctx.guild.id, deny: [PermissionFlagsBits.ViewChannel] },
          { id: ctx.member.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] },
        ],
      });
      await prisma.ticket.create({ data: { botId: ctx.botId, guildId: ctx.guild.id, channelId: channel.id, userId: ctx.member.id, subject: sujet } }).catch(() => {});
      if ('send' in channel) await (channel as { send: (o: unknown) => Promise<unknown> }).send({ embeds: [toEmbed({ title: 'Ticket ouvert', description: ctx.member.user.tag + ' a besoin d aide : ' + sujet, footer: 'Ferme avec /close' })] }).catch(() => {});
      return { title: 'Ticket ouvert', description: 'Salon crée : <#' + channel.id + '>' };
    },
  },
  {
    name: 'close',
    category: CAT.admin,
    description: 'Ferme le ticket du salon courant.',
    permission: PermissionFlagsBits.ManageChannels,
    run: async (ctx) => {
      if (!ctx.guild) return { title: 'Serveur seulement' };
      const ticket = await prisma.ticket.findFirst({ where: { botId: ctx.botId, guildId: ctx.guild.id, channelId: ctx.channelId, status: 'open' } }).catch(() => null);
      if (!ticket) return { title: 'Pas un ticket', description: 'Ce salon ne correspond a aucun ticket ouvert.' };
      await prisma.ticket.update({ where: { id: ticket.id }, data: { status: 'closed' } }).catch(() => {});
      const channel = ctx.guild.channels.cache.get(ctx.channelId);
      if (channel) setTimeout(() => { void channel.delete('Ticket ferme').catch(() => {}); }, 4000);
      return { title: 'Ticket ferme', description: 'Le salon sera supprime dans quelques secondes.' };
    },
  },
  {
    name: 'niveau',
    alias: ['level', 'rank'],
    category: CAT.util,
    description: 'Affiche le niveau et l expérience d un membre.',
    options: [{ name: 'membre', description: 'Membre vise', type: 'member' }],
    run: async (ctx, target) => {
      const m = target?.member ?? ctx.member;
      if (!ctx.guild || !m) return { title: 'Serveur seulement' };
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
      if (!ctx.guild) return { title: 'Serveur seulement' };
      const rows = await prisma.level.findMany({ where: { botId: ctx.botId, guildId: ctx.guild.id }, orderBy: { xp: 'desc' }, take: 10 }).catch(() => []);
      if (!rows.length) return { title: 'Classement vide', description: 'Ecrivez quelques messages pour demarrer.' };
      const lignes = rows.map((r, i) => (i + 1) + '. <@' + r.userId + '> - niveau ' + Math.floor(Math.sqrt(r.xp / 50)) + ' (' + r.xp + ' XP)');
      return { title: 'Classement du serveur', description: lignes.join('\n') };
    },
  },
  {
    name: 'tag',
    category: CAT.util,
    description: 'Affiche un tag, ou le crée si tu donnes un contenu.',
    options: [{ name: 'nom', description: 'Nom du tag', type: 'string', required: true }, { name: 'contenu', description: 'Contenu, pour creer le tag', type: 'string' }],
    run: async (ctx, target) => {
      if (!ctx.guild) return { title: 'Serveur seulement' };
      const name = (ctx.args[0] || target?.value || '').toLowerCase().slice(0, 40);
      const content = ctx.args.slice(1).join(' ');
      if (!name) return { title: 'Nom manquant', description: 'Exemple : tag règles' };
      const existing = await prisma.tag.findUnique({ where: { botId_guildId_name: { botId: ctx.botId, guildId: ctx.guild.id, name } } }).catch(() => null);
      if (content && (!existing || ctx.member?.permissions.has(PermissionFlagsBits.ManageMessages))) {
        await prisma.tag.upsert({ where: { botId_guildId_name: { botId: ctx.botId, guildId: ctx.guild.id, name } }, update: { content }, create: { botId: ctx.botId, guildId: ctx.guild.id, name, content, authorId: ctx.member?.id ?? '' } }).catch(() => {});
        return { title: 'Tag enregistre', description: '#' + name + ' est pret.' };
      }
      if (!existing) return { title: 'Tag introuvable', description: 'Aucun tag nomme ' + name + '. Ajoute un contenu pour le creer.' };
      await prisma.tag.update({ where: { id: existing.id }, data: { uses: existing.uses + 1 } }).catch(() => {});
      return { title: '#' + name, description: existing.content };
    },
  },
  {
    name: 'tags',
    category: CAT.util,
    description: 'Liste les tags du serveur.',
    run: async (ctx) => {
      if (!ctx.guild) return { title: 'Serveur seulement' };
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
    options: [{ name: 'duree', description: 'ex : 10m, 2h, 3j', type: 'string', required: true }, { name: 'prix', description: 'Ce qui est a gagner', type: 'string', required: true }, { name: 'gagnants', description: 'Nombre de gagnants', type: 'integer' }],
    run: async (ctx, target) => {
      if (!ctx.guild) return { title: 'Serveur seulement' };
      const duree = (ctx.args[0] || '10m').toLowerCase();
      const mult: Record<string, number> = { s: 1000, m: 60000, h: 3600000, j: 86400000, d: 86400000 };
      const unit = duree.slice(-1);
      const val = Number(duree.slice(0, -1));
      const ms = mult[unit] ? val * mult[unit] : 10 * 60000;
      const prix = ctx.args.slice(1).join(' ') || target?.value || 'Un prix';
      const gagnants = Math.min(Math.max(Number(target?.number ?? ctx.args[2] ?? 1) || 1, 1), 20);
      const endsAt = new Date(Date.now() + Math.min(Math.max(ms, 30000), 30 * 86400000));
      const channel = ctx.guild.channels.cache.get(ctx.channelId);
      if (!channel || !('send' in channel)) return { title: 'Salon introuvable' };
      const msg = await (channel as { send: (o: unknown) => Promise<Message> }).send({ embeds: [toEmbed({ title: 'Tirage au sort : ' + prix, description: 'Clique sur 🎉 pour participer.\nFin : ' + endsAt.toLocaleString('fr-FR'), footer: gagnants + ' gagnant(s)' })] }).catch(() => null);
      if (!msg) return { title: 'Envoi impossible' };
      await msg.react('🎉').catch(() => {});
      await prisma.giveaway.create({ data: { botId: ctx.botId, guildId: ctx.guild.id, channelId: ctx.channelId, messageId: msg.id, prize: prix, hostId: ctx.member?.id ?? '', winners: gagnants, endsAt } }).catch(() => {});
      return { title: 'Tirage lance', description: prix + ' se termine dans ' + Math.round((endsAt.getTime() - Date.now()) / 60000) + ' minutes.' };
    },
  },

  {
    name: 'autorole',
    alias: ['autoroles'],
    category: CAT.admin,
    description: 'Attribue automatiquement un rôle aux nouveaux membres.',
    permission: PermissionFlagsBits.ManageGuild,
    options: [{ name: 'role', description: 'Rôle automatique, ou aucun pour desactiver', type: 'role' }],
    run: async (ctx, target) => {
      if (!ctx.guild) return { title: 'Serveur seulement' };
      const key = (target?.role || ctx.args.join(' ') || '').toLowerCase();
      if (!key || key === 'aucun' || key === 'non') {
        await prisma.guildConfig.update({ where: { botId_guildId: { botId: ctx.botId, guildId: ctx.guild.id } }, data: { autoRoleId: null } }).catch(() => {});
        return { title: 'Autorole desactive' };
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
    description: 'Regle le texte de bienvenue. Variables : {membre} et {serveur}.',
    permission: PermissionFlagsBits.ManageGuild,
    options: [{ name: 'texte', description: 'Texte de bienvenue, vide pour le message par defaut', type: 'string' }],
    run: async (ctx, target) => {
      if (!ctx.guild) return { title: 'Serveur seulement' };
      const texte = (target?.value || ctx.args.join(' ') || '').slice(0, 500);
      await prisma.guildConfig.update({ where: { botId_guildId: { botId: ctx.botId, guildId: ctx.guild.id } }, data: { welcomeText: texte || null } }).catch(() => {});
      return { title: 'Bienvenue enregistree', description: texte || 'Message par defaut retabli.' };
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
      if (!ctx.guild) return { title: 'Serveur seulement' };
      const v = (target?.value || ctx.args[0] || '').toLowerCase();
      const on = v === 'oui' || v === 'on' || v === 'activer' || v === 'true';
      await prisma.guildConfig.update({ where: { botId_guildId: { botId: ctx.botId, guildId: ctx.guild.id } }, data: { automod: on } }).catch(() => {});
      return { title: 'Automod ' + (on ? 'active' : 'desactive'), description: on ? 'Les invitations Discord et le spam seront supprimes automatiquement.' : 'Aucune suppression automatique.' };
    },
  },
  ...PACKS,
  ...EXTENSIONS.commands,

  {
    name: 'config',
    alias: ['paramètres', 'settings', 'réglages'],
    category: CAT.admin,
    description: 'Ouvre le menu de configuration du serveur.',
    permission: PermissionFlagsBits.ManageGuild,
    run: async (ctx) => ({ title: 'Configuration', description: 'Utilise le menu interactif : /config ou !config.', footer: ctx.botName }),
  },

  {
    name: 'responsable',
    alias: ['owner'],
    category: CAT.admin,
    description: 'Affiche qui doit valider la configuration du serveur.',
    run: async (ctx) => {
      if (!ctx.guild) return { title: 'Serveur uniquement', description: 'Cette commande ne fonctionne que dans un serveur.' };
      const guild = ctx.guild;
      const member = await guild.members.fetch(guild.ownerId).catch(() => null);
      const nomServeur = member ? '<@' + member.id + '> (' + member.user.tag + ')' : '<@' + guild.ownerId + '>';
      const row = await prisma.moduleSettings.findUnique({ where: { guildId_moduleId: { guildId: '__owner__', moduleId: ctx.botId } } }).catch(() => null);
      const v = row ? ((row.settings ?? {}) as any) : null;
      const botOwnerId = v && typeof v.discordId === 'string' ? v.discordId : null;
      const nomBot = botOwnerId ? '<@' + botOwnerId + '>' + (v && v.tag ? ' (' + v.tag + ')' : '') : null;
      const toiBot = Boolean(botOwnerId && ctx.member?.id === botOwnerId);
      const toiServeur = ctx.member?.id === guild.ownerId;
      const fields = [
        { name: 'Propriétaire du bot', value: nomBot ? nomBot + (toiBot ? ' — c’est toi.' : ' — il gère ce bot sur tous ses serveurs et peut attribuer le propriétaire depuis le panneau.') : 'Aucun propriétaire attribué pour l’instant. Il se règle dans le panneau, fiche du bot, bouton Attribuer : colle l’identifiant Discord de la personne.', inline: false },
        { name: 'Propriétaire du serveur', value: nomServeur + (toiServeur ? ' — c’est toi.' : ''), inline: false },
        { name: 'Qui peut configurer ici', value: toiBot || toiServeur ? 'Toi : ' + ctx.prefix + 'config ou /config.' : 'Le propriétaire du bot et le propriétaire du serveur. Les autres membres doivent avoir les permissions Discord correspondantes.', inline: false },
      ];
      if (botOwnerId && botOwnerId !== guild.ownerId) fields.push({ name: 'Pourquoi deux personnes', value: 'Le propriétaire du bot le gère partout, sur tous les serveurs. Celui du serveur garde la main sur son propre serveur et sur les commandes qui exigent une permission Discord.', inline: false });
      return { title: 'Responsable de la configuration', description: nomBot || nomServeur, fields, footer: ctx.botName };
    },
  },

  {
    name: 'modpanel',
    alias: ['sanctions', 'modération'],
    category: CAT.mod,
    description: 'Ouvre le panneau de sanctions rapides.',
    permission: PermissionFlagsBits.ModerateMembers,
    run: async (ctx) => ({ title: 'Moderation', description: 'Utilise le panneau interactif : /modpanel ou !modpanel.', footer: ctx.botName }),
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
    description: 'Decode un texte base64.',
    options: [{ name: 'texte', description: 'Texte encode', type: 'string', required: true }],
    run: async (ctx, target) => {
      const text = (target?.value || ctx.args.join(' ')).trim();
      if (!text) return { title: 'Texte manquant' };
      const out = Buffer.from(text, 'base64').toString('utf8');
      if (!out || out.indexOf('\uFFFD') >= 0) return { title: 'Base64 invalide' };
      return { title: 'Texte decode', description: out.slice(0, 1800) };
    },
  },
  {
    name: 'sha256',
    alias: ['hash'],
    category: CAT.util,
    description: 'Empreinte SHA-256 d un texte.',
    options: [{ name: 'texte', description: 'Texte a hacher', type: 'string', required: true }],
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
    alias: ['nick', 'surnom'],
    category: CAT.util,
    permission: PermissionFlagsBits.ManageNicknames,
    description: 'Change le surnom d un membre.',
    options: [
      { name: 'membre', description: 'Membre vise', type: 'member', required: true },
      { name: 'nom', description: 'Nouveau surnom', type: 'string', required: true },
    ],
    run: async (ctx, target) => {
      const m = target?.member;
      const nom = (target?.value || '').trim().slice(0, 32);
      if (!m) return { title: 'Membre introuvable' };
      if (!nom) return { title: 'Nom manquant' };
      try {
        await m.setNickname(nom);
        return { title: 'Surnom change', description: m.user.tag + ' est maintenant ' + nom + '.' };
      } catch {
        return { title: 'Impossible', description: 'Le bot doit avoir Gerer les pseudonymes et un rôle superieur.' };
      }
    },
  },
  {
    name: 'temprole',
    alias: ['roletemp', 'roletemporaire'],
    category: CAT.admin,
    permission: PermissionFlagsBits.ManageRoles,
    description: 'Donne un rôle pour une durée limitee, retire automatiquement.',
    options: [
      { name: 'membre', description: 'Membre vise', type: 'member', required: true },
      { name: 'role', description: 'Rôle a donner', type: 'role', required: true },
      { name: 'minutes', description: 'Duree en minutes', type: 'integer', required: true },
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
        return { title: 'Impossible', description: 'Le rôle du bot doit etre au-dessus de ' + role.name + '.' };
      }
      const expiresAt = Date.now() + minutes * 60000;
      await addTempRole(ctx.botId, { guildId: ctx.guild.id, userId: m.id, roleId: role.id, expiresAt, reason: raison }).catch(() => 0);
      return {
        title: 'Rôle temporaire attribue',
        description: role.name + ' pour ' + m.user.tag + '.',
        fields: [
          { name: 'Duree', value: minutes + ' minutes' },
          { name: 'Fin', value: '<t:' + Math.floor(expiresAt / 1000) + ':F>' },
        ],
      };
    },
  },
  {
    name: 'rolemenu',
    alias: ['rolesmenu', 'menu-rôle'],
    category: CAT.admin,
    description: 'Publie un menu de rôles a reaction dans le salon.',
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

for (const extra of EXTRA_PACKS) {
  if (!COMMANDS.some((c) => c.name === extra.name || (c.alias ?? []).includes(extra.name))) COMMANDS.push(extra);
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
  [/\btres\b/gi, 'très'], [/\betre\b/gi, 'être'],
  [/\bdesactivee\b/gi, 'désactivée'], [/\bdesactive\b/gi, 'désactivé'],
  [/mètrès/g, 'mètres'], [/kilomètres/g, 'kilomètres'], [/\bcarres\b/gi, 'carrés'], [/\bcarre\b/gi, 'carré'],
  [/\bpeut-etre\b/gi, 'peut-être'], [/Lance deux des/g, 'Lance deux dés'], [/Deux des/g, 'Deux dés'],
];

/** Nettoie un texte affiché : accents français, espaces, ponctuation. */
export function polishFr(text: string): string {
  let t = String(text ?? '').replace(/\s+/g, ' ').trim();
  for (const [re, rep] of FR_WORDS) t = t.replace(re, (m) => (m.charAt(0) === m.charAt(0).toUpperCase() && m.charAt(0) !== m.charAt(0).toLowerCase() ? rep.charAt(0).toUpperCase() + rep.slice(1) : rep));
  return t.replace(/\.\.\.$/, '…');
}

/** Met une majuscule initiale à un titre ou un nom de champ, sans toucher aux sigles. */
function capFirst(text: string): string {
  const t = polishFr(text).replace(/:$/, '');
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
}

export function toEmbed(spec: EmbedSpec, color = 0x2f62f0): EmbedBuilder {
  const e = new EmbedBuilder().setColor(color).setTitle(capFirst(spec.title)).setTimestamp();
  if (spec.description) e.setDescription(polishFr(spec.description));
  if (spec.fields?.length) e.addFields(spec.fields.map((f) => ({ name: capFirst(f.name), value: f.value ? polishFr(f.value) : '-', inline: Boolean(f.inline) })));
  if (spec.footer) e.setFooter({ text: polishFr(spec.footer) });
  return e;
}

export function findCommand(name: string): Command | undefined {
  return REGISTRY.get(name);
}

export type { ChatInputCommandInteraction, Message };
