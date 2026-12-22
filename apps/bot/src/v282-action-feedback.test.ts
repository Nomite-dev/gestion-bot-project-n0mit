import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { attemptDiscordAction, describeDiscordFailure, discordErrorCode, failureEmbed, successEmbed } from './action-feedback';
import { EXTRA_PACKS } from './packs3';
import { CHANGELOG, VERSION } from './changelog';
import { REGISTRY, SLASH_JSON } from './commands';
import { planSlashSync } from './slash-sync';

const ROOT = process.cwd();
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');
const rappelPayload = {
  name: 'rappel',
  description: 'Creer, lister ou annuler un rappel personnel borne.',
  options: [{ type: 3, name: 'action', description: 'Action', required: true, choices: [{ name: 'Creer', value: 'creer' }] }],
};
const autresModules = Array.from({ length: 19 }, (_, i) => ({ name: 'module-neutre-' + String(i + 1).padStart(2, '0'), description: 'Commande de module existante' }));
const plan = planSlashSync({ moduleCommands: [rappelPayload, ...autresModules], botCommands: SLASH_JSON });

function discordError(code: number, message: string) {
  return Object.assign(new Error(message), { code });
}

function memberWith(overrides: Record<string, unknown> = {}) {
  return {
    id: '123456789012345678',
    user: { tag: 'Alice#0001' },
    kick: vi.fn(async () => undefined),
    ban: vi.fn(async () => undefined),
    timeout: vi.fn(async () => undefined),
    ...overrides,
  };
}

function ctxWith(guildOverrides: Record<string, unknown> = {}, args: string[] = []) {
  return {
    botId: 'bot-1',
    channelId: 'chan-1',
    guild: {
      id: 'guild-1',
      members: { fetch: vi.fn(async () => memberWith()) },
      bans: { remove: vi.fn(async () => undefined) },
      channels: { cache: new Map() },
      ...guildOverrides,
    },
    member: null,
    args,
    prefix: '!',
    licence: '',
    plan: 'free',
    botName: 'Nomite',
    guildCount: 1,
    uptimeSec: 10,
    pingMs: 20,
  } as never;
}

function command(name: string) {
  const found = EXTRA_PACKS.find((item) => item.name === name);
  expect(found).toBeTruthy();
  return found!;
}

