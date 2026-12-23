/**
 * V2-108 - panneau recapitulatif des extensions en Components V2.
 *
 * Le socle V2-105/106 reste la seule source du payload : conteneur type 17 +
 * texte type 10 borne a 4000 caracteres, le flag V2 restant confine dans
 * components-v2-compat. Le panneau historique (panel-kit) reste le repli
 * automatique, boutons d'action compris, sans aucune perte de fonction.
 */
import type { ActionRowBuilder, ButtonBuilder, MessageCreateOptions } from 'discord.js';
import { maskApiValue } from './bot-api-status';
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
import { buildExtensionsPanel, type ExtensionsPanelOptions } from './extensions-panel';
import { describeExtensionStatus, type ExtensionRuntime, type ExtensionRuntimeEntry } from './extension-registry';

export const EXTENSIONS_V2_TITLE = 'Extensions';
export const EXTENSIONS_V2_DOMAIN = 'administration';
/** Borne de securite : au-dela, la liste est tronquee par le Text Display. */
export const EXTENSIONS_V2_MAX_ENTRIES = 20;

/** Nettoie une valeur dynamique (nom, erreur) : une ligne, pas de secret, bornee. */
function safe(value: unknown, max = 120): string {
  return maskApiValue(value, max);
}

function entryLine(entry: ExtensionRuntimeEntry): string {
  const parts = [describeExtensionStatus(entry), entry.active ? 'active' : 'désactivée', safe(entry.health.label, 40)];
  if (entry.commands.length) parts.push(entry.commands.length + ' commande(s)');
  if (entry.error) parts.push('erreur : ' + safe(entry.error));
  return (entry.active ? '🟢 ' : '🔴 ') + '**' + safe(entry.name, 60) + '** · ' + parts.join(' · ');
}

/** Resume court, utilise comme description du repli embed. */
export function extensionsPanelV2Summary(runtime: ExtensionRuntime, options: ExtensionsPanelOptions = {}): string {
  const entries = runtime.snapshot(options.scope);
  const installed = entries.filter((entry) => entry.status === 'installed_default');
  const active = installed.filter((entry) => entry.active);
  return active.length + ' active(s) / ' + installed.length + ' installée(s) · ' + entries.length +
    ' référence(s) au registre · panneau manager des extensions';
}

/**
 * Rendu Components V2 du panneau recapitulatif des extensions.
 * Memes donnees que l'embed historique, 12 emojis Lucide via appEmoji, troncature 4000.
 */
