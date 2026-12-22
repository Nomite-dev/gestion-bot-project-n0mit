import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PermissionFlagsBits } from 'discord.js';

const db = vi.hoisted(() => ({
  sanction: { findMany: vi.fn(), count: vi.fn() },
  guildConfig: { findUnique: vi.fn(), upsert: vi.fn() },
  moduleSettings: { findUnique: vi.fn() },
  botEvent: { create: vi.fn() },
}));
vi.mock('@nomite/database', () => ({ prisma: db, sanctionEvents: { on: () => {} } }));

import { boundedNotice, buildSanctionHistoryEmbed, checkPrefixInput, saveGuildPrefix } from './command-quality';
import { COMMANDS, REGISTRY, SLASH_JSON, findCommand } from './commands';
import { EXTRA_PACKS } from './packs3';
import { CHANGELOG, VERSION } from './changelog';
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

function command(name: string) {
  const found = COMMANDS.find((item) => item.name === name) ?? EXTRA_PACKS.find((item) => item.name === name);
  expect(found, name).toBeTruthy();
  return found!;
}

function ctx(over: Record<string, any> = {}) {
  const { guild: guildOver, ...rest } = over;
  const guild = guildOver === null ? null : {
    id: 'g1', name: 'Serveur test', ownerId: 'owner1', channels: { cache: new Map() }, ...(guildOver ?? {}),
  };
  return {
    botId: 'b1', channelId: 'c1', prefix: '!', args: [], licence: 'free', plan: 'free', botName: 'Nomite',
    guildCount: 1, uptimeSec: 60, pingMs: 10, guild,
    member: { id: 'u1', permissions: { has: () => true } },
    ...rest,
  } as any;
}

beforeEach(() => {
  vi.clearAllMocks();
  db.guildConfig.upsert.mockResolvedValue({});
  db.guildConfig.findUnique.mockResolvedValue(null);
  db.moduleSettings.findUnique.mockResolvedValue(null);
  db.sanction.findMany.mockResolvedValue([]);
  db.sanction.count.mockResolvedValue(0);
});

