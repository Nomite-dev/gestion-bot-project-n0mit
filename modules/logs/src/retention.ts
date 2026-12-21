/** Rétention et purge bornée des messages de journal Discord. */
export const LOG_RETENTION_MIN_DAYS = 7;
export const LOG_RETENTION_MAX_DAYS = 365;
export const LOG_RETENTION_DEFAULT_DAYS = 90;
export const LOG_PURGE_MAX_DELETE = 100;
export const LOG_PURGE_FETCH_LIMIT = 200;
export const LOG_PURGE_INTERVAL_MS = 6 * 60 * 60 * 1000;

export function clampLogRetentionDays(value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : LOG_RETENTION_DEFAULT_DAYS;
  return Math.max(LOG_RETENTION_MIN_DAYS, Math.min(LOG_RETENTION_MAX_DAYS, n));
}

export interface PurgeableLogMessage {
  id: string;
  createdTimestamp: number;
  pinned?: boolean;
  delete(): Promise<unknown>;
}

export interface LogPurgePlan {
  retentionDays: number;
  cutoff: number;
  scanned: number;
  kept: number;
  pinned: number;
  truncated: boolean;
  messages: PurgeableLogMessage[];
}

/** Sélectionne au plus maxDelete messages plus anciens que la rétention, hors messages épinglés. */
export function planLogPurge(
  messages: readonly PurgeableLogMessage[],
  options: { now: number; retentionDays: unknown; maxDelete?: number },
): LogPurgePlan {
  const retentionDays = clampLogRetentionDays(options.retentionDays);
  const cutoff = options.now - retentionDays * 24 * 60 * 60 * 1000;
  const maxDelete = Math.max(1, Math.min(LOG_PURGE_MAX_DELETE, Math.trunc(options.maxDelete ?? LOG_PURGE_MAX_DELETE)));
  const eligible = messages
    .filter((m) => !m.pinned && m.createdTimestamp < cutoff)
    .sort((a, b) => a.createdTimestamp - b.createdTimestamp);
  const selected = eligible.slice(0, maxDelete);
  const pinned = messages.filter((m) => Boolean(m.pinned)).length;
  return {
    retentionDays,
    cutoff,
    scanned: messages.length,
    kept: messages.length - selected.length,
    pinned,
    truncated: eligible.length > selected.length,
    messages: selected,
  };
}

export interface PurgeLogChannelLike {
  messages: {
    fetch(options: { limit: number }): Promise<{ values(): Iterable<PurgeableLogMessage> }>;
  };
}

export interface LogPurgeResult {
  channelId: string;
  scanned: number;
  deleted: number;
  failed: number;
  kept: number;
  pinned: number;
  truncated: boolean;
  retentionDays: number;
}

/** Purge un salon de journal de façon bornée : au plus 100 suppressions par passage. */
export async function purgeOldLogMessages(input: {
  channel: PurgeLogChannelLike;
  channelId: string;
  now?: number;
  retentionDays: unknown;
  maxDelete?: number;
  fetchLimit?: number;
}): Promise<LogPurgeResult> {
  const limit = Math.max(1, Math.min(LOG_PURGE_FETCH_LIMIT, Math.trunc(input.fetchLimit ?? LOG_PURGE_FETCH_LIMIT)));
  const fetched = await input.channel.messages.fetch({ limit });
  const messages = [...fetched.values()];
  const plan = planLogPurge(messages, {
    now: input.now ?? Date.now(),
    retentionDays: input.retentionDays,
    maxDelete: input.maxDelete,
  });
  let deleted = 0;
  let failed = 0;
  for (const message of plan.messages) {
    try {
      await message.delete();
      deleted += 1;
    } catch {
      failed += 1;
    }
  }
  return {
    channelId: input.channelId,
    scanned: plan.scanned,
    deleted,
    failed,
    kept: plan.kept,
    pinned: plan.pinned,
    truncated: plan.truncated,
    retentionDays: plan.retentionDays,
  };
}
