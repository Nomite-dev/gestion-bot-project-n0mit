import { describe, expect, it } from 'vitest';
import { PermissionFlagsBits } from 'discord.js';
import { COMMANDS, type Command } from './commands';

function command(name: string): Command {
  const found = COMMANDS.find((item) => item.name === name);
  expect(found, name).toBeTruthy();
  return found!;
}

function channelWithCalls() {
  const calls = { overwrites: [] as unknown[][], bulkDelete: [] as unknown[][], rate: [] as number[], sent: [] as unknown[] };
  const channel: any = {
    id: 'c1',
    name: 'general',
    permissionOverwrites: { edit: async (id: string, options: unknown) => { calls.overwrites.push([id, options]); } },
    bulkDelete: async (n: number, filter?: boolean) => { calls.bulkDelete.push([n, filter]); return { size: n }; },
    setRateLimitPerUser: async (n: number) => { calls.rate.push(n); },
    send: async (payload: unknown) => { calls.sent.push(payload); return { id: 'm1', react: async () => undefined }; },
  };
  return { channel, calls };
}

function baseCtx(channel: any, over: Record<string, unknown> = {}) {
  const { guild: guildOver, ...rest } = over as Record<string, any>;
  const guild: any = {
    id: 'g1',
    channels: { cache: new Map([['c1', channel]]) },
    ...(guildOver ?? {}),
  };
  return {
    botId: 'b1', channelId: 'c1', prefix: '!', args: [], licence: 'free', plan: 'free', botName: 'Nomite',
    guildCount: 1, uptimeSec: 60, pingMs: 10,
    guild,
    member: { id: 'u1', permissions: { has: () => true } },
    ...rest,
  } as any;
}

describe('V2-69 — état vérifié de commandes à action réelle (sous-ensemble ciblé)', () => {
  it('déclare les permissions attendues sur les six commandes vérifiées', () => {
    expect(command('lock').permission).toBe(PermissionFlagsBits.ManageChannels);
    expect(command('unlock').permission).toBe(PermissionFlagsBits.ManageChannels);
    expect(command('purge').permission).toBe(PermissionFlagsBits.ManageMessages);
    expect(command('slowmode').permission).toBe(PermissionFlagsBits.ManageChannels);
    expect(command('say').permission).toBe(PermissionFlagsBits.ManageMessages);
    expect(command('unban').permission).toBe(PermissionFlagsBits.BanMembers);
  });

  it('verrouille puis rouvre réellement le salon courant', async () => {
    const { channel, calls } = channelWithCalls();
    const ctx = baseCtx(channel);
    const locked: any = await command('lock').run(ctx);
    expect(calls.overwrites).toEqual([['g1', { SendMessages: false }]]);
    expect(locked.title).toBe('Salon verrouillé');

    const opened: any = await command('unlock').run(ctx);
    expect(calls.overwrites).toEqual([['g1', { SendMessages: false }], ['g1', { SendMessages: null }]]);
    expect(opened.title).toBe('Salon rouvert');
  });

  it('borne purge et slowmode avant d’appeler Discord', async () => {
    const { channel, calls } = channelWithCalls();
    const ctx = baseCtx(channel);
    const purged: any = await command('purge').run(ctx, { number: 999 });
    expect(calls.bulkDelete).toEqual([[100, true]]);
    expect(purged.title).toBe('Messages supprimés');
    expect(purged.description).toBe('100 messages ont été supprimés.');

    const slow: any = await command('slowmode').run(ctx, { number: 999999 });
    expect(calls.rate).toEqual([21600]);
    expect(slow.title).toBe('Mode lent réglé');
  });

  it('envoie réellement le texte de say dans le salon', async () => {
    const { channel, calls } = channelWithCalls();
    const ctx = baseCtx(channel);
    const out: any = await command('say').run(ctx, { value: 'Bonjour serveur' });
    expect(calls.sent).toEqual(['Bonjour serveur']);
    expect(out.title).toBe('Message envoyé');
  });

  it('lève un bannissement réel et refuse un identifiant non banni', async () => {
    const { channel } = channelWithCalls();
    const removed: unknown[][] = [];
    const ctx = baseCtx(channel, {
      guild: {
        bans: {
          fetch: async (id: string) => (id === '123456789' ? { user: { tag: 'cible#0001' } } : null),
          remove: async (...args: unknown[]) => { removed.push(args); },
        },
      },
    });
    const out: any = await command('unban').run(ctx, { value: '<@123456789>' });
    expect(removed).toEqual([['123456789', 'Débannissement']]);
    expect(out.title).toBe('Bannissement levé');

    const missing: any = await command('unban').run(ctx, { value: '999' });
    expect(missing.title).toBe('Pas de bannissement');
    expect(removed).toHaveLength(1);
  });
});
