import { describe, expect, it } from 'vitest';
import { MessageFlags } from 'discord.js';
import {
  announcementLegacyPayload,
  channelAccessFromDiscord,
  createAnnouncementDispatchRuntime,
} from './announcement-wiring';
import { createReputationRegistry, sendReputationPreview } from './reputation-wiring';
import { buildRuntimeSelfCheck, selfCheckInputsFromHealth, selfCheckSnapshot } from './module-selfcheck-wiring';
import type { AnnouncementItem } from './announcement-planner';

const NOW = 1798060000000;

describe('V2-131 cablage runtime planificateur, reputation et self-check', () => {
  it('traduit l etat d un salon Discord en permissions du planificateur', () => {
    expect(channelAccessFromDiscord('c1', { viewable: true, sendable: true, archived: false })).toMatchObject({ channelId: 'c1', view: true, send: true, archived: false });
    expect(channelAccessFromDiscord('c1', { viewable: true, sendable: true, archived: true })?.archived).toBe(true);
    expect(channelAccessFromDiscord('c1', null)).toBeNull();
  });

  it('planifie, deduplique et commite les annonces dues avec garde-fous de permissions', () => {
    const items: AnnouncementItem[] = [
      { id: 'a1', kind: 'annonce', channelId: 'c1', content: 'Maintenance ce soir', dueAt: NOW + 60000 },
      { id: 'a2', kind: 'annonce', channelId: 'c1', content: 'Maintenance ce soir', dueAt: NOW + 60000 },
      { id: 'a3', kind: 'rappel', channelId: 'c2', content: 'Rappel', dueAt: NOW + 60000 },
    ];
    const runtime = createAnnouncementDispatchRuntime({
      items: () => items,
      access: () => ({
        c1: { channelId: 'c1', view: true, send: true, embedLinks: true },
        c2: { channelId: 'c2', view: true, send: false },
      }),
      now: () => NOW,
    });
    const plan = runtime.plan();
    expect(plan.due.map((entry) => entry.item.id)).toEqual(['a1']);
    expect(plan.skipped.map((entry) => entry.reason).sort()).toEqual(['doublon', 'permissions']);
    expect(runtime.commit(plan)).toBe(1);
    const second = runtime.plan();
    expect(second.due).toHaveLength(0);
    expect(second.skipped.some((entry) => entry.reason === 'deja_envoyee' || entry.reason === 'doublon')).toBe(true);
    expect(runtime.seen()).toHaveLength(1);
    const preview = runtime.preview(plan);
    expect((preview.spec.v2Text ?? '').length).toBeLessThanOrEqual(4000);
    expect(Array.isArray((announcementLegacyPayload(preview.spec) as unknown as { embeds: unknown[] }).embeds)).toBe(true);
  });

  it('envoie l apercu du plan en V2 strict avec repli embed', async () => {
    const runtime = createAnnouncementDispatchRuntime({
      items: () => [{ id: 'a1', kind: 'annonce', channelId: 'c1', content: 'Annonce @everyone', dueAt: NOW }],
      access: () => ({ c1: { channelId: 'c1', view: true, send: true, embedLinks: true } }),
      now: () => NOW,
    });
    const sent: Array<Record<string, unknown>> = [];
    let attempt = 0;
    const dispatch = await runtime.sendPreview(async (payload) => {
      sent.push(payload as unknown as Record<string, unknown>);
      attempt += 1;
      if (attempt === 1) throw Object.assign(new Error('refuse'), { code: 50035 });
      return { id: 'msg' };
    });
    expect(dispatch).toMatchObject({ mode: 'legacy', reason: 'refuse' });
    expect(sent[0]?.flags).toBe(MessageFlags.IsComponentsV2);
    expect(sent[0]?.embeds).toBeUndefined();
    expect(Array.isArray(sent[1]?.embeds)).toBe(true);
  });

  it('impose l opt-in, les cooldowns et masque les identifiants dans l apercu de reputation', async () => {
    const registry = createReputationRegistry();
    const memberId = '123456789012345678';
    const roleId = '987654321098765432';
    expect(registry.recordEvent('g1', memberId, 'entraide', NOW)).toMatchObject({ applied: false, reason: 'opt_in_absent' });
    registry.setOptIn('g1', memberId, true, NOW);
    expect(registry.recordEvent('g1', memberId, 'entraide', NOW)).toMatchObject({ applied: true, pointsAfter: 3 });
    expect(registry.recordEvent('g1', memberId, 'entraide', NOW + 1000)).toMatchObject({ applied: false, reason: 'cooldown' });
    const redeem = registry.redeem('g1', memberId, { id: 'role-vip', label: 'Role VIP', cost: 3, kind: 'role_temporaire', roleId, durationHours: 24 }, NOW);
    expect(redeem.ok).toBe(true);
    expect(redeem.pointsAfter).toBe(0);
    expect(registry.split('g1', memberId, NOW).active).toHaveLength(1);
    expect(registry.split('g1', memberId, NOW + 25 * 3600000).rolesToRemove).toContain(roleId);
    expect(registry.count()).toBe(1);
    const preview = registry.preview('g1', memberId, NOW);
    expect(preview.spec.v2Text).toBeDefined();
    expect(String(preview.spec.v2Text ?? '')).not.toContain(memberId);
    expect(String(preview.spec.v2Text ?? '')).not.toContain(roleId);
    const sent: Array<Record<string, unknown>> = [];
    let attempt = 0;
    const dispatch = await sendReputationPreview(async (payload) => {
      sent.push(payload as unknown as Record<string, unknown>);
      attempt += 1;
      if (attempt === 1) throw Object.assign(new Error('refuse'), { code: 50035 });
      return { id: 'msg' };
    }, preview);
    expect(dispatch).toMatchObject({ mode: 'legacy', reason: 'refuse' });
    expect(sent[0]?.flags).toBe(MessageFlags.IsComponentsV2);
    expect(Array.isArray(sent[1]?.embeds)).toBe(true);
  });

  it('construit le self-check depuis l etat reel des modules et le rapport de sante', () => {
    const modules = [{ id: 'accueil', version: '0.7.0', cut: false }, { id: 'tickets', version: '0.7.0', cut: true }];
    const report = { ok: false, modules: [{ id: 'accueil', status: 'ok', executions: 5, avgMs: 120, faults: 0 }] };
    const inputs = selfCheckInputsFromHealth(modules, report);
    expect(inputs[0]).toMatchObject({ module: 'accueil', loaded: true, latencyMs: 120 });
    expect(inputs[1]).toMatchObject({ module: 'tickets', loaded: false });
    expect(inputs[1]?.latencyMs).toBeUndefined();
    const selfCheck = buildRuntimeSelfCheck(modules, report, { now: NOW });
    expect(selfCheck.checkedAt).toBe(NOW);
    expect(selfCheck.summary.total).toBe(2);
    expect(selfCheck.results.find((result) => result.module === 'tickets')?.status).toBe('degrade');
    const snapshot = selfCheckSnapshot(selfCheck);
    expect(snapshot.degraded).toContain('tickets');
    expect(snapshot.summary.degraded).toBeGreaterThanOrEqual(1);
  });
});
