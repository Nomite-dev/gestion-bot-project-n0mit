import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionFlagsBits } from 'discord.js';

const dbState = vi.hoisted(() => ({ rows: new Map<string, any>(), upserts: [] as any[] }));
vi.mock('@nomite/database', () => ({
  prisma: {
    moduleSettings: {
      findUnique: async ({ where }: any) => {
        const k = where.guildId_moduleId.guildId + '|' + where.guildId_moduleId.moduleId;
        return dbState.rows.get(k) ?? null;
      },
      upsert: async ({ where, update, create }: any) => {
        const k = where.guildId_moduleId.guildId + '|' + where.guildId_moduleId.moduleId;
        dbState.upserts.push({ k, update, create });
        const payload = { guildId: where.guildId_moduleId.guildId, moduleId: where.guildId_moduleId.moduleId, ...(update ?? create) };
        dbState.rows.set(k, payload);
        return payload;
      },
      findMany: async () => [],
      count: async () => 0,
    },
    sanction: { count: async () => 0 },
  },
  sanctionEvents: { on: () => {} },
}));

import { COMMANDS } from './commands';
import { EXTRA_PACKS } from './packs3';

const baseCtx = (over: Record<string, unknown> = {}) => ({
  botId: 'b1', prefix: '!', args: [], channelId: 'c1', guild: { id: 'g1', defaultRole: { id: 'everyone' } },
  member: { id: 'u1', permissions: { has: (bit: bigint) => bit === PermissionFlagsBits.ManageGuild } },
  ...over,
}) as any;

describe('V2-60 — tests manquants ping et reglement', () => {
  beforeEach(() => { dbState.rows.clear(); dbState.upserts.length = 0; });

  it('ping répond avec la latence du contexte', async () => {
    const cmd = COMMANDS.find((c) => c.name === 'ping');
    expect(cmd).toBeTruthy();
    const out: any = await cmd!.run(baseCtx({ pingMs: 37 }) as any, undefined as any);
    expect(out.title).toBe('Pong');
    expect(out.description).toBe('Latence : 37 ms');
  });

  it('reglement affiche l’absence de règlement puis le définit et l’affiche', async () => {
    const cmd = EXTRA_PACKS.find((c) => c.name === 'reglement');
    expect(cmd).toBeTruthy();
    const empty: any = await cmd!.run(baseCtx(), undefined as any);
    expect(empty.title).toBe('Règlement');
    expect(empty.description).toBe('Aucun règlement enregistré. Écris !reglement <texte> pour le définir.');

    const set: any = await cmd!.run(baseCtx({ args: ['Respect', 'et', 'entraide'] }), undefined as any);
    expect(set.title).toBe('Règlement enregistré');
    expect(set.description).toContain('19 caractères');
    expect(dbState.upserts.at(-1)?.update).toEqual({ settings: { text: 'Respect et entraide' } });

    const shown: any = await cmd!.run(baseCtx(), undefined as any);
    expect(shown.title).toBe('Règlement du serveur');
    expect(shown.description).toBe('Respect et entraide');
  });

  it('reglement refuse la modification sans permission Gérer le serveur', async () => {
    const cmd = EXTRA_PACKS.find((c) => c.name === 'reglement')!;
    const denied = baseCtx({ args: ['Interdit'], member: { id: 'u2', permissions: { has: () => false } } });
    const out: any = await cmd.run(denied, undefined as any);
    expect(out.title).toBe('Règlement');
    expect(out.description).toContain('Gérer le serveur');
    expect(dbState.upserts).toHaveLength(0);
  });
});