describe('V2-83 - premier lot de commandes historiques', () => {
  it('valide les prefixes, borne les notices et construit un dossier de sanctions borne', () => {
    expect(checkPrefixInput('')).toMatchObject({ ok: false });
    expect(checkPrefixInput('!!!!')).toMatchObject({ ok: false });
    expect(checkPrefixInput('a b')).toMatchObject({ ok: false });
    expect(checkPrefixInput('  ?  ')).toEqual({ ok: true, value: '?' });
    expect(checkPrefixInput('!!!')).toEqual({ ok: true, value: '!!!' });
    const notice = boundedNotice('T'.repeat(200), 'D'.repeat(2000));
    expect((notice.title ?? '').length).toBeLessThanOrEqual(100);
    expect((notice.description ?? '').length).toBeLessThanOrEqual(900);
    const rows = Array.from({ length: 20 }, (_, i) => ({ type: 'warn', reason: 'r'.repeat(900), createdAt: new Date('2026-12-20T00:00:00Z'), caseNumber: i + 1 }));
    const history = buildSanctionHistoryEmbed('Alice#0001', rows, 42);
    expect(history.title).toContain('Alice#0001');
    expect(history.fields?.[0]).toEqual({ name: 'Total', value: '42', inline: true });
    expect(history.fields).toHaveLength(16);
    for (const field of history.fields ?? []) expect(field.value.length).toBeLessThanOrEqual(900);
    expect(history.footer).toContain('15');
    expect(history.description).toContain('Sanctions');
    const empty = buildSanctionHistoryEmbed('Bob#0002', [], 0);
    expect(empty.description).toContain('Aucune sanction');
    expect(empty.fields).toHaveLength(1);
  });

  it('valide prefixe et enregistre reellement via saveGuildPrefix avec erreur explicite', async () => {
    expect(command('prefixe').permission).toBe(PermissionFlagsBits.ManageGuild);
    const invalid: any = await command('prefixe').run(ctx(), { value: 'trop-long' });
    expect(invalid.title).toBe('Prefixe invalide');
    const spaced: any = await command('prefixe').run(ctx(), { value: 'a b' });
    expect(spaced.title).toBe('Prefixe invalide');
    const ok: any = await command('prefixe').run(ctx(), { value: ' ? ' });
    expect(ok.title).toBe('Prefixe mis a jour');
    expect(ok.description).toContain('?');
    const saved = await saveGuildPrefix('b1', 'g1', '?');
    expect(saved.ok).toBe(true);
    expect(db.guildConfig.upsert).toHaveBeenCalledWith({
      where: { botId_guildId: { botId: 'b1', guildId: 'g1' } },
      update: { prefix: '?', onboarded: true },
      create: { botId: 'b1', guildId: 'g1', prefix: '?', onboarded: true },
    });
    db.guildConfig.upsert.mockRejectedValueOnce(new Error('db down token=SECRET_PREFIX'));
    const failed = await saveGuildPrefix('b1', 'g1', '!');
    expect(failed.ok).toBe(false);
    expect(JSON.stringify(failed)).not.toContain('SECRET_PREFIX');
    const botSrc = read('apps/bot/src/bots.ts');
    expect(botSrc).toContain('const saved = await saveGuildPrefix(bot.id, msg.guild.id, p);');
    expect(botSrc).toContain('const saved = await saveGuildPrefix(bot.id, i.guild.id, p);');
  });

  it('publie reellement une annonce bornee et signale les echecs sans message fantome', async () => {
    expect(command('annonce').permission).toBe(PermissionFlagsBits.ManageGuild);
    const sent: any[] = [];
    const send = vi.fn(async (payload: any) => { sent.push(payload); return { id: 'm1' }; });
    const channel = { id: 'c1', name: 'annonces', send };
    const guild = { id: 'g1', name: 'Serveur test', channels: { cache: new Map([['c1', channel]]) } };
    const out: any = await command('annonce').run(ctx({ guild }), { value: 'Bonjour le serveur' });
    expect(send).toHaveBeenCalledTimes(1);
    const embed = sent[0].embeds[0].toJSON();
    expect(String(embed.title)).toContain('Annonce');
    expect(String(embed.description)).toContain('Bonjour le serveur');
    expect(out.title).toBe('Annonce envoyee');
    expect(out.description).toContain('<#c1>');
    const longOut: any = await command('annonce').run(ctx({ guild }), { value: 'x'.repeat(3000) });
    expect(send).toHaveBeenCalledTimes(2);
    expect(String(sent[1].embeds[0].toJSON().description).length).toBeLessThanOrEqual(1900);
    expect(longOut.fields?.[0]?.value.length).toBeLessThanOrEqual(900);
    const empty: any = await command('annonce').run(ctx({ guild }), { value: '   ' });
    expect(empty.title).toBe('Annonce impossible');
    expect(send).toHaveBeenCalledTimes(2);
    send.mockRejectedValueOnce(Object.assign(new Error('Missing Permissions'), { code: 50013 }));
    const denied: any = await command('annonce').run(ctx({ guild }), { value: 'Test' });
    expect(denied.title).toBe('Annonce impossible');
    expect(denied.description).toContain('Permissions insuffisantes');
    const missing: any = await command('annonce').run(ctx({ guild: { id: 'g1', name: 'Serveur test', channels: { cache: new Map() } } }), { value: 'Test' });
    expect(missing.title).toBe('Annonce impossible');
  });

  it('execute clean comme purge, borne la quantite et remonte les erreurs reelles', async () => {
    expect(command('purge').alias).toContain('clean');
    const purge = REGISTRY.get('clean');
    expect(purge?.name).toBe('purge');
    expect(purge?.permission).toBe(PermissionFlagsBits.ManageMessages);
    const calls: any[] = [];
    const bulkDelete = vi.fn(async (...args: any[]) => { calls.push(args); return { size: args[0] }; });
    const guild = { id: 'g1', channels: { cache: new Map([['c1', { id: 'c1', bulkDelete }]]) } };
    const out: any = await purge!.run(ctx({ guild }), { number: 999 });
    expect(calls).toEqual([[100, true]]);
    expect(out.title.startsWith('Messages supprim')).toBe(true);
    expect(out.description).toContain('100 messages');
    bulkDelete.mockRejectedValueOnce(Object.assign(new Error('You can only bulk delete messages that are under 14 days old.'), { code: 50034 }));
    const failed: any = await purge!.run(ctx({ guild }), { number: 5 });
    expect(failed.title).toBe('Suppression impossible');
    expect(failed.description).toContain('Messages trop anciens');
    const noChannel: any = await purge!.run(ctx({ guild: { id: 'g1', channels: { cache: new Map() } } }), { number: 5 });
    expect(noChannel.title).toBe('Suppression impossible');
  });

  it('lit un dossier de sanctions borne et signale une base indisponible', async () => {
    expect(command('avertissements').permission).toBe(PermissionFlagsBits.ModerateMembers);
    const rows = Array.from({ length: 20 }, (_, i) => ({ type: 'warn', reason: 'motif ' + i + ' ' + 'r'.repeat(800), createdAt: new Date('2026-12-20T00:00:00Z'), caseNumber: i + 1 }));
    db.sanction.findMany.mockResolvedValueOnce(rows);
    db.sanction.count.mockResolvedValueOnce(42);
    const member = { id: 'u2', user: { tag: 'Alice#0001' } };
    const out: any = await command('avertissements').run(ctx(), { member } as never);
    expect(out.title).toContain('Alice#0001');
    expect(out.fields?.[0]).toEqual({ name: 'Total', value: '42', inline: true });
    expect(out.fields).toHaveLength(16);
    for (const field of out.fields ?? []) expect(field.value.length).toBeLessThanOrEqual(900);
    expect(db.sanction.findMany).toHaveBeenCalledWith({ where: { botId: 'b1', guildId: 'g1', userId: 'u2' }, orderBy: { createdAt: 'desc' }, take: 15 });
    expect(db.sanction.count).toHaveBeenCalledWith({ where: { botId: 'b1', guildId: 'g1', userId: 'u2' } });
    db.sanction.findMany.mockRejectedValueOnce(new Error('db down token=SECRET_SANCTION'));
    const failed: any = await command('avertissements').run(ctx(), { member } as never);
    expect(failed.title).toBe('Historique indisponible');
    expect(JSON.stringify(failed)).not.toContain('SECRET_SANCTION');
    const missing: any = await command('avertissements').run(ctx(), {});
    expect(missing.title).toBe('Membre introuvable');
  });

  it('affiche les regles automod reelles, borne les seuils et refuse un etat invente', async () => {
    db.moduleSettings.findUnique.mockResolvedValueOnce({ settings: { mentions: 9, words: ['a', 'b'], exemptRoles: ['r1'], invites: false, links: true } });
    db.guildConfig.findUnique.mockResolvedValueOnce({ automod: true });
    const out: any = await command('automod-etat').run(ctx(), {} as never);
    expect(out.title.toLowerCase()).toContain('automod');
    expect(out.description).toContain('active');
    expect(out.fields).toHaveLength(6);
    expect(out.fields.find((f: any) => String(f.name).startsWith('Invitations')).value).toContain('Autoris');
    expect(out.fields.find((f: any) => String(f.name).includes('mentions')).value).toBe('9');
    expect(out.fields.find((f: any) => String(f.name).startsWith('Mots')).value).toBe('2');
    expect(out.footer).toContain('automod');
    db.moduleSettings.findUnique.mockResolvedValueOnce({ settings: { mentions: 999 } });
    db.guildConfig.findUnique.mockResolvedValueOnce({ automod: true });
    const clamped: any = await command('automod-etat').run(ctx(), {} as never);
    expect(clamped.fields.find((f: any) => String(f.name).includes('mentions')).value).toBe('50');
    db.moduleSettings.findUnique.mockRejectedValueOnce(new Error('db down token=SECRET_AUTO'));
    const failed: any = await command('automod-etat').run(ctx(), {} as never);
    expect(failed.title).toContain('indisponible');
    expect(JSON.stringify(failed)).not.toContain('SECRET_AUTO');
    const noGuild: any = await command('automod-etat').run(ctx({ guild: null }), {} as never);
    expect(noGuild.title).toBe('Serveur uniquement');
  });

  it('affiche antiraid reel, borne le seuil et signale une base indisponible', async () => {
    db.moduleSettings.findUnique.mockResolvedValueOnce({ settings: { enabled: true, joinsPerMinute: 999 } });
    const active: any = await command('antiraid-etat').run(ctx(), {} as never);
    expect(active.title).toContain('Antiraid');
    expect(active.fields.find((f: any) => String(f.name).includes('Protection')).value).toContain('Active');
    expect(active.fields.find((f: any) => String(f.name).includes('Seuil')).value).toContain('50');
    db.moduleSettings.findUnique.mockResolvedValueOnce(null);
    const inactive: any = await command('antiraid-etat').run(ctx(), {} as never);
    expect(inactive.description).toContain('inactive');
    expect(inactive.fields.find((f: any) => String(f.name).includes('Seuil')).value).toContain('8');
    db.moduleSettings.findUnique.mockRejectedValueOnce(new Error('db down token=SECRET_ANTI'));
    const failed: any = await command('antiraid-etat').run(ctx(), {} as never);
    expect(failed.title).toContain('indisponible');
    expect(JSON.stringify(failed)).not.toContain('SECRET_ANTI');
    const noGuild: any = await command('antiraid-etat').run(ctx({ guild: null }), {} as never);
    expect(noGuild.title).toBe('Serveur uniquement');
  });

  it('publie 0.3.19, documente la livraison et garde slash et migrations', () => {
    expect(VERSION).toBe(CHANGELOG[0]?.version);
    expect(CHANGELOG.some((entry) => entry.version === '0.3.19')).toBe(true);
    expect(CHANGELOG.some((entry) => entry.version === '0.3.18')).toBe(true);
    for (const name of ['clean', 'annonce', 'prefixe', 'avertissements', 'antiraid-etat', 'automod-etat']) {
      expect(findCommand(name), name).toBeTruthy();
    }
    const note = read('docs/v2-83-commandes-lot1.md');
    expect(note).toContain('V2-83');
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