export function buildExtensionsPanelV2Text(
  runtime: ExtensionRuntime,
  options: ExtensionsPanelOptions = {},
  maxLength: number = COMPONENTS_V2_MAX_TEXT_LENGTH,
): string {
  const entries = runtime.snapshot(options.scope);
  const quota = runtime.quota(options.plan ?? 'free', options.scope);
  const installed = entries.filter((entry) => entry.status === 'installed_default');
  const available = entries.filter((entry) => entry.status === 'available');
  const coming = entries.filter((entry) => entry.status === 'coming_soon');
  const invalid = entries.filter((entry) => entry.status === 'invalid');
  const active = installed.filter((entry) => entry.active);

  const lines: string[] = [];
  lines.push('### ' + appEmoji('administration', '🧩') + ' Extensions · ' + active.length +
    ' active(s) / ' + installed.length + ' installée(s)');
  lines.push('');
  lines.push('Panneau manager : active, désactive ou isole une extension sans interrompre le bot. ' +
    'Seules les extensions installées et actives sont visibles dans l’aide.');
  lines.push('');

  lines.push('### ' + appEmoji('serveur', '🏠') + ' Installées');
  if (!installed.length) lines.push('Aucune extension installée.');
  else for (const entry of installed.slice(0, EXTENSIONS_V2_MAX_ENTRIES)) lines.push(entryLine(entry));
  lines.push('');

  lines.push('### ' + appEmoji('outils', '🧰') + ' Disponibles');
  if (!available.length) lines.push('Aucune extension disponible.');
  else {
    for (const entry of available.slice(0, EXTENSIONS_V2_MAX_ENTRIES)) {
      lines.push('🧩 **' + safe(entry.name, 60) + '** · Disponible · installation au premier usage (' +
        (quota.premium ? 'Premium' : 'quota Free') + ')');
    }
  }

  if (coming.length) {
    lines.push('', '### ' + appEmoji('activite', '⏳') + ' Bientôt disponible');
    for (const entry of coming.slice(0, EXTENSIONS_V2_MAX_ENTRIES)) {
      lines.push('⏳ **' + safe(entry.name, 60) + '** · Bientôt disponible · non installable sans handler réel');
    }
  }

  if (invalid.length) {
    lines.push('', '### ' + appEmoji('moderation', '⚠️') + ' Invalide');
    for (const entry of invalid.slice(0, EXTENSIONS_V2_MAX_ENTRIES)) {
      lines.push('⚠️ **' + safe(entry.name, 60) + '** · Invalide' + (entry.error ? ' : ' + safe(entry.error) : ''));
    }
  }

  lines.push('', '### ' + appEmoji('owner', '🔑') + ' Quota');
  lines.push(quota.premium
    ? 'Premium : extensions illimitées · ' + quota.used + ' installée(s) comptabilisée(s)'
    : 'Gratuit : ' + quota.used + ' / ' + String(quota.limit) +
      ' extension comptabilisée · Partenariats gratuite et hors quota Free · Veille des statuts soumise au quota');

  lines.push('', '**Domaines de la charte** · ' +
    EMBED_DOMAINS.map((domain) => appEmoji(domain, EMBED_CHARTER[domain].emoji)).join(' '));

  return truncateComponentsV2Text(lines.join('\n'), maxLength);
}

/**
 * Payload V2 strict : uniquement le flag V2 et un seul conteneur, texte puis boutons.
 * Aucun content, embed, sticker ni poll (incompatibles avec le flag).
 */
export function buildExtensionsPanelV2Payload(
  runtime: ExtensionRuntime,
  options: ExtensionsPanelOptions = {},
  maxLength: number = COMPONENTS_V2_MAX_TEXT_LENGTH,
): MessageCreateOptions {
  const legacy = buildExtensionsPanel(runtime, options);
  const text = buildExtensionsPanelV2Text(runtime, options, maxLength);
  return buildComponentsV2TextPayload(text, {
    accentColor: embedCharterColor(EXTENSIONS_V2_DOMAIN),
    rows: (legacy.components ?? []) as unknown as ReadonlyArray<ActionRowBuilder<ButtonBuilder>>,
  });
}

export interface ExtensionsPanelDispatchOptions extends ComponentsV2DispatchOptions {
  /** Borne de troncature du rendu V2 (4000 par defaut). */
  maxLength?: number;
}

/**
 * Envoie ou met a jour le panneau des extensions en V2, avec repli garanti sur le
 * panneau embed historique si V2 est indisponible ou refuse par Discord.
 */
export async function sendExtensionsPanelWithV2Fallback(
  sender: (payload: MessageCreateOptions) => Promise<unknown>,
  runtime: ExtensionRuntime,
  options: ExtensionsPanelOptions = {},
  dispatch: ExtensionsPanelDispatchOptions = {},
): Promise<ComponentsV2DispatchResult> {
  const legacy = buildExtensionsPanel(runtime, options) as unknown as MessageCreateOptions;
  const spec: EmbedSpec = {
    title: EXTENSIONS_V2_TITLE,
    domain: EXTENSIONS_V2_DOMAIN,
    description: extensionsPanelV2Summary(runtime, options),
    v2Text: buildExtensionsPanelV2Text(runtime, options, dispatch.maxLength),
  };
  return sendSpecWithV2Fallback(sender, spec, legacy, {
    ...dispatch,
    category: dispatch.category ?? EXTENSIONS_V2_DOMAIN,
    v2Rows: (legacy.components ?? []) as unknown as ReadonlyArray<ActionRowBuilder<ButtonBuilder>>,
  });
}
