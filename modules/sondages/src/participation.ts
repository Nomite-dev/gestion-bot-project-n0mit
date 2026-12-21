export const POLL_VOTE_PREFIX = 'poll:vote:';
export function pollVoteId(pollId: string, optionIndex: number): string { return POLL_VOTE_PREFIX + pollId + ':' + optionIndex; }
export function parsePollVote(customId: string): { pollId: string; optionIndex: number } | null {
  if (!customId.startsWith(POLL_VOTE_PREFIX)) return null;
  const parts = customId.slice(POLL_VOTE_PREFIX.length).split(':');
  if (parts.length !== 2) return null;
  const pollId = parts[0] ?? '';
  const optionIndex = Number(parts[1]);
  if (!/^\d{5,30}$/.test(pollId) || !Number.isInteger(optionIndex) || optionIndex < 0) return null;
  return { pollId, optionIndex };
}
export function normalizeVotes(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [userId, value] of Object.entries(raw as Record<string, unknown>)) {
    const idx = Number(value);
    if (/^\d{5,30}$/.test(userId) && Number.isInteger(idx) && idx >= 0) out[userId] = idx;
  }
  return out;
}
export function voteCounts(options: string[], votes: Record<string, number>): number[] {
  const counts = options.map(() => 0);
  for (const idx of Object.values(votes)) if (idx >= 0 && idx < counts.length) counts[idx] = (counts[idx] ?? 0) + 1;
  return counts;
}
export function formatPollResults(options: string[], votes: Record<string, number>): string {
  const counts = voteCounts(options, votes);
  const total = counts.reduce((a, b) => a + b, 0);
  return options.map((option, i) => {
    const pct = total ? Math.round(((counts[i] ?? 0) / total) * 100) : 0;
    return (i + 1) + '. ' + option + ' — ' + pct + ' % (' + (counts[i] ?? 0) + ')';
  }).join('\n');
}
