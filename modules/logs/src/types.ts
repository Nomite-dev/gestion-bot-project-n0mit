/** Types partagés par les fonctions pures du module logs. */
import type { LogRouteCategory, LogRoutes } from '@nomite/core';

export type LogKind = 'messages' | 'members' | 'salons' | 'moderation';
export type LogFlags = Record<LogKind, boolean>;
export interface LogGate {
  on: boolean;
  flags: LogFlags;
  logChannelId: string | null;
  /** Salons dédiés par catégorie (modération, messages, membres, vocal). */
  channels?: LogRoutes;
}
export type LogSkipReason = 'module-disabled' | 'category-disabled' | 'no-log-channel' | 'ignored-channel' | 'log-channel-loop';
export type LogDecision = { log: true; channelId: string } | { log: false; reason: LogSkipReason };
export interface LogRouteOptions {
  category?: LogRouteCategory | null;
}
