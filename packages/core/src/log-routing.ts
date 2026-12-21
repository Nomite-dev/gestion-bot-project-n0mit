/** Routage multi-salons des journaux et garde-fous anti-boucle, sans dépendance Discord. */
export const LOG_ROUTE_CATEGORIES = ['moderation', 'messages', 'members', 'vocal'] as const;
export type LogRouteCategory = (typeof LOG_ROUTE_CATEGORIES)[number];
export type LogRoutes = Partial<Record<LogRouteCategory, string>>;

const cleanId = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const id = value.trim();
  return id.length > 0 && id.length <= 32 ? id : null;
};

/** Normalise une carte de salons par catégorie, en ignorant les entrées invalides. */
export function normalizeLogRoutes(raw: unknown): LogRoutes {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const source = raw as Record<string, unknown>;
  const out: LogRoutes = {};
  for (const category of LOG_ROUTE_CATEGORIES) {
    const id = cleanId(source[category]);
    if (id) out[category] = id;
  }
  return out;
}

export interface LogRoutingInput {
  routes?: LogRoutes | null;
  legacyChannelId?: string | null;
}

/** Résout le salon d'une catégorie : salon dédié d'abord, salon général historique sinon. */
export function resolveLogChannel(input: LogRoutingInput, category?: LogRouteCategory | null): string | null {
  const dedicated = category ? cleanId(input.routes?.[category]) : null;
  if (dedicated) return dedicated;
  return cleanId(input.legacyChannelId);
}

/** Tous les salons qui reçoivent des journaux pour un serveur. */
export function allLogChannels(input: LogRoutingInput): string[] {
  const ids = new Set<string>();
  const general = cleanId(input.legacyChannelId);
  if (general) ids.add(general);
  for (const category of LOG_ROUTE_CATEGORIES) {
    const id = cleanId(input.routes?.[category]);
    if (id) ids.add(id);
  }
  return [...ids];
}

export interface LogLoopMessageInput {
  authorId?: string | null;
  botId?: string | null;
  system?: boolean | null;
  hasContent?: boolean;
  hasEmbed?: boolean;
  channelId?: string | null;
  logChannelIds?: readonly string[];
  messageId?: string | null;
  recentJournalMessageIds?: readonly string[];
}

/**
 * Vrai si un message ne doit jamais être re-journalisé : message du bot, message système,
 * embed seul de journal, message posté dans un salon de journal ou message déjà journalisé.
 */
export function isLogLoopMessage(input: LogLoopMessageInput): boolean {
  if (input.authorId && input.botId && input.authorId === input.botId) return true;
  if (input.system) return true;
  if (!input.hasContent && input.hasEmbed) return true;
  if (input.channelId && input.logChannelIds?.includes(input.channelId)) return true;
  if (input.messageId && input.recentJournalMessageIds?.includes(input.messageId)) return true;
  return false;
}
