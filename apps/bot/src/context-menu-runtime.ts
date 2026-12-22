import { prisma } from '@nomite/database';
import { commandCardPayload } from './command-cards';
import {
  buildMessageContextMenuReply,
  buildUserContextMenuReply,
  contextMenuDefinition,
  type ContextMemberLike,
  type ContextMenuActionKey,
  type ContextMessageLike,
} from './context-menus';
import {
  executeContextMenuAction,
  type ContextActorLike,
  type ContextMenuActionStore,
  type ContextMessageActionLike,
  type ContextTargetMemberLike,
} from './context-menu-actions';

export interface ContextMenuRuntimeOptions {
  botId: string;
  guildOwnerId?: string | null;
  botOwnerId?: string | null;
  store?: ContextMenuActionStore;
}

function finitePosition(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function toTargetMember(raw: any, fallbackId: string, guildOwnerId: unknown): ContextTargetMemberLike {
  const id = String(raw?.id ?? fallbackId ?? '');
  return {
    id,
    highestRolePosition: raw?.roles?.highest?.position === undefined ? null : finitePosition(raw.roles.highest.position),
    isGuildOwner: Boolean(id && String(guildOwnerId ?? '') === id),
    isBot: Boolean(raw?.user?.bot ?? raw?.bot ?? false),
  };
}

function actorFromInteraction(i: any, options: ContextMenuRuntimeOptions): ContextActorLike | null {
  const member = i.member ?? null;
  const user = i.user ?? member?.user ?? null;
  const id = String(user?.id ?? member?.id ?? '');
  if (!id) return null;
  const permissions = i.memberPermissions ?? member?.permissions ?? null;
  const isGuildOwner = Boolean((options.guildOwnerId && String(options.guildOwnerId) === id) || (i.guild?.ownerId && String(i.guild.ownerId) === id));
  const isPrivileged = isGuildOwner || Boolean(options.botOwnerId && String(options.botOwnerId) === id);
  return {
    id,
    permissions: permissions && typeof permissions.has === 'function' ? { has: (permission: bigint) => Boolean(permissions.has(permission)) } : null,
    highestRolePosition: member?.roles?.highest?.position === undefined ? null : finitePosition(member.roles.highest.position),
    isGuildOwner,
    isPrivileged,
    isBot: Boolean(user?.bot ?? member?.user?.bot ?? false),
  };
}

async function resolveUserTarget(i: any): Promise<ContextTargetMemberLike | null> {
  let raw = i.targetMember ?? null;
  const user = i.targetUser ?? raw?.user ?? null;
  const id = String(raw?.id ?? user?.id ?? '');
  if (!id) return null;
  if (!raw || !raw.roles) {
    try {
      const fetched = await i.guild.members.fetch?.(id);
      if (fetched) raw = fetched;
    } catch { /* membre absent du cache */ }
  }
  return toTargetMember(raw ?? user, id, i.guild?.ownerId);
}

async function resolveMessageTarget(i: any): Promise<{ target: ContextTargetMemberLike | null; message: ContextMessageActionLike }> {
  const tm = i.targetMessage ?? null;
  const author = tm?.author ?? null;
  const message: ContextMessageActionLike = {
    id: String(tm?.id ?? ''),
    authorId: author?.id ? String(author.id) : null,
    channelId: tm?.channelId ? String(tm.channelId) : (i.channelId ? String(i.channelId) : null),
    url: typeof tm?.url === 'string' ? tm.url : null,
  };
  if (!author?.id) return { target: null, message };
  let raw = tm?.member ?? null;
  if (!raw || !raw.roles) {
    try {
      const fetched = await i.guild.members.fetch?.(String(author.id));
      if (fetched) raw = fetched;
    } catch { /* auteur absent du serveur */ }
  }
  return { target: toTargetMember(raw ?? author, String(author.id), i.guild?.ownerId), message };
}

/** Port concret : sanctions et journal d audit en base, suppression et journal via Discord. */
export function createPrismaContextMenuStore(input: {
  botId: string;
  guildId: string;
  guild?: any;
  deleteMessage?: () => Promise<boolean>;
}): ContextMenuActionStore {
  return {
    async readDossier(args) {
      const rows = await prisma.sanction.findMany({
        where: { botId: args.botId, guildId: args.guildId, userId: args.userId, status: { not: 'REVOKED' } },
        orderBy: { createdAt: 'desc' },
        take: args.take,
      });
      return rows.map((row: any) => ({
        type: String(row.type ?? 'inconnu'),
        reason: typeof row.reason === 'string' ? row.reason : null,
        status: typeof row.status === 'string' ? row.status : null,
        caseNumber: typeof row.caseNumber === 'number' ? row.caseNumber : null,
        createdAt: row.createdAt,
      }));
    },
    async countWarnings(args) {
      return prisma.sanction.count({ where: { botId: args.botId, guildId: args.guildId, userId: args.userId, type: 'warn', status: { not: 'REVOKED' } } });
    },
    async createWarn(args) {
      const row: any = await prisma.sanction.create({
        data: { botId: args.botId, guildId: args.guildId, userId: args.userId, moderatorId: args.moderatorId, type: 'warn', reason: args.reason },
        select: { id: true, caseNumber: true },
      });
      return { caseNumber: typeof row?.caseNumber === 'number' ? row.caseNumber : null };
    },
    async deleteMessage() {
      return input.deleteMessage ? input.deleteMessage().catch(() => false) : false;
    },
    async recordReport(args) {
      let stored = false;
      try {
        await prisma.auditLog.create({
          data: {
            actorId: args.actorId,
            action: 'moderation.signalement',
            target: args.guildId,
            details: { botId: args.botId, guildId: args.guildId, messageId: args.messageId, authorId: args.messageAuthorId ?? null, channelId: args.channelId ?? null, url: args.url ?? null } as never,
          },
        });
        stored = true;
      } catch { /* stockage indisponible */ }
      let sent = false;
      try {
        const cfg = await prisma.guildConfig.findUnique({ where: { botId_guildId: { botId: args.botId, guildId: args.guildId } }, select: { logChannelId: true } }).catch(() => null);
        const channelId = cfg?.logChannelId;
        const channel = channelId ? input.guild?.channels?.cache?.get?.(channelId) : null;
        if (channel && typeof channel.send === 'function' && (typeof channel.isTextBased !== 'function' || channel.isTextBased())) {
          const sentMessage = await channel.send({
            content: 'Signalement de message par <@' + args.actorId + '> : message ' + args.messageId + (args.messageAuthorId ? ' de <@' + args.messageAuthorId + '>' : '') + (args.channelId ? ' dans <#' + args.channelId + '>' : '') + (args.url ? ' (' + args.url + ')' : '') + '.',
            allowedMentions: { parse: [] },
          }).catch(() => null);
          sent = Boolean(sentMessage);
        }
      } catch { /* journal indisponible */ }
      return stored || sent;
    },
  };
}

/**
 * Routeur commun aux interactions de menus contextuels (manager et mode legacy).
 * Execute les controles de permission et de hierarchie avant toute ecriture.
 */
export async function handleContextMenuInteraction(i: any, options: ContextMenuRuntimeOptions): Promise<boolean> {
  const isUser = typeof i?.isUserContextMenuCommand === 'function' && i.isUserContextMenuCommand();
  const isMessage = typeof i?.isMessageContextMenuCommand === 'function' && i.isMessageContextMenuCommand();
  if (!isUser && !isMessage) return false;
  if (!i.guild) {
    await i.reply({ content: 'Menus contextuels disponibles uniquement sur un serveur.', ephemeral: true }).catch(() => {});
    return true;
  }
  const name = String(i.commandName ?? '');
  const definition = contextMenuDefinition(name, isUser ? 2 : 3);
  if (!definition) return false;
  if (!definition.action) {
    const result = isUser
      ? buildUserContextMenuReply(name, (i.targetMember ?? i.targetUser) as unknown as ContextMemberLike)
      : buildMessageContextMenuReply(name, i.targetMessage as unknown as ContextMessageLike);
    if (!result) return false;
    await i.reply({ embeds: [commandCardPayload(result.spec, 'Utilite').embeds[0]!], ephemeral: result.ephemeral }).catch(() => {});
    return true;
  }
  const guildId = String(i.guild.id);
  const actor = actorFromInteraction(i, options);
  let targetMember: ContextTargetMemberLike | null = null;
  let message: ContextMessageActionLike | null = null;
  if (isUser) targetMember = await resolveUserTarget(i);
  else {
    const resolved = await resolveMessageTarget(i);
    targetMember = resolved.target;
    message = resolved.message;
  }
  const store = options.store ?? createPrismaContextMenuStore({
    botId: options.botId,
    guildId,
    guild: i.guild,
    deleteMessage: async () => {
      try {
        if (!i.targetMessage || typeof i.targetMessage.delete !== 'function') return false;
        await i.targetMessage.delete();
        return true;
      } catch { return false; }
    },
  });
  const result = await executeContextMenuAction({
    action: definition.action as ContextMenuActionKey,
    botId: options.botId,
    guildId,
    actor,
    targetMember,
    message,
    store,
  });
  await i.reply({ embeds: [commandCardPayload(result.spec, 'Moderation').embeds[0]!], ephemeral: result.ephemeral }).catch(() => {});
  return true;
}
