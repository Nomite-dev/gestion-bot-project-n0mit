import { PermissionFlagsBits } from 'discord.js';

/** Permissions strictement utilisees par les modules, sans Administrateur (bit 8), MentionEveryone ni ManageWebhooks. */
export const BOT_INVITE_PERMISSIONS = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.EmbedLinks,
  PermissionFlagsBits.AttachFiles,
  PermissionFlagsBits.ReadMessageHistory,
  PermissionFlagsBits.AddReactions,
  PermissionFlagsBits.ManageMessages,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.KickMembers,
  PermissionFlagsBits.BanMembers,
  PermissionFlagsBits.ModerateMembers,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ViewAuditLog,
  PermissionFlagsBits.ManageNicknames,
  PermissionFlagsBits.CreateInstantInvite,
] as const;

export function botInvitePermissionBits(): bigint {
  return BOT_INVITE_PERMISSIONS.reduce((bits, permission) => bits | BigInt(permission), 0n);
}

export function botInvitePermissionString(): string {
  return botInvitePermissionBits().toString();
}

export function botInviteUrl(clientId: string): string {
  const id = String(clientId).trim();
  return 'https://discord.com/oauth2/authorize?client_id=' + id
    + '&scope=bot%20applications.commands&permissions=' + botInvitePermissionString();
}
