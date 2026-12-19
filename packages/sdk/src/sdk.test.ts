import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { defineModule, ModuleContractError, runIsolated, type ModuleContext, type ModuleManifest } from './module';
import { mergeModuleSettings, moduleSettingsOrDefaults, parseModuleSettings, validateModuleSettings } from './settings';
import { assertValidDependencies, resolveLoadOrder, validateDependencies } from './dependencies';

const mod = (id: string, dependsOn: string[] = []): ModuleManifest => defineModule({ id, name: id, version: '1.0.0', dependsOn });
const validCommand = (name = 'test') => ({ data: { name, toJSON: () => ({}) }, execute: async () => {} });

describe('SDK — manifeste de module', () => {
  it('applique les valeurs par défaut et accepte un manifeste minimal', () => {
    const m = defineModule({ id: 'welcome', name: 'Accueil', version: '1.0.0' });
    expect(m).toMatchObject({ id: 'welcome', premium: false, defaultEnabled: true, dependsOn: [], permissions: [], commands: [], events: [] });
  });

  it('refuse un manifeste invalide avec une erreur typée exploitable', () => {
    expect(() => defineModule({ id: 'Bad Id', name: 'x', version: '1.0.0' })).toThrow(ModuleContractError);
    try {
      defineModule({ id: 'ok-id', name: 'x', version: '1.0.0', unknownField: true } as never);
    } catch (err) {
      expect(err).toBeInstanceOf(ModuleContractError);
      expect((err as ModuleContractError).moduleId).toBe('ok-id');
      expect((err as ModuleContractError).details.length).toBeGreaterThan(0);
    }
  });

  it('refuse les commandes invalides, les doublons et l’auto-dépendance', () => {
    expect(() => defineModule({ id: 'ok-id', name: 'x', version: '1.0.0', dependsOn: ['ok-id'] })).toThrow(/lui-même/);
    expect(() => defineModule({ id: 'ok-id', name: 'x', version: '1.0.0', commands: [validCommand('same'), validCommand('same')] })).toThrow(/commande en double/);
    expect(() => defineModule({ id: 'ok-id', name: 'x', version: '1.0.0', commands: [{ data: { name: 'ok' }, execute: async () => {} }] as never })).toThrow(/toJSON/);
  });
});

const schema = z.object({
  enabled: z.boolean().default(true),
  limit: z.number().min(1).max(10).default(5),
});

describe('SDK — validation des réglages', () => {
  const manifest = { id: 'sample', settingsSchema: schema };

  it('applique les valeurs par défaut du schéma', () => {
    const out = validateModuleSettings<{ enabled: boolean; limit: number }>(manifest, {});
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.data).toEqual({ enabled: true, limit: 5 });
  });

  it('signale chemin et message pour des réglages invalides', () => {
    const out = validateModuleSettings(manifest, { limit: 99 });
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.issues[0]?.path).toBe('limit');
      expect(out.issues[0]?.message.length).toBeGreaterThan(0);
    }
    expect(() => parseModuleSettings(manifest, { limit: 99 })).toThrow(ModuleContractError);
  });

  it('retombe sur les valeurs par défaut quand la base contient des réglages abîmés', () => {
    expect(moduleSettingsOrDefaults(manifest, { limit: 'cassé' })).toEqual({ enabled: true, limit: 5 });
    expect(moduleSettingsOrDefaults(manifest, null)).toEqual({ enabled: true, limit: 5 });
    expect(moduleSettingsOrDefaults({ id: 'sans-schema' }, { a: 1 })).toEqual({ a: 1 });
    expect(moduleSettingsOrDefaults({ id: 'sans-schema' }, ['invalide'])).toEqual({});
  });

  it('revalide le résultat fusionné avant persistance', () => {
    expect(mergeModuleSettings(manifest, { enabled: false, limit: 3 }, { limit: 7 })).toEqual({ enabled: false, limit: 7 });
    expect(() => mergeModuleSettings(manifest, { enabled: true, limit: 5 }, { limit: 0 })).toThrow(ModuleContractError);
  });
});

describe('SDK — dépendances', () => {
  it('ordonne les dépendances avant leurs dépendants', () => {
    const { order, rejected } = resolveLoadOrder([mod('tickets', ['logs']), mod('logs'), mod('welcome', ['tickets'])]);
    expect(order.map((m) => m.id)).toEqual(['logs', 'tickets', 'welcome']);
    expect(rejected).toEqual([]);
  });

  it('diagnostique dépendance manquante, cycle et doublon sans lever', () => {
    const missing = validateDependencies([mod('aa', ['absent']), mod('bb')]);
    expect(missing.ok).toBe(false);
    expect(missing.order).toEqual(['bb']);
    expect(missing.issues[0]?.reason).toContain('dépendance manquante');

    const cycle = validateDependencies([mod('aa', ['bb']), mod('bb', ['aa']), mod('cc')]);
    expect(cycle.ok).toBe(false);
    expect(cycle.order).toEqual(['cc']);

    const duplicate = validateDependencies([mod('same'), mod('same')]);
    expect(duplicate.issues.some((i) => i.reason === 'identifiant en double')).toBe(true);
  });

  it('assertValidDependencies lève une erreur seulement si le graphe est invalide', () => {
    expect(assertValidDependencies([mod('bb', ['aa']), mod('aa')]).map((m) => m.id)).toEqual(['aa', 'bb']);
    expect(() => assertValidDependencies([mod('a', ['missing'])])).toThrow(ModuleContractError);
  });
});

describe('SDK — isolation d’erreur', () => {
  it('renvoie un résultat typé et journalise une exception sans la laisser remonter', async () => {
    const error = vi.fn();
    const ctx = { logger: { error } } as unknown as ModuleContext;
    const out = await runIsolated(ctx, { message: 'Erreur de test', meta: { module: 'sample' } }, async () => {
      throw new Error('boum');
    });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(String(out.error)).toContain('boum');
    expect(error).toHaveBeenCalledWith('Erreur de test', expect.objectContaining({ module: 'sample', error: expect.stringContaining('boum') }));
  });

  it('ne laisse pas un journal défaillant masquer l’erreur d’origine', async () => {
    const ctx = { logger: { error: () => { throw new Error('logger cassé'); } } } as unknown as ModuleContext;
    const out = await runIsolated(ctx, { message: 'Erreur de test' }, () => { throw new Error('vraie erreur'); });
    expect(out.ok).toBe(false);
    if (!out.ok) expect((out.error as Error).message).toBe('vraie erreur');
  });

  it('isole commande, événement et setup dans defineModule tout en propageant au manager', async () => {
    const m = defineModule({
      id: 'sample',
      name: 'Sample',
      version: '1.0.0',
      commands: [{ data: { name: 'boom', toJSON: () => ({}) }, execute: async () => { throw new Error('commande boum'); } }],
      events: [{ event: 'guildMemberAdd', execute: () => { throw new Error('event boum'); } }] as never,
      setup: async () => { throw new Error('setup boum'); },
    });
    const error = vi.fn();
    const ctx = { logger: { error }, moduleId: 'sample', botId: 'b' } as unknown as ModuleContext;
    await expect(m.commands[0]!.execute({} as never, ctx)).rejects.toThrow('commande boum');
    await expect(m.events[0]!.execute(ctx)).rejects.toThrow('event boum');
    await expect(m.setup!(ctx)).rejects.toThrow('setup boum');
    expect(error).toHaveBeenCalledTimes(3);
  });
});
