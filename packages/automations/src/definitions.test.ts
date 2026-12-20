import { describe, expect, it, vi } from 'vitest';
import { loadActiveAutomationDefinitions, type AutomationDefinitionPrismaLike } from './definitions';

function fakeDb(rows: unknown[]) {
  const findMany = vi.fn(async (_args: Record<string, unknown>) => rows);
  const db: AutomationDefinitionPrismaLike = { automationDefinitionRecord: { findMany } };
  return { db, findMany };
}

const validRow = {
  id: 'auto-1', botId: 'bot-1', guildId: 'g1', name: 'Accueil', enabled: true,
  trigger: { type: 'message_create', contains: 'bonjour' },
  conditions: [{ field: 'content', operator: 'contains', value: 'bonjour' }],
  actions: [{ id: 'a1', type: 'log', config: { level: 'info' } }],
  cooldownMs: 1000, maxRunsPerWindow: 20, windowMs: 60000,
};

describe('V2-11 — chargement réel des définitions actives', () => {
  it('filtre sur botId, enabled et guildId puis mappe les définitions', async () => {
    const { db, findMany } = fakeDb([validRow]);
    const definitions = await loadActiveAutomationDefinitions(db, { botId: 'bot-1', guildId: 'g1', limit: 25 });
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(findMany.mock.calls[0]?.[0]).toEqual({
      where: { botId: 'bot-1', enabled: true, guildId: { in: ['g1', '*'] } },
      orderBy: { id: 'asc' },
      take: 25,
    });
    expect(definitions).toEqual([{
      id: 'auto-1', botId: 'bot-1', guildId: 'g1', name: 'Accueil', enabled: true,
      trigger: { type: 'message_create', contains: 'bonjour' },
      conditions: [{ field: 'content', operator: 'contains', value: 'bonjour' }],
      actions: [{ id: 'a1', type: 'log', config: { level: 'info' } }],
      cooldownMs: 1000, maxRunsPerWindow: 20, windowMs: 60000,
    }]);
  });

  it('ignore les lignes invalides ou désactivées sans casser le chargement', async () => {
    const { db } = fakeDb([
      validRow,
      { ...validRow, id: 'bad-trigger', trigger: { type: 'inconnu' } },
      { ...validRow, id: 'bad-actions', actions: [] },
      { ...validRow, id: 'disabled', enabled: false },
      null,
    ]);
    const definitions = await loadActiveAutomationDefinitions(db, { botId: 'bot-1' });
    expect(definitions.map((definition) => definition.id)).toEqual(['auto-1']);
  });

  it('borne le quota et ne requête pas la base pour un botId vide', async () => {
    const { db, findMany } = fakeDb([]);
    expect(await loadActiveAutomationDefinitions(db, { botId: '   ' })).toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
    await loadActiveAutomationDefinitions(db, { botId: 'bot-1', limit: 9999 });
    expect((findMany.mock.calls[0]?.[0] as { take?: number } | undefined)?.take).toBe(500);
  });
});
