import type { StringSelectMenuInteraction } from 'discord.js';

export const HELP_SELECT_IDS = ['aide:cat', 'aide:sub'] as const;

export function isHelpSelectId(customId: string): boolean {
  return (HELP_SELECT_IDS as readonly string[]).includes(customId);
}

interface HelpSelectKindLike {
  customId?: string | null;
  isStringSelectMenu?: () => boolean;
  isChannelSelectMenu?: () => boolean;
}

/** Seuls les StringSelectMenu d'aide sont acceptés, jamais un ChannelSelectMenu. */
export function isHelpSelectInteraction(interaction: unknown): interaction is StringSelectMenuInteraction {
  const live = interaction as HelpSelectKindLike | null;
  if (!live || !isHelpSelectId(String(live.customId ?? ''))) return false;
  if (typeof live.isChannelSelectMenu === 'function' && live.isChannelSelectMenu()) return false;
  return typeof live.isStringSelectMenu === 'function' && live.isStringSelectMenu();
}

interface HelpSelectAckLike {
  deferUpdate?: () => Promise<unknown>;
  editReply?: (payload: unknown) => Promise<unknown>;
  followUp?: (payload: { content: string; ephemeral: boolean }) => Promise<unknown>;
}

/** Acquitte immédiatement le clic de catégorie puis édite le panneau d'aide. */
export async function ackHelpSelectThenEdit<T>(
  interaction: unknown,
  build: () => Promise<T | null>,
): Promise<T | null> {
  const live = interaction as HelpSelectAckLike | null;
  if (!live || typeof live.deferUpdate !== 'function') return null;
  await live.deferUpdate().catch(() => undefined);
  try {
    const payload = await build();
    if (payload) {
      if (typeof live.editReply === 'function') await live.editReply(payload).catch(() => undefined);
      return payload;
    }
  } catch {
    /* erreur silencieuse côté interaction, signalée ci-dessous sans laisser expirer */
  }
  if (typeof live.followUp === 'function') {
    await live.followUp({ content: "Impossible d'ouvrir cette rubrique d'aide. Réessaie.", ephemeral: true }).catch(() => undefined);
  }
  return null;
}
