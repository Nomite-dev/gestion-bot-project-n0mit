import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { defineModule, type ModuleContext } from './module';

const validCommand = () => ({ data: { name: 'test', toJSON: () => ({}) }, execute: async () => {} });

describe('defineModule : contrat durci', () => {
  it('accepte un manifeste minimal et applique les valeurs par défaut', () => {
    const m = defineModule({ id: 'test-mod', name: 'Test', version: '1.0.0' });
    expect(m.id).toBe('test-mod');
    expect(m.premium).toBe(false);
    expect(m.defaultEnabled).toBe(true);
    expect(m.dependsOn).toEqual([]);
    expect(m.permissions).toEqual([]);
    expect(m.commands).toEqual([]);
    expect(m.events).toEqual([]);
  });

  it('refuse un identifiant, une version ou un nom invalides', () => {
    expect(() => defineModule({ id: 'A', name: 'x', version: '1.0.0' })).toThrow(/Manifeste de module invalide/);
    expect(() => defineModule({ id: 'ok-id', name: '   ', version: '1.0.0' })).toThrow(/name/);
    expect(() => defineModule({ id: 'ok-id', name: 'x', version: '1.0' })).toThrow(/version/);
  });

  it('refuse les champs inconnus (faute de frappe dans le manifeste)', () => {
    expect(() => defineModule({ id: 'ok-id', name: 'x', version: '1.0.0', permisions: [] } as never)).toThrow(/Unrecognized key|invalide/);
  });

  it('refuse une commande sans execute, sans toJSON ou au nom non conforme', () => {
    expect(() => defineModule({ id: 'ok-id', name: 'x', version: '1.0.0', commands: [{ data: { name: 'ok', toJSON: () => ({}) } }] as never })).toThrow(/execute/);
    expect(() => defineModule({ id: 'ok-id', name: 'x', version: '1.0.0', commands: [{ data: { name: 'ok' }, execute: async () => {} }] as never })).toThrow(/toJSON/);
    expect(() => defineModule({ id: 'ok-id', name: 'x', version: '1.0.0', commands: [{ data: { name: 'Bad Name!', toJSON: () => ({}) }, execute: async () => {} }] as never })).toThrow(/nom de commande invalide/);
  });

  it('refuse deux commandes avec le même nom dans un module', () => {
    expect(() =>
      defineModule({ id: 'ok-id', name: 'x', version: '1.0.0', commands: [validCommand(), validCommand()] }),
    ).toThrow(/commande en double/);
  });

  it('refuse un événement sans execute ou sans nom', () => {
    expect(() => defineModule({ id: 'ok-id', name: 'x', version: '1.0.0', events: [{ event: 'messageCreate' }] as never })).toThrow(/execute/);
    expect(() => defineModule({ id: 'ok-id', name: 'x', version: '1.0.0', events: [{ event: ' ', execute: () => {} }] as never })).toThrow(/événement invalide/);
  });

  it('refuse une auto-dépendance et les doublons de dépendances ou permissions', () => {
    expect(() => defineModule({ id: 'ok-id', name: 'x', version: '1.0.0', dependsOn: ['ok-id'] })).toThrow(/lui-même/);
    expect(() => defineModule({ id: 'ok-id', name: 'x', version: '1.0.0', dependsOn: ['logs', 'logs'] })).toThrow(/double/);
    expect(() => defineModule({ id: 'ok-id', name: 'x', version: '1.0.0', permissions: ['a.manage', 'a.manage'] })).toThrow(/double/);
    expect(() => defineModule({ id: 'ok-id', name: 'x', version: '1.0.0', permissions: ['permission avec espaces'] })).toThrow(/format invalide/);
  });

  it('refuse un settingsSchema qui n’est pas un schéma Zod', () => {
    expect(() => defineModule({ id: 'ok-id', name: 'x', version: '1.0.0', settingsSchema: {} as never })).toThrow(/settingsSchema/);
  });

  it('journalise et propage une erreur de commande avec le module et la commande', async () => {
    const m = defineModule({
      id: 'ok-id',
      name: 'x',
      version: '1.0.0',
      commands: [{ data: { name: 'boom', toJSON: () => ({}) }, execute: async () => { throw new Error('boum'); } }],
    });
    const error = vi.fn();
    const ctx = { logger: { error }, moduleId: 'ok-id', botId: 'b' } as unknown as ModuleContext;
    await expect(m.commands[0]!.execute({} as never, ctx)).rejects.toThrow('boum');
    expect(error).toHaveBeenCalledWith('Erreur de commande de module', expect.objectContaining({ module: 'ok-id', command: 'boom' }));
  });

  it('journalise et propage une erreur d’événement et une erreur de setup', async () => {
    const m = defineModule({
      id: 'ok-id',
      name: 'x',
      version: '1.0.0',
      events: [{ event: 'guildMemberAdd', execute: () => { throw new Error('event boum'); } }] as never,
      setup: async () => { throw new Error('setup boum'); },
    });
    const error = vi.fn();
    const ctx = { logger: { error }, moduleId: 'ok-id', botId: 'b' } as unknown as ModuleContext;
    await expect(m.events[0]!.execute(ctx)).rejects.toThrow('event boum');
    expect(error).toHaveBeenCalledWith('Erreur événement de module', expect.objectContaining({ module: 'ok-id', event: 'guildMemberAdd' }));
    await expect(m.setup!(ctx)).rejects.toThrow('setup boum');
    expect(error).toHaveBeenCalledWith('Erreur setup de module', expect.objectContaining({ module: 'ok-id' }));
  });

  it('préserve les champs optionnels valides', () => {
    const m = defineModule({ id: 'ok-id', name: 'Test', version: '2.3.4', premium: true, defaultEnabled: false, dependsOn: ['logs'], permissions: ['x.manage'], settingsSchema: z.object({ a: z.string() }) });
    expect(m.premium).toBe(true);
    expect(m.defaultEnabled).toBe(false);
    expect(m.dependsOn).toEqual(['logs']);
    expect(m.permissions).toEqual(['x.manage']);
    expect(m.settingsSchema).toBeDefined();
  });
});
