/**
 * V2-109 - centre d'aide en Components V2.
 *
 * Le socle V2-105/106 reste la seule source du payload : conteneur type 17 +
 * texte type 10 borne a 4000 caracteres, le marqueur V2 restant confine dans
 * components-v2-compat. L'aide historique (panel-kit) reste le repli
 * automatique, menus et boutons compris, sans aucune perte de fonction.
 */
import type { ActionRowBuilder, ButtonBuilder, MessageCreateOptions } from 'discord.js';
import type { EmbedSpec } from './commands';
import { appEmoji } from './app-emoji-views';
import {
  COMPONENTS_V2_MAX_TEXT_LENGTH,
  buildComponentsV2TextPayload,
  truncateComponentsV2Text,
} from './components-v2-compat';
import {
  sendSpecWithV2Fallback,
  type ComponentsV2DispatchOptions,
  type ComponentsV2DispatchResult,
} from './components-v2-response';
import { EMBED_CHARTER, EMBED_DOMAINS, embedCharterColor } from './embed-charter';
import { buildHelp, helpCategories, type HelpContext } from './help';

export const HELP_V2_TITLE = "Centre d'aide";
export const HELP_V2_DOMAIN = 'outils';
/** Borne du nombre de domaines affiches en pied de texte (les 12 de la charte). */
export const HELP_V2_CHARTER_ICONS = 12;

interface HelpEmbedLike {
  toJSON?: () => { title?: string; description?: string; footer?: { text?: string } };
  data?: { title?: string; description?: string; footer?: { text?: string } };
}

/** Extrait les textes de l'embed historique, sans dependre de son type concret. */
function embedTexts(payload: unknown): { title: string; description: string; footer: string } {
  const embed = ((payload as { embeds?: unknown[] } | null)?.embeds?.[0] ?? null) as HelpEmbedLike | null;
  const data = typeof embed?.toJSON === 'function' ? embed.toJSON() : (embed?.data ?? {});
  return {
    title: String(data.title ?? '').trim(),
    description: String(data.description ?? '').trim(),
    footer: String(data.footer?.text ?? '').trim(),
  };
}

/** Resume court, utilise comme description du repli embed. */
export function helpV2Summary(ctx: HelpContext, category?: string, page = 0): string {
  const rubriques = helpCategories(ctx).length;
  const vue = (category ?? '').trim() || 'accueil';
  return rubriques + ' rubriques · vue ' + vue + ' · page ' + (page + 1) + ' · préfixe ' + ctx.prefix +
    ' · plan ' + ctx.plan;
}

/**
 * Rendu Components V2 de l'aide : memes donnees que l'embed historique,
 * 12 emojis Lucide via appEmoji, troncature systematique a 4000 caracteres.
 */
export function buildHelpV2Text(
  ctx: HelpContext,
  category?: string,
  page = 0,
  maxLength: number = COMPONENTS_V2_MAX_TEXT_LENGTH,
): string {
  const { title, description, footer } = embedTexts(buildHelp(ctx, category, page));
  const lines: string[] = [];
  lines.push('### ' + (title || appEmoji('general', '📚') + ' ' + HELP_V2_TITLE));
  if (description) {
    lines.push('');
    lines.push(description);
  }
  if (footer) {
    lines.push('');
    lines.push('-# ' + footer);
  }
  lines.push('');
  lines.push('**Domaines de la charte** · ' +
    EMBED_DOMAINS.slice(0, HELP_V2_CHARTER_ICONS)
      .map((domain) => appEmoji(domain, EMBED_CHARTER[domain].emoji))
      .join(' '));
  return truncateComponentsV2Text(lines.join('\n'), maxLength);
}

/**
 * Payload V2 strict : uniquement le marqueur V2 et un seul conteneur, texte puis menus.
 * Aucun content, embed, sticker ni poll (incompatibles avec ce mode).
 */
export function buildHelpV2Payload(
  ctx: HelpContext,
  category?: string,
  page = 0,
  maxLength: number = COMPONENTS_V2_MAX_TEXT_LENGTH,
): MessageCreateOptions {
  const legacy = buildHelp(ctx, category, page);
  const text = buildHelpV2Text(ctx, category, page, maxLength);
  return buildComponentsV2TextPayload(text, {
    accentColor: embedCharterColor(HELP_V2_DOMAIN),
    rows: (legacy.components ?? []) as unknown as ReadonlyArray<ActionRowBuilder<ButtonBuilder>>,
  });
}

export interface HelpDispatchOptions extends ComponentsV2DispatchOptions {
  /** Borne de troncature du rendu V2 (4000 par defaut). */
  maxLength?: number;
}

/**
 * Envoie ou met a jour l'aide en V2, avec repli garanti sur le panneau embed
 * historique si le rendu V2 est indisponible ou refuse par Discord.
 */
export async function sendHelpWithV2Fallback(
  sender: (payload: MessageCreateOptions) => Promise<unknown>,
  ctx: HelpContext,
  category?: string,
  page = 0,
  dispatch: HelpDispatchOptions = {},
): Promise<ComponentsV2DispatchResult> {
  const legacy = buildHelp(ctx, category, page) as unknown as MessageCreateOptions;
  const spec: EmbedSpec = {
    title: HELP_V2_TITLE,
    domain: HELP_V2_DOMAIN,
    description: helpV2Summary(ctx, category, page),
    v2Text: buildHelpV2Text(ctx, category, page, dispatch.maxLength),
  };
  return sendSpecWithV2Fallback(sender, spec, legacy, {
    ...dispatch,
    category: dispatch.category ?? HELP_V2_DOMAIN,
    v2Rows: (legacy.components ?? []) as unknown as ReadonlyArray<ActionRowBuilder<ButtonBuilder>>,
  });
}
