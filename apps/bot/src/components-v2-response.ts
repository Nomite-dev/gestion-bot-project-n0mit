import type { ActionRowBuilder, ButtonBuilder, MessageCreateOptions } from 'discord.js';
import type { EmbedSpec } from './commands';
import { embedCharterColor } from './embed-charter';
import {
  buildComponentsV2TextPayload,
  componentsV2Compatibility,
  truncateComponentsV2Text,
} from './components-v2-compat';

export type ComponentsV2FallbackReason = 'absent' | 'incompatible' | 'refuse';

export interface ComponentsV2FallbackInfo {
  reason: ComponentsV2FallbackReason;
  error?: unknown;
}

export interface ComponentsV2DispatchResult {
  mode: 'v2' | 'legacy';
  reason?: ComponentsV2FallbackReason;
  error?: unknown;
}

export interface ComponentsV2DispatchOptions {
  category?: string;
  onFallback?: (info: ComponentsV2FallbackInfo) => void;
  /** V2-108 : rangees d'actions conservees dans le payload V2 (boutons de panneau). */
  v2Rows?: ReadonlyArray<ActionRowBuilder<ButtonBuilder>>;
}

/** Construit le payload V2 d'une reponse de commande ; null si la vue n'a pas de rendu V2. */
export function buildSpecV2Payload(
  spec: EmbedSpec,
  category?: string,
  rows?: ReadonlyArray<ActionRowBuilder<ButtonBuilder>>,
): MessageCreateOptions | null {
  if (typeof spec.v2Text !== 'string') return null;
  const text = truncateComponentsV2Text(spec.v2Text);
  if (!text) return null;
  try {
    return buildComponentsV2TextPayload(text, {
      accentColor: embedCharterColor(category ?? spec.domain ?? spec.title),
      rows,
    });
  } catch {
    return null;
  }
}

/**
 * Envoie une reponse de commande en V2 quand la vue en fournit, sinon en embed.
 * Un payload V2 refuse (ou un client sans support V2) ne casse jamais la commande :
 * l'embed historique, deja present dans spec, est envoye automatiquement a la place.
 */
export async function sendSpecWithV2Fallback(
  sender: (payload: MessageCreateOptions) => Promise<unknown>,
  spec: EmbedSpec,
  legacyPayload: MessageCreateOptions,
  options: ComponentsV2DispatchOptions = {},
): Promise<ComponentsV2DispatchResult> {
  const v2Payload = buildSpecV2Payload(spec, options.category, options.v2Rows);
  if (!v2Payload) {
    await sender(legacyPayload);
    return { mode: 'legacy', reason: 'absent' };
  }
  if (!componentsV2Compatibility().available) {
    options.onFallback?.({ reason: 'incompatible' });
    await sender(legacyPayload);
    return { mode: 'legacy', reason: 'incompatible' };
  }
  try {
    await sender(v2Payload);
    return { mode: 'v2' };
  } catch (error) {
    options.onFallback?.({ reason: 'refuse', error });
    await sender(legacyPayload);
    return { mode: 'legacy', reason: 'refuse', error };
  }
}
