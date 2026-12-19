import { describe, expect, it, vi } from 'vitest';
import { CommandRegistry } from './registry';
import type { Command } from './commands';

const cmd = (name: string, extra: Partial<Command> = {}): Command => ({
  name,
  category: 'Outils',
  description: 'Commande de test',
  run: async () => ({ title: 'OK', description: name }),
  ...extra,
});

describe('CommandRegistry : contrat et isolation', () => {
  it('ignore et journalise une commande au contrat invalide', () => {
    const onError = vi.fn();
    const r = new CommandRegistry({ onError });
    r.register([cmd('valide'), { name: 'casse', description: 'x' } as never, null as never]);
    expect(r.all().map((c) => c.name)).toEqual(['valide']);
    expect(r.invalid.length).toBe(2);
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('contrat invalide') }));
  });

  it('refuse les noms en double sans écraser la première commande', () => {
    const onError = vi.fn();
    const r = new CommandRegistry({ onError });
    r.register([cmd('doublon'), cmd('doublon')]);
    expect(r.all()).toHaveLength(1);
    expect(r.duplicates).toEqual(['doublon']);
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ command: 'doublon' }));
  });

  it('n’enregistre pas un alias déjà pris et ne masque pas une commande par un alias', () => {
    const r = new CommandRegistry({ onError: vi.fn() });
    r.register([cmd('un', { alias: ['deux'] }), cmd('deux')]);
    expect(r.get('deux')?.name).toBe('deux');
    expect(r.get('un')?.name).toBe('un');
    expect(r.all()).toHaveLength(2);
  });

  it('isole une exception d’exécution, la journalise et renvoie une réponse d’erreur', async () => {
    const onError = vi.fn();
    const r = new CommandRegistry({ onError });
    r.register([cmd('boom', { run: async () => { throw new Error('panne'); } })]);
    const out = await r.get('boom')!.run({} as never);
    expect(out.title).toBe('Erreur interne');
    expect(r.failures).toEqual(['boom']);
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ command: 'boom', message: expect.stringContaining('Erreur d’exécution') }));
    expect(r.all()).toHaveLength(1);
  });

  it('continue à servir les autres commandes après l’échec d’une seule', async () => {
    const r = new CommandRegistry({ onError: vi.fn() });
    r.register([cmd('boom', { run: () => { throw new Error('sync'); } }), cmd('ok')]);
    const bad = await r.get('boom')!.run({} as never);
    const good = await r.get('ok')!.run({} as never);
    expect(bad.title).toBe('Erreur interne');
    expect(good.title).toBe('OK');
  });

  it('expose le compteur de commandes invalides dans stats()', () => {
    const r = new CommandRegistry({ onError: vi.fn() });
    r.register([cmd('ok'), { name: 'x', description: 'sans run' } as never]);
    expect(r.stats().invalid).toEqual(['x']);
    expect(r.slashPayloads().global).toHaveLength(1);
  });
});
