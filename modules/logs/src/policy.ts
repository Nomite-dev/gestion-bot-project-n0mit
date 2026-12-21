/** Règles pures de décision du journal : filtres, routage multi-salons, boucles et audit. */
import { allLogChannels, resolveLogChannel } from '@nomite/core';
import type { LogDecision, LogGate, LogKind, LogRouteOptions } from './types';

export type { LogDecision, LogGate, LogKind } from './types';

/** Vrai si l'un des salons concernés figure dans la liste des salons ignorés. */
export function isIgnoredChannel(
  channels: readonly (string | null | undefined)[],
  ignored: readonly string[],
): boolean {
  if (!ignored.length) return false;
  const set = new Set(ignored);
  return channels.some((c) => typeof c === 'string' && c.length > 0 && set.has(c));
}

function categoryOf(kind: LogKind, category: LogRouteOptions['category']): 'moderation' | 'messages' | 'members' | 'vocal' | null {
  if (category) return category;
  if (kind === 'moderation' || kind === 'messages' || kind === 'members') return kind;
  return null;
}

export function decideLog(
  gate: LogGate,
  kind: LogKind,
  options: { channels?: readonly (string | null | undefined)[]; ignoredChannels?: readonly string[]; category?: LogRouteOptions['category'] } = {},
): LogDecision {
  if (!gate.on) return { log: false, reason: 'module-disabled' };
  if (!gate.flags[kind]) return { log: false, reason: 'category-disabled' };
  if (isIgnoredChannel(options.channels ?? [], options.ignoredChannels ?? [])) {
    return { log: false, reason: 'ignored-channel' };
  }
  const routing = { routes: gate.channels, legacyChannelId: gate.logChannelId };
  const channelId = resolveLogChannel(routing, categoryOf(kind, options.category));
  if (!channelId) return { log: false, reason: 'no-log-channel' };
  if (kind === 'messages') {
    const destinations = allLogChannels(routing);
    const sources = options.channels ?? [];
    if (sources.some((source) => typeof source === 'string' && destinations.includes(source))) {
      return { log: false, reason: 'log-channel-loop' };
    }
  }
  return { log: true, channelId };
}

/** Décrit l'apparition, la levée, la prolongation ou la réduction d'une exclusion temporaire. */
export function timeoutChange(
  before: number | null | undefined,
  after: number | null | undefined,
  now = Date.now(),
): string | null {
  const b = typeof before === 'number' && before > now ? before : null;
  const a = typeof after === 'number' && after > now ? after : null;
  if (!b && !a) return null;
  const until = (t: number) => `<t:${Math.floor(t / 1000)}:f>`;
  if (!b && a) return `Exclu temporairement jusqu'au ${until(a)}`;
  if (b && !a) return 'Exclusion temporaire levée';
  if (b && a && b !== a) {
    return a > b
      ? `Exclusion temporaire prolongée jusqu'au ${until(a)}`
      : `Exclusion temporaire raccourcie jusqu'au ${until(a)}`;
  }
  return null;
}

export interface AuditCandidate {
  targetId: string | null;
  createdTimestamp: number;
  executorId: string | null;
  reason?: string | null;
}

/** Retient l'entrée d'audit la plus récente pour la cible, avec un auteur, dans la fenêtre donnée. */
export function pickAuditEntry<T extends AuditCandidate>(
  entries: readonly T[],
  targetId: string,
  now = Date.now(),
  windowMs = 10_000,
): T | null {
  let best: T | null = null;
  for (const entry of entries) {
    if (entry.targetId !== targetId) continue;
    if (typeof entry.executorId !== 'string' || !entry.executorId) continue;
    if (Math.abs(now - entry.createdTimestamp) > windowMs) continue;
    if (!best || entry.createdTimestamp > best.createdTimestamp) best = entry;
  }
  return best;
}
