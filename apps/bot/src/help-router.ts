import { ActionRowBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } from 'discord.js';
import { HELP_SELECT_IDS } from './help-interactions';
import type { PanelPayload } from './panel-kit';

export const HELP_SEARCH_MODAL_ID = 'aide:search_modal';
export const HELP_ERROR_NOTICE = "Impossible d'ouvrir cette rubrique d'aide. Réessaie.";

export interface HelpRouterInteractionLike {
  customId?: string | null;
  guild?: unknown;
  values?: string[];
  fields?: { getTextInputValue(id: string): string };
  isStringSelectMenu?: () => boolean;
  isButton?: () => boolean;
  isModalSubmit?: () => boolean;
  update?: (payload: unknown) => Promise<unknown>;
  deferUpdate?: () => Promise<unknown>;
  editReply?: (payload: unknown) => Promise<unknown>;
  deferReply?: (options?: unknown) => Promise<unknown>;
  reply?: (payload: unknown) => Promise<unknown>;
  followUp?: (payload: unknown) => Promise<unknown>;
  showModal?: (modal: unknown) => Promise<unknown>;
  message?: { delete?: () => Promise<unknown> };
}

export interface HelpRouterDeps {
  buildFor: (interaction: HelpRouterInteractionLike, category?: string, page?: number) => Promise<PanelPayload | null>;
  /** V2-109 : repli embed garanti si le panneau V2 est refuse par Discord. */
  fallbackFor?: (interaction: HelpRouterInteractionLike, category?: string, page?: number) => Promise<PanelPayload | null>;
  searchFor: (interaction: HelpRouterInteractionLike, query: string) => Promise<PanelPayload | null>;
  onError?: (step: string, error: unknown) => void;
}

async function notifyError(interaction: HelpRouterInteractionLike, deps: HelpRouterDeps, step: string, error: unknown): Promise<void> {
  if (error !== undefined) deps.onError?.(step, error);
  try {
    if (typeof interaction.followUp === 'function') {
      await interaction.followUp({ content: HELP_ERROR_NOTICE, ephemeral: true });
      return;
    }
  } catch (followUpError) {
    deps.onError?.(step + ':followUp', followUpError);
  }
  try {
    if (typeof interaction.reply === 'function') await interaction.reply({ content: HELP_ERROR_NOTICE, ephemeral: true });
  } catch (replyError) {
    deps.onError?.(step + ':reply', replyError);
  }
}

/**
 * Applique un panneau d'aide : interaction.update() en un seul aller-retour.
 * Si update est indisponible ou refusé, repli sur deferUpdate + editReply.
 * Aucune erreur Discord n'est avalée : elle est journalisée puis signalée en éphémère.
 */
async function present(
  interaction: HelpRouterInteractionLike,
  deps: HelpRouterDeps,
  step: string,
  build: () => Promise<PanelPayload | null>,
  fallback?: () => Promise<PanelPayload | null>,
): Promise<boolean> {
  let payload: PanelPayload | null = null;
  try {
    payload = await build();
  } catch (error) {
    await notifyError(interaction, deps, step + ':build', error);
    return false;
  }
  if (!payload) {
    await notifyError(interaction, deps, step + ':empty', undefined);
    return false;
  }
  if (typeof interaction.update === 'function') {
    try {
      await interaction.update(payload);
      return true;
    } catch (error) {
      deps.onError?.(step + ':update', error);
    }
  }
  try {
    if (typeof interaction.deferUpdate === 'function') await interaction.deferUpdate().catch(() => undefined);
    if (typeof interaction.editReply === 'function') {
      await interaction.editReply(payload);
      return true;
    }
  } catch (error) {
    deps.onError?.(step + ':editReply', error);
  }
  if (fallback) {
    try {
      const legacy = await fallback();
      if (legacy) {
        if (typeof interaction.update === 'function') {
          try {
            await interaction.update(legacy);
            return true;
          } catch (error) {
            deps.onError?.(step + ':fallbackUpdate', error);
          }
        }
        if (typeof interaction.editReply === 'function') {
          await interaction.editReply(legacy);
          return true;
        }
      }
    } catch (error) {
      deps.onError?.(step + ':fallback', error);
    }
  }
  await notifyError(interaction, deps, step + ':failed', undefined);
  return false;
}

