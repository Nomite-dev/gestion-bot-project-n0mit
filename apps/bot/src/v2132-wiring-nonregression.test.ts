import { describe, expect, it } from 'vitest';
import * as rulesWiring from './automation-rules-wiring';
import * as macrosWiring from './staff-macros-wiring';
import * as announcementWiring from './announcement-wiring';
import * as reputationWiring from './reputation-wiring';
import * as selfCheckWiring from './module-selfcheck-wiring';
import { RULE_PREVIEW_MAX } from './automation-rules';
import { STAFF_MACRO_PREVIEW_MAX } from './staff-macros';
import { ANNOUNCEMENT_PLANNER_PREVIEW_MAX } from './announcement-planner';
import { REPUTATION_PREVIEW_MAX } from './member-reputation';
import { SELFCHECK_PREVIEW_MAX } from './module-selfcheck';

describe('V2-132 durcissement non-regression du cablage 0.7.1', () => {
  it('expose les points d entree attendus par le runtime', () => {
    expect(typeof rulesWiring.createConditionalRulesRuntime).toBe('function');
    expect(typeof rulesWiring.conditionalRulesFromDefinitions).toBe('function');
    expect(typeof rulesWiring.ruleFactsFromMessage).toBe('function');
    expect(typeof macrosWiring.createStaffMacroRegistry).toBe('function');
    expect(typeof macrosWiring.sendStaffMacroReply).toBe('function');
    expect(typeof announcementWiring.createAnnouncementDispatchRuntime).toBe('function');
    expect(typeof announcementWiring.channelAccessFromDiscord).toBe('function');
    expect(typeof reputationWiring.createReputationRegistry).toBe('function');
    expect(typeof reputationWiring.sendReputationPreview).toBe('function');
    expect(typeof selfCheckWiring.buildRuntimeSelfCheck).toBe('function');
    expect(typeof selfCheckWiring.selfCheckSnapshot).toBe('function');
  });

  it('conserve la borne de 4 000 caracteres dans chaque moteur', () => {
    expect(RULE_PREVIEW_MAX).toBe(4000);
    expect(STAFF_MACRO_PREVIEW_MAX).toBe(4000);
    expect(ANNOUNCEMENT_PLANNER_PREVIEW_MAX).toBe(4000);
    expect(REPUTATION_PREVIEW_MAX).toBe(4000);
    expect(SELFCHECK_PREVIEW_MAX).toBe(4000);
  });

  it('ne laisse passer aucune mention de masse ni identifiant sensible dans les apercus', () => {
    const registry = reputationWiring.createReputationRegistry();
    const memberId = '123456789012345678';
    registry.setOptIn('g1', memberId, true, 1798060000000);
    registry.recordEvent('g1', memberId, 'participation', 1798060000000);
    const rep = registry.preview('g1', memberId, 1798060000000);
    expect(rep.spec.v2Text ?? '').not.toContain(memberId);

    const macros = macrosWiring.prepareStaffMacroReply(macrosWiring.createStaffMacroRegistry(), 'g1', 'accuse-reception', { membre: '@everyone', ticket: 'T-1', serveur: 'S', staff: 'Ada' });
    expect(macros.ok).toBe(true);
    if (macros.ok) {
      expect(macros.preview.spec.v2Text ?? '').not.toContain('@everyone');
      expect((macros.preview.spec.v2Text ?? '').length).toBeLessThanOrEqual(4000);
    }
  });

  it('reste tolerant aux entrees vides du self-check sans lever d exception', () => {
    const report = selfCheckWiring.buildRuntimeSelfCheck([], null, { now: 1798060000000 });
    expect(report.results).toEqual([]);
    expect(report.summary).toEqual({ total: 0, ok: 0, degraded: 0, unknown: 0 });
    expect(selfCheckWiring.selfCheckSnapshot(report).degraded).toEqual([]);
  });
});
