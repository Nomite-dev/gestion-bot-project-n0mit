import { describe, expect, it, vi } from 'vitest';
import { PermissionFlagsBits } from 'discord.js';
import { COMMANDS, type Command } from './commands';

const tempRoleCalls = vi.hoisted(() => [] as any[]);
vi.mock('./temproles', () => ({
  addTempRole: async (botId: string, input: any) => { tempRoleCalls.push({ botId, ...input }); return 1; },
}));

function command(name: string): Command {
  const found = COMMANDS.find((item) => item.name === name);
  expect(found, name).toBeTruthy();
  return found!;
}

function baseCtx(over: Record<string, unknown> = {}) {
  const { guild: guildOver, ...rest } = over as Record<string, any>;
  const guild: any = { id: 'g1', ...(guildOver ?? {}) };
  return {
    botId: 'b1', channelId: 'c1', prefix: '!', args: [], licence: 'free', plan: 'free', botName: 'Nomite',
    guildCount: 1, uptimeSec: 60, pingMs: 10, guild,
    member: { id: 'u1', permissions: { has: () => true } },
    ...rest,
  } as any;
}

function channelFixture() {
  const sent: any[] = [];
  const reactions: string[] = [];
  const message = { id: 'm1', react: async (emoji: string) => { reactions.push(emoji); } };
  const channel: any = { id: 'c1', name: 'general', send: async (payload: any) => { sent.push(payload); return message; } };
  return { channel, sent, reactions };
}

function roleFixture() {
  const calls = { colors: [] as unknown[][], names: [] as unknown[][], deletes: [] as unknown[][], added: [] as unknown[][] };
  const role: any = {
    id: 'r1', name: 'VIP',
    setColor: async (...args: unknown[]) => { calls.colors.push(args); },
    setName: async (...args: unknown[]) => { calls.names.push(args); },
    delete: async (...args: unknown[]) => { calls.deletes.push(args); },
  };
  const roles = [role];
  const cache = { values: () => roles.values(), find: (fn: (r: any) => boolean) => roles.find(fn) };
  const guild: any = { id: 'g1', roles: { cache }, members: { fetch: async () => null } };
  return { role, calls, guild };
}

