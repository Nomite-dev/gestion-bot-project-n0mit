import { describe, expect, it } from 'vitest';
import { checkPollVote, PollVoteCooldown, POLL_VOTE_COOLDOWN_MS, pollVoteDenyMessage } from './guard';

const base = {
  status: 'active', startsAt: 1000, endsAt: 10_000, optionIndex: 2, optionCount: 3,
  userId: '123456789012345678', existingVotes: {}, lastVoteAt: null, now: 5000, cooldownMs: 2000,
};

describe('V2-66 — garde-fou anti-farm et statut des sondages', () => {
  it('autorise un vote actif dans la fenêtre et refuse les statuts fermés ou pas encore ouverts', () => {
    expect(checkPollVote(base)).toEqual({ ok: true, status: 'active' });
    expect(checkPollVote({ ...base, endsAt: 5000, now: 5000 })).toEqual({ ok: false, reason: 'closed', status: 'ended' });
    expect(checkPollVote({ ...base, status: 'cancelled' })).toEqual({ ok: false, reason: 'closed', status: 'cancelled' });
    expect(checkPollVote({ ...base, startsAt: 6000, status: 'active' })).toEqual({ ok: false, reason: 'not-started', status: 'scheduled' });
  });

  it('borne l’option et le votant, et refuse un doublon du même membre', () => {
    expect(checkPollVote({ ...base, optionIndex: 3 })).toMatchObject({ ok: false, reason: 'invalid-option' });
    expect(checkPollVote({ ...base, optionIndex: -1 })).toMatchObject({ ok: false, reason: 'invalid-option' });
    expect(checkPollVote({ ...base, userId: 'abc' })).toMatchObject({ ok: false, reason: 'invalid-user' });
    expect(checkPollVote({ ...base, existingVotes: { [base.userId]: 2 } })).toMatchObject({ ok: false, reason: 'duplicate' });
    expect(checkPollVote({ ...base, existingVotes: { [base.userId]: 0 }, lastVoteAt: 5000 - POLL_VOTE_COOLDOWN_MS })).toMatchObject({ ok: true });
  });

  it('applique un cooldown court sans boucle ni minuterie', () => {
    expect(checkPollVote({ ...base, existingVotes: { [base.userId]: 0 }, lastVoteAt: 5000 - 900 })).toEqual({ ok: false, reason: 'rate-limited', status: 'active' });
    expect(checkPollVote({ ...base, existingVotes: { [base.userId]: 0 }, lastVoteAt: 5000 - POLL_VOTE_COOLDOWN_MS })).toEqual({ ok: true, status: 'active' });
  });

  it('garde un suivi mémoire borné et isolé par sondage', () => {
    const cooldown = new PollVoteCooldown(2);
    cooldown.mark('pollA', '111111111111111111', 1000);
    cooldown.mark('pollB', '111111111111111111', 2000);
    expect(cooldown.size).toBe(2);
    cooldown.mark('pollC', '222222222222222222', 3000);
    expect(cooldown.size).toBe(2);
    expect(cooldown.lastVoteAt('pollA', '111111111111111111')).toBeNull();
    expect(cooldown.lastVoteAt('pollB', '111111111111111111')).toBe(2000);
    expect(cooldown.lastVoteAt('pollC', '222222222222222222')).toBe(3000);
    expect(pollVoteDenyMessage('rate-limited')).toContain('attends');
  });
});
