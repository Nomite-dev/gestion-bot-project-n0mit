import {
  EmbedBuilder,
  PermissionFlagsBits,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
  type Message,
} from 'discord.js';
import { prisma } from '@nomite/database';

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

export const COMMANDS: Command[] = [
  {
    name: 'aide',
    category: CAT.util,
    description: 'Liste les commandes disponibles, par categorie.',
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
        description: ctx.prefix + ' devant chaque nom, ou /commande en slash. En slash, /aide ouvre le menu par categorie.',
        fields: [...byCat.entries()].map(([cat, list]) => ({ name: cat + ' (' + list.length + ')', value: list.join(' ') })),
        footer: allowed.length + ' commandes accessibles pour toi',
      };
    },
  },
  {
    name: 'ping',
    category: CAT.util,
    description: 'Verifie que le bot repond et affiche la latence.',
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
    run: async (ctx, t) => {
      const n = Math.min(100, Math.max(1, Number(t?.value ?? ctx.args[0] ?? 10)));
      return { title: 'Nettoyage', description: 'Demande de suppression de ' + n + ' messages enregistree.' };
    },
  },
  {
    name: 'role',
    category: CAT.mod,
    description: 'Ajoute un role a un membre.',
    permission: PermissionFlagsBits.ManageRoles,
    options: [
      { name: 'membre', description: 'Membre cible', type: 'member', required: true },
      { name: 'role', description: 'Nom du role', type: 'role', required: true },
    ],
    run: async (ctx, t) => {
      const m = t?.member;
      const roleName = t?.role ?? ctx.args[1] ?? '';
      if (!m) return { title: 'Role', description: 'Membre introuvable.' };
      const role = ctx.guild?.roles.cache.find((r) => r.name.toLowerCase() === String(roleName).toLowerCase().replace(/^@/, ''));
      if (!role) return { title: 'Role', description: 'Role introuvable : ' + roleName };
      try {
        await m.roles.add(role);
        return { title: 'Role ajoute', description: role.name + ' ajoute a ' + m.user.tag };
      } catch (err) {
        return { title: 'Role', description: 'Impossible : ' + String(err).slice(0, 150) };
      }
    },
  },
  {
    name: 'prefixe',
    category: CAT.admin,
    description: 'Change le prefixe des commandes sur ce serveur.',
    permission: PermissionFlagsBits.ManageGuild,
    options: [{ name: 'prefixe', description: 'Nouveau prefixe, par exemple ! ou .', type: 'string', required: true }],
    run: async (ctx, t) => {
      const p = String(t?.value ?? ctx.args[0] ?? '').trim();
      if (!p || p.length > 3) return { title: 'Prefixe', description: 'Choisis un prefixe de 1 a 3 caracteres.' };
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
    category: CAT.mod,
    description: 'Bannit un membre du serveur.',
    permission: PermissionFlagsBits.BanMembers,
    options: [
      { name: 'membre', description: 'Membre a bannir', type: 'member', required: true },
      { name: 'raison', description: 'Raison du bannissement', type: 'string' },
    ],
    run: async (ctx, target) => {
      if (!target?.member) return { title: 'Membre introuvable', description: 'Mentionne le membre a bannir.' };
      if (!target.member.bannable) return { title: 'Impossible', description: 'Ce membre a un role superieur au mien.' };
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
    category: CAT.mod,
    description: 'Expulse un membre du serveur.',
    permission: PermissionFlagsBits.KickMembers,
    options: [
      { name: 'membre', description: 'Membre a expulser', type: 'member', required: true },
      { name: 'raison', description: 'Raison de l exclusion', type: 'string' },
    ],
    run: async (ctx, target) => {
      if (!target?.member) return { title: 'Membre introuvable', description: 'Mentionne le membre a expulser.' };
      if (!target.member.kickable) return { title: 'Impossible', description: 'Ce membre a un role superieur au mien.' };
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
];

export const SLASH_JSON = COMMANDS.map((c) => {
  const base: Record<string, unknown> = { name: c.name, description: c.description.slice(0, 100) };
  if (c.options?.length) {
    base.options = c.options.map((o) => ({
      name: o.name,
      description: o.description.slice(0, 100),
      type: o.type === 'string' ? 3 : o.type === 'integer' ? 4 : o.type === 'user' ? 6 : o.type === 'role' ? 8 : 9,
      required: Boolean(o.required),
    }));
  }
  return base;
});

export function toEmbed(spec: EmbedSpec, color = 0x2f62f0): EmbedBuilder {
  const e = new EmbedBuilder().setColor(color).setTitle(spec.title).setTimestamp();
  if (spec.description) e.setDescription(spec.description);
  if (spec.fields?.length) e.addFields(spec.fields.map((f) => ({ name: f.name, value: f.value || '-', inline: Boolean(f.inline) })));
  if (spec.footer) e.setFooter({ text: spec.footer });
  return e;
}

export function findCommand(name: string): Command | undefined {
  return COMMANDS.find((c) => c.name === name);
}

export type { ChatInputCommandInteraction, Message };
