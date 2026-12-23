import { describe, expect, it } from 'vitest';
import { MessageFlags } from 'discord.js';
import {
  SELFCHECK_DEFAULT_THRESHOLDS,
  SELFCHECK_PREVIEW_MAX,
  buildSelfCheckSpec,
  buildSelfCheckV2Text,
  runModuleSelfCheck,
  runModuleSelfChecks,
  type ModuleSelfCheckInput,
} from './module-selfcheck';
import { buildSpecV2Payload } from './components-v2-response';

const okInput: ModuleSelfCheckInput = {
  module: 'moderation',
  label: 'Moderation',
  loaded: true,
  latencyMs: 120,
  permissions: [{ name: 'GererMessages', granted: true }, { name: 'Expulser', granted: true }],
  emojis: { expected: 12, present: 12 },
};

describe('V2-128 autodiagnostic interactif par module', () => {
  it('declare un module sain quand tout est vert', () => {
    const result = runModuleSelfCheck(okInput);
    expect(result.status).toBe('ok');
    expect(result.items).toHaveLength(4);
    expect(result.latencyMs).toBe(120);
    expect(result.items.find((item) => item.code === 'latence')?.level).toBe('ok');
    expect(SELFCHECK_DEFAULT_THRESHOLDS).toEqual({ warningMs: 250, criticalMs: 800 });
  });

  it('degrade un module non charge ou sans permission requise', () => {
    expect(runModuleSelfCheck({ ...okInput, loaded: false }).items.find((item) => item.code === 'module')?.level).toBe('fail');
    const missing = runModuleSelfCheck({ ...okInput, permissions: [{ name: 'GererMessages', granted: false }, { name: 'Voir', granted: false, required: false }] });
    expect(missing.status).toBe('degrade');
    expect(missing.items.find((item) => item.code === 'permissions')).toMatchObject({ level: 'fail' });
    expect(missing.items.find((item) => item.code === 'permissions')?.detail).toContain('GererMessages');
    const optional = runModuleSelfCheck({ ...okInput, permissions: [{ name: 'Voir', granted: false, required: false }] });
    expect(optional.items.find((item) => item.code === 'permissions')?.level).toBe('warn');
  });

  it('classe en inconnu un module sans aucune mesure', () => {
    const result = runModuleSelfCheck({ module: 'ping', label: 'Ping', loaded: true });
    expect(result.status).toBe('inconnu');
    expect(result.latencyMs).toBeNull();
    expect(result.items.filter((item) => item.level === 'inconnu')).toHaveLength(3);
  });

  it('applique les seuils de latence et le controle des emojis', () => {
    expect(runModuleSelfCheck({ ...okInput, emojis: { expected: 12, present: 10 } }).items.find((item) => item.code === 'emojis')?.level).toBe('warn');
    expect(runModuleSelfCheck({ ...okInput, latencyMs: 250 }).items.find((item) => item.code === 'latence')?.level).toBe('ok');
    expect(runModuleSelfCheck({ ...okInput, latencyMs: 300 }).items.find((item) => item.code === 'latence')?.level).toBe('warn');
    expect(runModuleSelfCheck({ ...okInput, latencyMs: 801 }).items.find((item) => item.code === 'latence')?.level).toBe('fail');
  });

  it('synthetise un rapport multi-modules', () => {
    const report = runModuleSelfChecks(
      [okInput, { ...okInput, module: 'tickets', label: 'Tickets', permissions: [{ name: 'GererSalons', granted: false }] }, { module: 'ping', label: 'Ping', loaded: true }],
      { checkedAt: 1798060000000 },
    );
    expect(report.summary).toEqual({ total: 3, ok: 1, degraded: 1, unknown: 1 });
    expect(report.checkedAt).toBe(1798060000000);
    expect(report.results[1]?.status).toBe('degrade');
  });

  it('produit un embed de repli et un texte V2 borne a 4 000 caracteres', () => {
    const report = runModuleSelfChecks([okInput, { ...okInput, module: 'tickets', label: 'Tickets', permissions: [{ name: 'GererSalons', granted: false }] }, { module: 'ping', label: 'Ping', loaded: true }]);
    const text = buildSelfCheckV2Text(report);
    expect(text).toContain('Autodiagnostic des modules');
    expect(text).toContain('3 module(s)');
    expect(text).toContain('Tickets');
    const spec = buildSelfCheckSpec(report);
    expect(spec.title).toBe('Autodiagnostic des modules');
    expect(spec.fields).toHaveLength(2);
    expect(spec.footer).toBe('Self-check par module · permissions, emojis, latence');
    expect((spec.v2Text ?? '').length).toBeLessThanOrEqual(SELFCHECK_PREVIEW_MAX);
    const many = runModuleSelfChecks(Array.from({ length: 120 }, (_, index) => ({ ...okInput, module: 'm' + index, label: 'Module numero ' + index })));
    const bigText = buildSelfCheckV2Text(many);
    expect(bigText).toHaveLength(SELFCHECK_PREVIEW_MAX);
    expect(bigText.endsWith('\u2026')).toBe(true);
  });

  it('genere un payload Components V2 strict sans content ni embed', () => {
    const report = runModuleSelfChecks([okInput]);
    const payload = buildSpecV2Payload(buildSelfCheckSpec(report), 'diagnostics');
    expect(payload).not.toBeNull();
    expect(payload?.flags).toBe(MessageFlags.IsComponentsV2);
    expect(payload?.content).toBeUndefined();
    expect(payload?.embeds).toBeUndefined();
  });
});
