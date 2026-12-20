import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { applyConfigPreview, diffConfig, estimateConfigImpact, previewConfigChange } from './config-preview';

const schema = z.object({
  prefix: z.string().min(1).max(3),
  logChannelId: z.string().nullable().default(null),
  automod: z.boolean().default(false),
  welcomeText: z.string().max(80).default('Bienvenue'),
});

describe('V1.1-13 — prévisualisation des configurations', () => {
  it('valide avec Zod et renvoie les erreurs précises', () => {
    const preview = previewConfigChange({ schema, before: { prefix: '!', logChannelId: null, automod: false, welcomeText: 'Bienvenue' }, patch: { prefix: '', welcomeText: 'x'.repeat(200) } });
    expect(preview.ok).toBe(false);
    expect(preview.errors.some((e) => e.startsWith('prefix'))).toBe(true);
    expect(preview.errors.some((e) => e.startsWith('welcomeText'))).toBe(true);
    expect(preview.diff).toEqual([]);
  });

  it('calcule un diff avant/après et un impact estimé', () => {
    const before = { prefix: '!', logChannelId: null, automod: false, welcomeText: 'Bienvenue' };
    const preview = previewConfigChange({ schema, before, patch: { prefix: '?', automod: true, nouveau: 'x' }, context: { memberCount: 42, channelCount: 7 } });
    expect(preview.ok).toBe(true);
    expect(preview.after?.prefix).toBe('?');
    expect(preview.after?.automod).toBe(true);
    expect(preview.diff.map((d) => d.path)).toEqual(expect.arrayContaining(['prefix', 'automod']));
    expect(preview.requiresConfirmation).toBe(true);
    expect(preview.impact?.risk).toBe('high');
    expect(preview.impact?.affectedMembers).toBe(42);
    expect(preview.impact?.affectedChannels).toBe(7);
    expect(diffConfig({ a: 1 }, { a: 2 }).map((d) => d.kind)).toEqual(['changed']);
    expect(estimateConfigImpact([{ path: 'welcomeText', kind: 'changed', before: 'a', after: 'b' }]).risk).toBe('medium');
  });

  it('exige le jeton de confirmation avant la transaction', async () => {
    const preview = previewConfigChange({ schema, before: { prefix: '!', logChannelId: null, automod: false, welcomeText: 'Bienvenue' }, patch: { prefix: '?' } });
    let calls = 0;
    const refused = await applyConfigPreview(preview, 'mauvais', async (next) => { calls += 1; return next; });
    expect(refused.applied).toBe(false);
    expect(calls).toBe(0);
    expect(refused.errors[0] ?? '').toContain('Confirmation requise');
    const applied = await applyConfigPreview(preview, preview.previewId, async (next) => { calls += 1; return next; });
    expect(applied.applied).toBe(true);
    expect(calls).toBe(1);
    expect(applied.result?.prefix).toBe('?');
  });

  it('n’exécute aucune transaction si la validation échoue', async () => {
    const preview = previewConfigChange({ schema, before: { prefix: '!', logChannelId: null, automod: false, welcomeText: 'Bienvenue' }, patch: { prefix: 'toolong' } });
    let calls = 0;
    const result = await applyConfigPreview(preview, 'cfg_anything', async (next) => { calls += 1; return next; });
    expect(result.applied).toBe(false);
    expect(calls).toBe(0);
  });
});
