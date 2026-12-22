import { describe, expect, it } from 'vitest';
import { PermissionFlagsBits } from 'discord.js';
import { BOT_INVITE_PERMISSIONS, botInvitePermissionBits, botInvitePermissionString, botInviteUrl } from './invite-permissions';

describe('permissions d invitation V2-55', () => {
  it('exclut Administrateur et les permissions dangereuses implicites', () => {
    const bits = botInvitePermissionBits();
    expect(bits & BigInt(PermissionFlagsBits.Administrator)).toBe(0n);
    expect(BOT_INVITE_PERMISSIONS).not.toContain(PermissionFlagsBits.Administrator);
    expect(bits & BigInt(PermissionFlagsBits.MentionEveryone)).toBe(0n);
    expect(bits & BigInt(PermissionFlagsBits.ManageWebhooks)).toBe(0n);
    expect(BOT_INVITE_PERMISSIONS).toHaveLength(16);
    expect((bits & BigInt(PermissionFlagsBits.ManageGuild)) !== 0n).toBe(true);
    expect((bits & BigInt(PermissionFlagsBits.ManageMessages)) !== 0n).toBe(true);
    expect((bits & BigInt(PermissionFlagsBits.KickMembers)) !== 0n).toBe(true);
  });

  it('genere un lien sans permissions=8 avec les deux scopes', () => {
    const url = botInviteUrl('123456789012345678');
    expect(url).toContain('client_id=123456789012345678');
    expect(url).toContain('scope=bot%20applications.commands');
    expect(url).toContain('permissions=' + botInvitePermissionString());
    expect(url).not.toContain('permissions=8&');
    expect(url).not.toMatch(/permissions=8$/);
    expect(botInvitePermissionString()).toBe(botInvitePermissionBits().toString());
  });
});