describe('V2-82 - qualite reelle des commandes moderation et tickets', () => {
  it('mappe les erreurs Discord en messages exploitables sans fuite de message brut', () => {
    expect(discordErrorCode(discordError(50013, 'Missing Permissions (50013)'))).toBe('50013');
    expect(discordErrorCode({ code: '10007' })).toBe('10007');
    expect(discordErrorCode('boom')).toBe('');
    expect(describeDiscordFailure(discordError(50013, 'Missing Permissions'))).toContain('Permissions insuffisantes');
    expect(describeDiscordFailure(discordError(50007, 'Cannot execute action on a member'))).toContain('Hierarchie insuffisante');
    expect(describeDiscordFailure(discordError(10007, 'Unknown Member'))).toContain('Membre introuvable');
    expect(describeDiscordFailure(discordError(10003, 'Unknown Channel'))).toContain('Salon introuvable');
    expect(describeDiscordFailure(discordError(10013, 'Unknown User'))).toContain('Utilisateur introuvable');
    expect(describeDiscordFailure(discordError(50035, 'Invalid Form Body'))).toContain('Parametres invalides');
    expect(describeDiscordFailure(discordError(429, 'Rate limit'))).toContain('limite temporairement');
    expect(describeDiscordFailure(new Error('request timed out'))).toContain('pas repondu a temps');
    const unknown = describeDiscordFailure(new Error('token=SUPERSECRET boom'));
    expect(unknown).not.toContain('SUPERSECRET');
    expect(unknown).toContain('Action Discord refusee');
  });

  it('retourne un resultat borne en succes comme en erreur', async () => {
    const ok = await attemptDiscordAction(async () => 'fait');
    expect(ok).toEqual({ ok: true, value: 'fait' });
    const failure = await attemptDiscordAction(async () => { throw discordError(50013, 'Missing Permissions'); });
    expect(failure.ok).toBe(false);
    if (!failure.ok) expect(discordErrorCode(failure.error)).toBe('50013');
    const embed = failureEmbed('Bannissement impossible', failure.ok ? null : failure.error, { action: 'Bannir', target: 'Alice#0001' });
    expect(embed.title).toBe('Bannissement impossible');
    expect(embed.description).toContain('Permissions insuffisantes');
    expect(embed.description).toContain('Alice#0001');
    expect(embed.footer).toContain('n0mit');
    const long = failureEmbed('Titre '.repeat(50), new Error('x'.repeat(2000)), { target: 'y'.repeat(500) });
    expect(long.title.length).toBeLessThanOrEqual(100);
    expect((long.description ?? '').length).toBeLessThanOrEqual(900);
    expect(long.title).not.toContain('SUPERSECRET');
    const okEmbed = successEmbed('Succes', 'Description', Array.from({ length: 12 }, (_, i) => ({ name: 'Champ ' + i, value: 'v'.repeat(1500), inline: i % 2 === 0 })));
    expect(okEmbed.title).toBe('Succes');
    expect(okEmbed.fields).toHaveLength(8);
    for (const field of okEmbed.fields ?? []) expect(field.value.length).toBeLessThanOrEqual(900);
  });

  it('renvoie un echec clair et na aucune sanction en cas d erreur moderation', async () => {
    const missing = discordError(50013, 'Missing Permissions');
    const member = memberWith({ kick: vi.fn(async () => { throw missing; }), ban: vi.fn(async () => { throw missing; }), timeout: vi.fn(async () => { throw missing; }) });
    const guild = { id: 'guild-1', members: { fetch: vi.fn(async () => member) }, bans: { remove: vi.fn(async () => { throw missing; }) }, channels: { cache: new Map() } };
    const kick = await command('renvoyer').run(ctxWith(guild, ['<@123>', 'spam']), {} as never);
    expect(kick.title).toBe('Expulsion impossible');
    expect(kick.description).toContain('Permissions insuffisantes');
    expect(member.kick).toHaveBeenCalledWith('spam');
    const ban = await command('bannir').run(ctxWith(guild, ['<@123>', 'raid']), {} as never);
    expect(ban.title).toBe('Bannissement impossible');
    expect(member.ban).toHaveBeenCalledWith({ reason: 'raid' });
    const unban = await command('debannir').run(ctxWith(guild, ['123456789012345678']), {} as never);
    expect(unban.title).toBe('Debannissement impossible');
    expect(guild.bans.remove).toHaveBeenCalled();
    const timeout = await command('exclusion-temp').run(ctxWith(guild, ['<@123>', '30', 'spam']), {} as never);
    expect(timeout.title).toBe('Exclusion impossible');
    expect(member.timeout).toHaveBeenCalledWith(30 * 60000, 'spam');
    const unmute = await command('fin-exclusion').run(ctxWith(guild, ['<@123>']), {} as never);
    expect(unmute.title).toBe('Retrait impossible');
    expect(member.timeout).toHaveBeenCalledWith(null);
    const text = read('apps/bot/src/packs3.ts');
    expect(text).toContain("if (!res.ok) return failureEmbed('Bannissement impossible'");
    expect(text).toContain("if (!res.ok) return failureEmbed('Expulsion impossible'");
  });

  it('valide tickets et presente le resultat reel ou l erreur', async () => {
    const missing = discordError(50013, 'Missing Permissions');
    const channel = {
      id: 'chan-1',
      permissionOverwrites: { edit: vi.fn(async () => undefined), delete: vi.fn(async () => undefined) },
      setName: vi.fn(async () => undefined),
    };
    const member = memberWith();
    const guild = { id: 'guild-1', members: { fetch: vi.fn(async () => member) }, bans: { remove: vi.fn() }, channels: { cache: new Map([['chan-1', channel]]) } };
    const added = await command('ticket-ajouter').run(ctxWith(guild, ['<@123>']), {} as never);
    expect(added.title).toBe('Membre ajoute au ticket');
    expect(channel.permissionOverwrites.edit).toHaveBeenCalledWith('123456789012345678', { ViewChannel: true, SendMessages: true, ReadMessageHistory: true });
    const removed = await command('ticket-retirer').run(ctxWith(guild, ['<@123>']), {} as never);
    expect(removed.title).toBe('Membre retire du ticket');
    expect(channel.permissionOverwrites.delete).toHaveBeenCalledWith('123456789012345678');
    const renamed = await command('ticket-renommer').run(ctxWith(guild, ['Client', 'Martin!']), {} as never);
    expect(renamed.title).toBe('Ticket renomme');
    expect(channel.setName).toHaveBeenCalledWith('ticket-client-martin');
    expect(renamed.description).toContain('ticket-client-martin');
    channel.permissionOverwrites.edit.mockRejectedValueOnce(missing);
    const denied = await command('ticket-ajouter').run(ctxWith(guild, ['<@123>']), {} as never);
    expect(denied.title).toBe('Ajout impossible');
    expect(denied.description).toContain('Permissions insuffisantes');
    channel.permissionOverwrites.delete.mockRejectedValueOnce(missing);
    const deniedRemove = await command('ticket-retirer').run(ctxWith(guild, ['<@123>']), {} as never);
    expect(deniedRemove.title).toBe('Retrait impossible');
    channel.setName.mockRejectedValueOnce(discordError(50007, 'Cannot execute action'));
    const deniedRename = await command('ticket-renommer').run(ctxWith(guild, ['Nouveau']), {} as never);
    expect(deniedRename.title).toBe('Renommage impossible');
    expect(deniedRename.description).toContain('Hierarchie insuffisante');
    const invalid = await command('ticket-renommer').run(ctxWith(guild, ['!!!']), {} as never);
    expect(invalid.title).toBe('Renommage impossible');
    expect(invalid.description).toContain('Parametres invalides');
    const noMember = await command('ticket-ajouter').run(ctxWith({ ...guild, members: { fetch: vi.fn(async () => null) } }, ['<@nope>']), {} as never);
    expect(noMember.title).toBe('Ajout impossible');
    expect(noMember.description).toContain('Membre introuvable');
  });

  it('publie 0.3.18, documente la livraison et garde slash et migrations', () => {
    expect(VERSION).toBe(CHANGELOG[0]?.version);
    expect(CHANGELOG.some((entry) => entry.version === '0.3.18')).toBe(true);
    expect(CHANGELOG.some((entry) => entry.version === '0.3.17')).toBe(true);
    const note = read('docs/v2-82-commandes-qualite.md');
    expect(note).toContain('V2-82');
    expect(note).toContain('435 / 223 / 23');
    expect(note).toContain('25 migrations');
    expect(REGISTRY.all()).toHaveLength(415);
    expect(SLASH_JSON).toHaveLength(415);
    expect(plan.counts.available).toBe(435);
    expect(plan.counts.unique).toBe(223);
    expect(plan.counts.skipped).toBe(23);
    const migrations = readdirSync(join(ROOT, 'packages/database/prisma/migrations'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && readFileSync(join(ROOT, 'packages/database/prisma/migrations', entry.name, 'migration.sql'), 'utf8').length > 0).length;
    expect(migrations).toBe(25);
  });
});