/** Routeur réel des interactions d'aide : sélecteurs, pagination, recherche, fermeture. */
export async function routeHelpInteraction(deps: HelpRouterDeps, interaction: unknown): Promise<boolean> {
  const live = (interaction ?? null) as HelpRouterInteractionLike | null;
  if (!live) return false;
  const customId = String(live.customId ?? '');
  if (!customId.startsWith('aide:')) return false;

  if (typeof live.isStringSelectMenu === 'function' && live.isStringSelectMenu()) {
    if (!(HELP_SELECT_IDS as readonly string[]).includes(customId)) return false;
    if (!live.guild) return false;
    const raw = Array.isArray(live.values) ? live.values[0] : undefined;
    const choice = String(raw ?? '').trim();
    if (!choice) {
      await notifyError(live, deps, 'select:empty-value', undefined);
      return true;
    }
    const fallback = deps.fallbackFor ? () => deps.fallbackFor!(live, choice, 0) : undefined;
    await present(live, deps, 'select', () => deps.buildFor(live, choice, 0), fallback);
    return true;
  }

  if (typeof live.isModalSubmit === 'function' && live.isModalSubmit()) {
    if (customId !== HELP_SEARCH_MODAL_ID) return false;
    if (!live.guild) return true;
    let query = '';
    try {
      query = String(live.fields?.getTextInputValue('q') ?? '').trim();
    } catch (error) {
      deps.onError?.('search:field', error);
    }
    if (!query) {
      await notifyError(live, deps, 'search:empty', undefined);
      return true;
    }
    try {
      if (typeof live.deferReply === 'function') await live.deferReply({ ephemeral: true });
      const payload = await deps.searchFor(live, query);
      if (payload && typeof live.editReply === 'function') {
        await live.editReply({ embeds: payload.embeds });
        return true;
      }
    } catch (error) {
      deps.onError?.('search', error);
    }
    await notifyError(live, deps, 'search:failed', undefined);
    return true;
  }

  if (typeof live.isButton === 'function' && live.isButton()) {
    if (customId === 'aide:home') {
      if (!live.guild) return false;
      const fallback = deps.fallbackFor ? () => deps.fallbackFor!(live) : undefined;
      await present(live, deps, 'home', () => deps.buildFor(live), fallback);
      return true;
    }
    if (customId === 'aide:close') {
      const target = live.message;
      if (target && typeof target.delete === 'function') {
        try {
          await target.delete();
          return true;
        } catch (error) {
          deps.onError?.('close:delete', error);
        }
      }
      try {
        if (typeof live.update === 'function') await live.update({ embeds: [], components: [] });
      } catch (error) {
        deps.onError?.('close:update', error);
      }
      return true;
    }
    if (customId === 'aide:search') {
      if (!live.guild) return false;
      try {
        if (typeof live.showModal !== 'function') return true;
        const modal = new ModalBuilder().setCustomId(HELP_SEARCH_MODAL_ID).setTitle('Rechercher une commande');
        modal.addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder()
              .setCustomId('q')
              .setLabel('Mot cle, commande ou description')
              .setStyle(TextInputStyle.Short)
              .setMaxLength(60)
              .setRequired(true),
          ),
        );
        await live.showModal(modal);
      } catch (error) {
        deps.onError?.('search:modal', error);
      }
      return true;
    }
    if (customId.startsWith('aide:nav:')) {
      if (!live.guild) return false;
      const parts = customId.split(':');
      const viewKey = parts[2] ?? '';
      const requestedPage = Number(parts[3] ?? '0');
      if (!viewKey) return false;
      const page = Number.isFinite(requestedPage) && requestedPage > 0 ? Math.floor(requestedPage) : 0;
      const fallback = deps.fallbackFor ? () => deps.fallbackFor!(live, viewKey, page) : undefined;
      await present(live, deps, 'nav', () => deps.buildFor(live, viewKey, page), fallback);
      return true;
    }
    return false;
  }

  return false;
}
