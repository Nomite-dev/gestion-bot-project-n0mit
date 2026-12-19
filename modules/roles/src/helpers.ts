export interface RolePanelSettings {
  channelId?: string | null;
  messageId?: string | null;
  roleId?: string | null;
  emoji: string;
  enabled: boolean;
}

export function normalizeRoleEmoji(raw: string | null | undefined): { ok: true; value: string } | { ok: false; message: string } {
  const value = String(raw ?? '').trim();
  if (!value) return { ok: true, value: '✅' };
  if (value.length > 64) return { ok: false, message: 'L’emoji ne peut pas dépasser 64 caractères.' };
  return { ok: true, value };
}

export function rolePanelText(roleId: string, emoji: string): string {
  return 'Réagis avec ' + emoji + ' pour obtenir <@&' + roleId + '>.';
}

export function isPanelReactionMatch(reactionEmojiName: string | null | undefined, expected: string): boolean {
  if (!reactionEmojiName) return false;
  return reactionEmojiName === expected || reactionEmojiName === expected.replace(/:/g, '');
}

export function canAssignRole(input: { hasManageRoles: boolean; rolePosition: number; actorTopPosition: number; botTopPosition: number }): boolean {
  return input.hasManageRoles && input.rolePosition < input.actorTopPosition && input.rolePosition < input.botTopPosition;
}
