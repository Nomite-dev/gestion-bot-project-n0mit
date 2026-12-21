import { describe, expect, it } from 'vitest';
import { sweepExpiredTempRoles } from './moderation-expiry';
import type { TempRole } from './temproles';

describe('V2-60 — rattrapage des rôles temporaires', () => {
  it('retire les rôles échus, conserve les autres et persiste les entrées différées', async () => {
    const state: { written: TempRole[] | null } = { written: null };
    const removedCalls: Array<{ roleId: string; reason?: string }> = [];
    const items: TempRole[] = [
      { guildId: 'g1', userId: 'u1', roleId: 'r1', expiresAt: 1000, reason: 'fin' },
      { guildId: 'g1', userId: 'u2', roleId: 'r2', expiresAt: 9000 },
      { guildId: 'missing', userId: 'u3', roleId: 'r3', expiresAt: 1000 },
      { guildId: 'g1', userId: 'u4', roleId: 'r4', expiresAt: 1000 },
    ];
    const guilds = {
      cache: {
        get: (id: string) => id === 'g1' ? {
          roles: { cache: { get: (rid: string) => rid === 'r4' ? { id: rid } : ({ id: rid }) } },
          members: {
            fetch: async (uid: string) => ({
              roles: {
                remove: async (role: any, reason?: string) => {
                  if (uid === 'u4') throw new Error('hiérarchie');
                  removedCalls.push({ roleId: role.id, reason });
                },
              },
            }),
          },
        } : undefined,
      },
    };
    const result = await sweepExpiredTempRoles({
      botId: 'b1', now: 5000, guilds: guilds as any,
      read: async () => items,
      write: async (_botId, kept) => { state.written = kept; },
    });
    expect(result).toEqual({ removed: 1, kept: 3, deferred: 1, failed: 1 });
    expect(removedCalls).toEqual([{ roleId: 'r1', reason: 'fin' }]);
    expect(state.written?.map((i) => i.userId)).toEqual(['u2', 'u3', 'u4']);
  });

  it('ne réécrit rien quand aucun rôle n’est échu', async () => {
    let writes = 0;
    const result = await sweepExpiredTempRoles({
      botId: 'b1', now: 1000, guilds: { cache: { get: () => undefined } } as any,
      read: async () => [{ guildId: 'g1', userId: 'u1', roleId: 'r1', expiresAt: 9000 }],
      write: async () => { writes += 1; },
    });
    expect(result).toEqual({ removed: 0, kept: 1, deferred: 0, failed: 0 });
    expect(writes).toBe(0);
  });
});
