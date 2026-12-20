import { describe, expect, it } from 'vitest';
import { applyConfigPreview, buildObservabilityReport, detailedHealthComponents, previewConfigChange, runLifecycleRecovery } from '@nomite/core';
import { z } from 'zod';

const schema = z.object({ prefix: z.string().min(1).max(3), automod: z.boolean().default(false) });
const t0 = Date.parse('2026-12-20T12:00:00Z');

describe('V1.1-15 — non-régression transversale V1.1', () => {
  it('isole deux bots et deux serveurs lors d’une reprise après redémarrage', async () => {
    const states = new Map<string, { status: string }>();
    const rows = [
      { id: 'botA:g1:giveaway', botId: 'botA', guildId: 'g1', status: 'active', startsAt: new Date(t0 - 120_000), endsAt: new Date(t0 - 60_000) },
      { id: 'botB:g2:giveaway', botId: 'botB', guildId: 'g2', status: 'active', startsAt: new Date(t0 - 120_000), endsAt: new Date(t0 + 60_000) },
    ];
    const closed: string[] = [];
    const first = await runLifecycleRecovery(rows, t0, {
      activate: () => {},
      close: (row) => { closed.push(row.id); states.set(row.id, { status: 'ended' }); },
    });
    expect(first.closed).toEqual(['botA:g1:giveaway']);
    expect(first.kept).toEqual(['botB:g2:giveaway']);
    const second = await runLifecycleRecovery(rows.filter((r) => states.get(r.id)?.status !== 'ended'), t0, {
      activate: () => {},
      close: (row) => { closed.push(row.id); states.set(row.id, { status: 'ended' }); },
    });
    expect(second.closed).toEqual([]);
    expect(closed).toEqual(['botA:g1:giveaway']);
    expect(states.get('botB:g2:giveaway')).toBeUndefined();
  });

  it('confirme chaque mutation par un jeton distinct selon le serveur', async () => {
    const beforeA = { prefix: '!', automod: false };
    const beforeB = { prefix: '?', automod: false };
    const previewA = previewConfigChange({ schema, before: beforeA, patch: { automod: true } });
    const previewB = previewConfigChange({ schema, before: beforeB, patch: { automod: true } });
    expect(previewA.previewId).not.toBe(previewB.previewId);
    let wrote = 0;
    const refused = await applyConfigPreview(previewA, previewB.previewId, async (next) => { wrote += 1; return next; });
    expect(refused.applied).toBe(false);
    expect(wrote).toBe(0);
    const accepted = await applyConfigPreview(previewA, previewA.previewId, async (next) => { wrote += 1; return next; });
    expect(accepted.applied).toBe(true);
    expect(accepted.result?.automod).toBe(true);
    expect(wrote).toBe(1);
  });

  it('produit un rapport détaillé sans exposer de secret', () => {
    const report = buildObservabilityReport({
      components: detailedHealthComponents({ bot: true, web: true, database: true, migrations: { applied: true, count: 16 } }),
      errors: [{ component: 'web', message: 'token=supersecret Bearer abc.def' }],
      version: '0.1.1',
      revision: 'deadbeef',
      now: new Date(t0),
    });
    expect(report.components.map((c) => c.name)).toEqual(['bot', 'web', 'postgresql', 'migrations']);
    expect(JSON.stringify(report)).not.toContain('supersecret');
    expect(JSON.stringify(report)).not.toContain('abc.def');
  });
});
