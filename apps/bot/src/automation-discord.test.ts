import { describe, expect, it } from 'vitest';
import type { Client } from 'discord.js';
import { createDiscordAutomationGateway } from './automation-discord';

interface FakeDiscordOptions {
  rolePosition?: number;
  botPosition?: number;
  targetPosition?: number;
  roleManaged?: boolean;
  alreadyHasRole?: boolean;
}

function setup(options: FakeDiscordOptions = {}) {
  const sentChannels: unknown[] = [];
  const sentDms: unknown[] = [];
  const roleAdds: string[] = [];
  const added = new Set<string>(options.alreadyHasRole ? ['role-1'] : []);
  const role = { id: 'role-1', name: 'Membre', position: options.rolePosition ?? 2, managed: options.roleManaged ?? false };
  const member = {
    id: 'u1',
    roles: {
      highest: { position: options.targetPosition ?? 1 },
      cache: { has: (id: string) => added.has(id) },
      add: async (target: { id: string }) => { roleAdds.push(target.id); added.add(target.id); },
    },
  };
  const channel = {
    id: 'chan-1',
    isTextBased: () => true,
    send: async (payload: unknown) => { sentChannels.push(payload); return { id: 'msg-1' }; },
  };
  const user = {
    id: 'u1',
    send: async (payload: unknown) => { sentDms.push(payload); return { id: 'dm-1' }; },
  };
  const guild = {
    id: 'guild-1',
    roles: {
      cache: new Map([[role.id, role]]),
      fetch: async (id: string) => id === role.id ? role : null,
    },
    members: {
      me: { roles: { highest: { position: options.botPosition ?? 5 } } },
      fetch: async (id: string) => id === 'u1' ? member : null,
    },
    channels: { cache: new Map([[channel.id, channel]]) },
  };
  const client = {
    guilds: { cache: new Map([[guild.id, guild]]) },
    users: { fetch: async (id: string) => id === 'u1' ? user : null },
  };
  return { client: client as unknown as Client, sentChannels, sentDms, roleAdds };
}

describe('V2-12 — adaptateur Discord des actions d’automatisation', () => {
  it('envoie les alertes salon et DM sans mentions implicites', async () => {
    const fake = setup();
    const gateway = createDiscordAutomationGateway(() => fake.client);
    expect(await gateway.sendChannelAlert({ guildId: 'guild-1', channelId: 'chan-1', content: 'Alerte salon' })).toEqual({ messageId: 'msg-1' });
    expect(await gateway.sendDirectAlert({ guildId: 'guild-1', userId: 'u1', content: 'Alerte DM' })).toEqual({ messageId: 'dm-1' });
    expect(fake.sentChannels).toEqual([{ content: 'Alerte salon', allowedMentions: { parse: [] } }]);
    expect(fake.sentDms).toEqual([{ content: 'Alerte DM', allowedMentions: { parse: [] } }]);
  });

  it('échoue proprement si le client Discord est absent ou le salon introuvable', async () => {
    await expect(createDiscordAutomationGateway(() => null).sendChannelAlert({ guildId: 'guild-1', channelId: 'chan-1', content: 'x' })).rejects.toThrow('discord_unavailable');
    const fake = setup();
    const gateway = createDiscordAutomationGateway(() => fake.client);
    await expect(gateway.sendChannelAlert({ guildId: 'guild-1', channelId: 'inconnu', content: 'x' })).rejects.toThrow('channel_not_found');
    await expect(gateway.sendDirectAlert({ guildId: 'guild-1', userId: 'inconnu', content: 'x' })).rejects.toThrow('user_not_found');
  });

  it('attribue un rôle inférieur au bot puis devient idempotent si le membre l’a déjà', async () => {
    const fake = setup();
    const gateway = createDiscordAutomationGateway(() => fake.client);
    expect(await gateway.assignRole({ guildId: 'guild-1', userId: 'u1', roleId: 'role-1' })).toEqual({ ok: true, alreadyAssigned: false, roleName: 'Membre' });
    expect(fake.roleAdds).toEqual(['role-1']);
    expect(await gateway.assignRole({ guildId: 'guild-1', userId: 'u1', roleId: 'role-1' })).toEqual({ ok: true, alreadyAssigned: true, roleName: 'Membre' });
    expect(fake.roleAdds).toEqual(['role-1']);
  });

  it('refuse un rôle au-dessus du bot, une cible au-dessus du bot et un rôle géré', async () => {
    const highRole = setup({ rolePosition: 5, botPosition: 5 });
    expect(await createDiscordAutomationGateway(() => highRole.client).assignRole({ guildId: 'guild-1', userId: 'u1', roleId: 'role-1' })).toEqual({ ok: false, reason: 'role_not_below_bot' });
    expect(highRole.roleAdds).toHaveLength(0);
    const highTarget = setup({ rolePosition: 2, botPosition: 5, targetPosition: 5 });
    expect(await createDiscordAutomationGateway(() => highTarget.client).assignRole({ guildId: 'guild-1', userId: 'u1', roleId: 'role-1' })).toEqual({ ok: false, reason: 'target_not_below_bot' });
    expect(highTarget.roleAdds).toHaveLength(0);
    const managed = setup({ roleManaged: true });
    expect(await createDiscordAutomationGateway(() => managed.client).assignRole({ guildId: 'guild-1', userId: 'u1', roleId: 'role-1' })).toEqual({ ok: false, reason: 'role_managed' });
    expect(managed.roleAdds).toHaveLength(0);
    const normal = setup();
    const gateway = createDiscordAutomationGateway(() => normal.client);
    expect(await gateway.assignRole({ guildId: 'guild-1', userId: 'u1', roleId: 'inconnu' })).toEqual({ ok: false, reason: 'role_not_found' });
    expect(await gateway.assignRole({ guildId: 'inconnu', userId: 'u1', roleId: 'role-1' })).toEqual({ ok: false, reason: 'guild_not_found' });
  });
});