describe('V2-70 — deuxième lot de commandes à action réelle', () => {
  it('déclare les permissions attendues sur les huit commandes vérifiées', () => {
    const expected: Array<[string, bigint]> = [
      ['unmute', PermissionFlagsBits.ModerateMembers],
      ['embed', PermissionFlagsBits.ManageMessages],
      ['sondage', PermissionFlagsBits.ManageMessages],
      ['rolecolor', PermissionFlagsBits.ManageRoles],
      ['renamerole', PermissionFlagsBits.ManageRoles],
      ['delrole', PermissionFlagsBits.ManageRoles],
      ['temprole', PermissionFlagsBits.ManageRoles],
      ['banlist', PermissionFlagsBits.BanMembers],
    ];
    for (const [name, permission] of expected) expect(command(name).permission).toBe(permission);
    expect(command('unmute').alias).toContain('demute');
    expect(command('rolecolor').alias).toContain('couleur-role');
    expect(command('renamerole').alias).toContain('renommer-role');
    expect(command('delrole').alias).toContain('supprimer-role');
    expect(command('temprole').alias).toContain('role-temporaire');
  });

  it('retire réellement le timeout avec unmute et refuse un membre absent', async () => {
    const calls: unknown[][] = [];
    const member: any = { id: 'u2', user: { tag: 'cible#0001' }, timeout: async (...args: unknown[]) => { calls.push(args); } };
    const out: any = await command('unmute').run(baseCtx(), { member });
    expect(calls).toEqual([[null, 'Fin du mode muet']]);
    expect(out.title).toBe('Mode muet retiré');

    const missing: any = await command('unmute').run(baseCtx(), {});
    expect(missing.title).toBe('Membre introuvable');
  });

  it('envoie réellement un embed dans le salon courant', async () => {
    const { channel, sent } = channelFixture();
    const ctx = baseCtx({ guild: { channels: { cache: new Map([['c1', channel]]) } }, args: ['Mon titre', 'Contenu', 'de', 'test'] });
    const out: any = await command('embed').run(ctx);
    expect(sent).toHaveLength(1);
    const embed = sent[0].embeds[0].toJSON();
    expect(String(embed.title)).toContain('titre');
    expect(String(embed.description)).toContain('Contenu de test');
    expect(out.title).toBe('Embed envoyé');
  });

  it('envoie le sondage puis ajoute les deux réactions attendues', async () => {
    const { channel, sent, reactions } = channelFixture();
    const ctx = baseCtx({ guild: { channels: { cache: new Map([['c1', channel]]) } }, args: ['Question importante'] });
    const out: any = await command('sondage').run(ctx);
    expect(sent).toHaveLength(1);
    expect(String(sent[0].embeds[0].toJSON().description)).toContain('Question importante');
    expect(reactions).toEqual(['👍', '👎']);
    expect(out.title).toBe('Sondage lancé');
  });

  it('change réellement la couleur d’un rôle et valide la couleur', async () => {
    const { guild, calls } = roleFixture();
    const ctx = baseCtx({ guild, args: ['vip', 'ff8800'] });
    const out: any = await command('rolecolor').run(ctx);
    expect(calls.colors).toEqual([['#ff8800', 'Couleur par commande']]);
    expect(out.title).toBe('Couleur mise a jour');
    expect(out.description).toBe('VIP');

    const invalid: any = await command('rolecolor').run(baseCtx({ guild, args: ['vip', 'rouge'] }));
    expect(invalid.title).toBe('Usage');
    expect(calls.colors).toHaveLength(1);
  });

  it('renomme réellement un rôle existant', async () => {
    const { guild, calls } = roleFixture();
    const out: any = await command('renamerole').run(baseCtx({ guild, args: ['VIP', 'Very', 'Important'] }));
    expect(calls.names).toEqual([['Very Important', 'Renommage par commande']]);
    expect(out.title).toBe('Rôle renomme');
    expect(out.description).toBe('Very Important');

    const missing: any = await command('renamerole').run(baseCtx({ guild, args: ['inconnu', 'Nouveau'] }));
    expect(missing.title).toBe('Usage');
    expect(calls.names).toHaveLength(1);
  });

  it('supprime réellement un rôle existant et refuse un nom inconnu', async () => {
    const { guild, calls } = roleFixture();
    const out: any = await command('delrole').run(baseCtx({ guild, args: ['vip'] }));
    expect(calls.deletes).toEqual([['Suppression par commande']]);
    expect(out.title).toBe('Rôle supprime');
    expect(out.description).toBe('VIP');

    const missing: any = await command('delrole').run(baseCtx({ guild, args: ['inconnu'] }));
    expect(missing.title).toBe('Rôle introuvable');
    expect(calls.deletes).toHaveLength(1);
  });

  it('attribue le rôle temporaire via temprole avec une durée bornée à 525 600 minutes', async () => {
    tempRoleCalls.length = 0;
    const { guild, role, calls } = roleFixture();
    const member: any = { id: 'u2', user: { tag: 'cible#0001' }, roles: { add: async (r: any, reason?: string) => { calls.added.push([r, reason]); } } };
    guild.members.fetch = async (id: string) => id === 'u2' ? member : null;
    const out: any = await command('temprole').run(baseCtx({ guild }), { member, role, number: 999999, value: 'Raison test' });
    expect(calls.added).toEqual([[role, 'Raison test']]);
    expect(tempRoleCalls).toHaveLength(1);
    expect(tempRoleCalls[0]).toMatchObject({ botId: 'b1', guildId: 'g1', userId: 'u2', roleId: 'r1', reason: 'Raison test' });
    expect(typeof tempRoleCalls[0].expiresAt).toBe('number');
    expect(out.title).toBe('Rôle temporaire attribué');
    expect(out.description).toBe('VIP pour cible#0001.');
    expect(out.fields[0]).toEqual({ name: 'Durée', value: '525600 minutes' });
  });

  it('lit la liste des bannis, plafonne à 25 lignes et gère les cas vides ou indisponibles', async () => {
    const rows = Array.from({ length: 32 }, (_, i) => ({ user: { tag: 'membre' + i + '#0001' }, reason: i === 0 ? 'spam' : undefined }));
    const ctx = baseCtx({ guild: { bans: { fetch: async () => ({ size: 32, values: () => rows.values() }) } } });
    const out: any = await command('banlist').run(ctx);
    expect(out.title).toBe('32 bannissement(s)');
    const lines = String(out.description).split('\n');
    expect(lines).toHaveLength(26);
    expect(lines[0]).toBe('membre0#0001 - spam');
    expect(lines[1]).toBe('membre1#0001 - sans raison');
    expect(lines[25]).toBe('...');

    const empty: any = await command('banlist').run(baseCtx({ guild: { bans: { fetch: async () => ({ size: 0, values: () => [].values() }) } } }));
    expect(empty.title).toBe('Aucun banni');
    const failed: any = await command('banlist').run(baseCtx({ guild: { bans: { fetch: async () => { throw new Error('refus'); } } } }));
    expect(failed.title).toBe('Liste indisponible');
  });
});
