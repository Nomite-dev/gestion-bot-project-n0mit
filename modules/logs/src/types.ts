/** Types partagés par les fonctions pures du module logs. */
export type LogKind = 'messages' | 'members' | 'salons' | 'moderation';
export type LogFlags = Record<LogKind, boolean>;
export interface LogGate {
  on: boolean;
  flags: LogFlags;
  logChannelId: string | null;
}
export type LogSkipReason = 'module-disabled' | 'category-disabled' | 'no-log-channel' | 'ignored-channel';
export type LogDecision = { log: true; channelId: string } | { log: false; reason: LogSkipReason };
