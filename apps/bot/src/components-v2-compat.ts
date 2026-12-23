/**
 * V2-105 - socle de compatibilite Components V2 (discord.js >= 14.19.0).
 * Aucune vue n'est migree ici : ce module verifie les primitives reelles et
 * construit un conteneur de texte minimal, testable avant toute migration.
 */
import {
  ActionRowBuilder,
  ButtonBuilder,
  ContainerBuilder,
  FileBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  SectionBuilder,
  SeparatorBuilder,
  TextDisplayBuilder,
  ThumbnailBuilder,
  version,
} from 'discord.js';

export const COMPONENTS_V2_MIN_DISCORD_JS = '14.19.0';
export const COMPONENTS_V2_FLAG = 1 << 15;
export const COMPONENTS_V2_MAX_TEXT_LENGTH = 4000;

export interface ComponentsV2Compatibility {
  available: boolean;
  version: string;
  minimumVersion: string;
  flag: number;
  flagMatches: boolean;
  missingBuilders: string[];
}

export interface ComponentsV2TextContainerOptions {
  accentColor?: number;
  spoiler?: boolean;
  /** V2-108 : rangees d'actions (boutons de panneau) rendues dans le meme Container. */
  rows?: ReadonlyArray<ActionRowBuilder<ButtonBuilder>>;
}

/** Compare une version discord.js (x.y.z, suffixe tolere) a un plancher semver simple. */
export function parseDiscordVersion(input: string): [number, number, number] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(input ?? '').trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function isDiscordVersionAtLeast(actual: string, minimum: string): boolean {
  const a = parseDiscordVersion(actual);
  const m = parseDiscordVersion(minimum);
  if (!a || !m) return false;
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== m[i]) return (a[i] ?? 0) > (m[i] ?? 0);
  }
  return true;
}

const REQUIRED_V2_BUILDERS = {
  ContainerBuilder,
  TextDisplayBuilder,
  SectionBuilder,
  SeparatorBuilder,
  ThumbnailBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  FileBuilder,
} as const;

/** Sonde non intrusive : version installee, flag Discord et constructeurs V2 reellement exportes. */
export function componentsV2Compatibility(): ComponentsV2Compatibility {
  const missingBuilders = Object.entries(REQUIRED_V2_BUILDERS)
    .filter(([, builder]) => typeof builder !== 'function')
    .map(([name]) => name);
  const flagMatches = MessageFlags.IsComponentsV2 === COMPONENTS_V2_FLAG;
  const versionOk = isDiscordVersionAtLeast(version, COMPONENTS_V2_MIN_DISCORD_JS);
  return {
    available: versionOk && flagMatches && missingBuilders.length === 0,
    version,
    minimumVersion: COMPONENTS_V2_MIN_DISCORD_JS,
    flag: MessageFlags.IsComponentsV2,
    flagMatches,
    missingBuilders,
  };
}

/** Tronque un texte pour respecter la limite Discord de 4000 caracteres par Text Display. */
export function truncateComponentsV2Text(
  input: string,
  maxLength: number = COMPONENTS_V2_MAX_TEXT_LENGTH,
): string {
  const raw = String(input ?? '').trim();
  const requested = Number.isFinite(maxLength) ? Math.trunc(maxLength) : COMPONENTS_V2_MAX_TEXT_LENGTH;
  const limit = Math.max(1, Math.min(COMPONENTS_V2_MAX_TEXT_LENGTH, requested));
  if (raw.length <= limit) return raw;
  if (limit === 1) return '…';
  return raw.slice(0, limit - 1).trimEnd() + '…';
}

/** Construit un Container V2 (type 17) contenant un seul Text Display borne a 4000 caracteres. */
export function buildComponentsV2TextContainer(
  text: string,
  options: ComponentsV2TextContainerOptions = {},
): ContainerBuilder {
  const content = String(text ?? '').trim();
  if (!content) throw new Error('texte Components V2 vide');
  if (content.length > COMPONENTS_V2_MAX_TEXT_LENGTH) throw new Error('texte Components V2 hors limite');
  const container = new ContainerBuilder().addTextDisplayComponents(
    new TextDisplayBuilder().setContent(content),
  );
  if (typeof options.accentColor === 'number' && Number.isFinite(options.accentColor)) {
    container.setAccentColor(Math.max(0, Math.min(0xffffff, Math.trunc(options.accentColor))));
  }
  if (options.spoiler === true) container.setSpoiler(true);
  const rows = options.rows;
  if (Array.isArray(rows) && rows.length > 0) {
    container.addActionRowComponents(...(rows as ActionRowBuilder<ButtonBuilder>[]));
  }
  return container;
}

/**
 * Payload pret pour un envoi V2 : uniquement flags IsComponentsV2 + components.
 * Aucun content, embed, sticker ni poll n'est ajoute (incompatibles avec le flag).
 */
/**
 * V2-107 : conserve un flag supplementaire (typiquement Ephemeral) sur une reponse
 * deja en Components V2, sans exposer le flag V2 hors de ce module.
 */
export function payloadWithComponentsV2Ephemeral<T extends { flags?: unknown }>(
  payload: T,
): T & { flags: number } {
  const raw = payload.flags as number | undefined;
  const flags = raw === MessageFlags.IsComponentsV2
    ? MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral
    : MessageFlags.Ephemeral;
  return { ...payload, flags } as unknown as T & { flags: number };
}

export function buildComponentsV2TextPayload(
  text: string,
  options: ComponentsV2TextContainerOptions = {},
) {
  return {
    flags: MessageFlags.IsComponentsV2,
    components: [buildComponentsV2TextContainer(text, options)],
  } as const;
}
