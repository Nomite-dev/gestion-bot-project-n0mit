import { describe, expect, it } from 'vitest';
import { SETUP_VERSION, setupNoticeDecision } from './onboarding';

describe('onboarding post-MAJ — déduplication persistée', () => {
  it('initialise un serveur jamais configuré', () => {
    expect(setupNoticeDecision(0, false)).toBe('initialize');
    expect(setupNoticeDecision(0, true)).toBe('initialize');
  });
  it('notifie une seule fois par version et déduplique ensuite', () => {
    expect(setupNoticeDecision(1, false, 2)).toBe('notify');
    expect(setupNoticeDecision(1, true, 2)).toBe('deduped');
    expect(setupNoticeDecision(SETUP_VERSION, false)).toBe('up-to-date');
  });
});
