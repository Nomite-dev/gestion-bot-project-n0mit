import { effectiveLifecycleStatus, type LifecycleStatus, type LifecycleWindow } from '@nomite/core';

/** Fenêtre courte anti-farm : deux modifications du même vote sont espacées sans minuterie. */
export const POLL_VOTE_COOLDOWN_MS = 2_000;
/** Réserve mémoire bornée du suivi des votes : jamais de croissance illimitée. */
export const POLL_VOTE_TRACKER_MAX = 500;

export type PollVoteDenyReason =
  | 'closed'
  | 'not-started'
  | 'invalid-user'
  | 'invalid-option'
  | 'duplicate'
  | 'rate-limited';

export interface PollVoteGuardInput extends LifecycleWindow {
  optionIndex: number;
  optionCount: number;
  userId: string;
  existingVotes: Record<string, number>;
  lastVoteAt?: number | null;
  now?: number;
  cooldownMs?: number;
}

export type PollVoteGuardResult =
  | { ok: true; status: 'active' }
  | { ok: false; reason: PollVoteDenyReason; status: LifecycleStatus };

/** Contrôle pur et borné d'un clic de vote : statut réel, option, voter unique et cooldown. */
export function checkPollVote(input: PollVoteGuardInput): PollVoteGuardResult {
  const now = input.now ?? Date.now();
  const status = effectiveLifecycleStatus(input, now);
  if (status === 'ended' || status === 'cancelled') return { ok: false, reason: 'closed', status };
  if (status === 'scheduled') return { ok: false, reason: 'not-started', status };
  if (!/^\d{5,30}$/.test(input.userId)) return { ok: false, reason: 'invalid-user', status };
  if (!Number.isInteger(input.optionIndex) || input.optionIndex < 0 || input.optionIndex >= input.optionCount) {
    return { ok: false, reason: 'invalid-option', status };
  }
  if (input.existingVotes[input.userId] === input.optionIndex) return { ok: false, reason: 'duplicate', status };
  const cooldownMs = input.cooldownMs ?? POLL_VOTE_COOLDOWN_MS;
  if (input.lastVoteAt !== null && input.lastVoteAt !== undefined && now - input.lastVoteAt < cooldownMs) {
    return { ok: false, reason: 'rate-limited', status };
  }
  return { ok: true, status: 'active' };
}

export function pollVoteDenyMessage(reason: PollVoteDenyReason): string {
  switch (reason) {
    case 'closed': return 'Ce sondage est terminé.';
    case 'not-started': return 'Ce sondage n’a pas encore commencé.';
    case 'invalid-user': return 'Impossible d’identifier ce votant.';
    case 'invalid-option': return 'Option invalide.';
    case 'duplicate': return 'Tu as déjà voté pour cette option.';
    case 'rate-limited': return 'Tu viens de voter : attends quelques secondes avant de modifier ton vote.';
  }
}

/** Suivi mémoire borné, sans intervalle ni boucle : les plus anciennes entrées sont évincées. */
export class PollVoteCooldown {
  private readonly entries = new Map<string, number>();

  constructor(private readonly maxEntries: number = POLL_VOTE_TRACKER_MAX) {}

  private key(pollId: string, userId: string): string {
    return pollId + ':' + userId;
  }

  lastVoteAt(pollId: string, userId: string): number | null {
    return this.entries.get(this.key(pollId, userId)) ?? null;
  }

  mark(pollId: string, userId: string, at: number = Date.now()): void {
    if (!Number.isFinite(at)) return;
    const key = this.key(pollId, userId);
    if (this.entries.has(key)) this.entries.delete(key);
    else if (this.entries.size >= Math.max(1, this.maxEntries)) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    this.entries.set(key, at);
  }

  get size(): number {
    return this.entries.size;
  }

  reset(): void {
    this.entries.clear();
  }
}
