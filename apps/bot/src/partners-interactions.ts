import type { ChannelSelectMenuInteraction, StringSelectMenuInteraction } from 'discord.js';
import type { AckUpdateInteraction } from './interaction-ack';

export const PARTNER_SETTINGS_SELECT_IDS = [
  'partenariat:salon:annonces',
  'partenariat:salon:staff',
  'partenariat:mention',
] as const;

export function isPartnerSettingsSelectId(customId: string): boolean {
  return (PARTNER_SETTINGS_SELECT_IDS as readonly string[]).includes(customId);
}

interface SelectKindLike {
  customId?: string | null;
  isChannelSelectMenu?: () => boolean;
  isStringSelectMenu?: () => boolean;
}

export const PARTNER_CHANNEL_SELECT_IDS = ['partenariat:salon:annonces', 'partenariat:salon:staff'] as const;
export const PARTNER_STRING_SELECT_IDS = ['partenariat:mention'] as const;

export function isPartnerChannelSelectInteraction(interaction: unknown): interaction is ChannelSelectMenuInteraction {
  const live = interaction as SelectKindLike | null;
  if (!live || !(PARTNER_CHANNEL_SELECT_IDS as readonly string[]).includes(String(live.customId ?? ''))) return false;
  return typeof live.isChannelSelectMenu === 'function' && live.isChannelSelectMenu();
}

export function isPartnerStringSelectInteraction(interaction: unknown): interaction is StringSelectMenuInteraction {
  const live = interaction as SelectKindLike | null;
  if (!live || !(PARTNER_STRING_SELECT_IDS as readonly string[]).includes(String(live.customId ?? ''))) return false;
  if (typeof live.isChannelSelectMenu === 'function' && live.isChannelSelectMenu()) return false;
  return typeof live.isStringSelectMenu === 'function' && live.isStringSelectMenu();
}

/** Les salons utilisent un ChannelSelectMenu : ne pas le limiter aux StringSelectMenu. */
export function isPartnerSettingsSelectInteraction(
  interaction: unknown,
): interaction is ChannelSelectMenuInteraction | StringSelectMenuInteraction {
  const live = interaction as SelectKindLike | null;
  if (!live || !isPartnerSettingsSelectId(String(live.customId ?? ''))) return false;
  const isChannel = typeof live.isChannelSelectMenu === 'function' && live.isChannelSelectMenu();
  const isString = typeof live.isStringSelectMenu === 'function' && live.isStringSelectMenu();
  return Boolean(isChannel || isString);
}

export interface PartnerPanelUpdateInteraction extends AckUpdateInteraction {
  followUp?: (payload: { content: string; ephemeral?: boolean }) => Promise<unknown>;
}

export interface PartnerPanelUpdateOptions {
  errorNotice?: string;
  onError?: (error: unknown) => void;
}

/** Acquitte immédiatement (diff) puis met à jour le panneau, sans laisser expirer l'interaction. */
export async function ackPartnerPanelUpdate<T>(
  interaction: unknown,
  build: () => Promise<T | null>,
  options: PartnerPanelUpdateOptions = {},
): Promise<T | null> {
  const live = interaction as PartnerPanelUpdateInteraction | null;
  if (!live || typeof live.deferUpdate !== 'function') return null;
  await live.deferUpdate().catch(() => undefined);
  try {
    const payload = await build();
    if (payload) {
      if (typeof live.editReply === 'function') await live.editReply(payload).catch(() => undefined);
      return payload;
    }
  } catch (error) {
    options.onError?.(error);
  }
  const notice = options.errorNotice ?? 'Mise à jour indisponible. Réessaie.';
  if (typeof live.followUp === 'function') {
    await live.followUp({ content: notice, ephemeral: true }).catch(() => undefined);
  }
  return null;
}
