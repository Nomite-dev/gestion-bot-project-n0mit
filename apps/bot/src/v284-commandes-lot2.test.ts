import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PermissionFlagsBits } from 'discord.js';

const db = vi.hoisted(() => ({
  sanction: { findMany: vi.fn(), count: vi.fn(), create: vi.fn() },
  moduleSettings: { findUnique: vi.fn() },
  ticket: { findMany: vi.fn(), count: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
  guildConfig: { findUnique: vi.fn() },
}));
vi.mock('@nomite/database', () => ({ prisma: db, sanctionEvents: { on: () => {} } }));

import {
  buildForbiddenWordsEmbed,
  buildOpenTicketsEmbed,
  buildRecentSanctionsEmbed,
  matchOpenTicket,
  normalizeForbiddenWords,
} from './command-quality-lot2';
import { REGISTRY, SLASH_JSON, findCommand } from './commands';
import { buildModPanel } from './admin-panels';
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
  db.sanction.findMany.mockResolvedValue([]);
  db.sanction.count.mockResolvedValue(0);
  db.sanction.create.mockResolvedValue({});
  db.moduleSettings.findUnique.mockResolvedValue(null);
  db.ticket.findMany.mockResolvedValue([]);
  db.ticket.count.mockResolvedValue(0);
  db.ticket.findFirst.mockResolvedValue(null);
  db.ticket.update.mockResolvedValue({});
  db.guildConfig.findUnique.mockResolvedValue(null);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('V2-84 - deuxieme lot de commandes historiques', () => {
  it('borne les sanctions recentes, les mots interdits et les tickets ouverts', () => {
    const rows = Array.from({ length: 20 }, (_, i) => ({
      userId: String(1000 + i), type: 'warn', reason: 'r'.repeat(1200), createdAt: new Date('2026-12-20T00:00:00Z'), caseNumber: i + 1,
    }));
    const recent = buildRecentSanctionsEmbed(rows, 42);
    expect(recent.title).toContain('Sanctions');
    expect(recent.fields?.[0]).toEqual({ name: 'Total', value: '42', inline: true });
    expect(recent.fields).toHaveLength(16);
    for (const field of recent.fields ?? []) expect(field.value.length).toBeLessThanOrEqual(900);
    expect(recent.description).toContain('42');
    expect(recent.description).toContain('15');
    const emptyRecent = buildRecentSanctionsEmbed([], 0);
    expect(emptyRecent.description).toContain('Aucune sanction');
    expect(emptyRecent.fields).toHaveLength(1);

    expect(normalizeForbiddenWords(null)).toEqual([]);
    expect(normalizeForbiddenWords({ words: 'x' })).toEqual([]);
    expect(normalizeForbiddenWords({ words: [' spam ', 'pub', 'SPAM', 123, 'evil word'] })).toEqual(['spam', 'pub', 'evil word']);
    const manyWords = Array.from({ length: 150 }, (_, i) => 'mot' + (i + 1) + '-' + 'x'.repeat(60));
    const words = buildForbiddenWordsEmbed({ words: manyWords });
    expect(words.fields).toHaveLength(2);
    expect(words.fields?.[0]).toEqual({ name: 'Total', value: '150', inline: true });
    expect((words.fields?.[1]?.value ?? '').length).toBeLessThanOrEqual(900);
    expect(words.fields?.[1]?.value).toContain('non affich');
    expect(buildForbiddenWordsEmbed(null).fields?.[0]).toEqual({ name: 'Total', value: '0', inline: true });

    const ticketRows = Array.from({ length: 15 }, (_, i) => ({ id: 't' + i, channelId: 'c' + i, userId: 'u' + i, subject: 's'.repeat(500) }));
    const tickets = buildOpenTicketsEmbed(ticketRows, 30, '?');
    expect(tickets.title).toBe('Tickets ouverts');
    expect(tickets.fields?.[0]).toEqual({ name: 'Total', value: '30', inline: true });
    expect(tickets.fields).toHaveLength(11);
    for (const field of tickets.fields ?? []) expect(field.value.length).toBeLessThanOrEqual(900);
    expect(tickets.description).toContain('30');
    expect(tickets.description).toContain('10');
    const emptyTickets = buildOpenTicketsEmbed([], 0, '?');
    expect(emptyTickets.fields?.[1]).toEqual({ name: 'Ouvrir', value: '?ticket', inline: true });

    const choices = [{ id: 'ticket-123456', channelId: 'c1' }, { id: 'ticket-abcdef', channelId: 'c2' }];
    expect(matchOpenTicket(choices, '123456')).toEqual({ ok: true, ticket: choices[0] });
    expect(matchOpenTicket(choices, '<#c2>')).toEqual({ ok: true, ticket: choices[1] });
    expect(matchOpenTicket([{ id: 'ticket-abc' }, { id: 'other-abc' }], 'abc')).toEqual({ ok: false, reason: 'ambiguous' });
    expect(matchOpenTicket(choices, 'zzz')).toEqual({ ok: false, reason: 'not_found' });
    expect(matchOpenTicket(choices, '')).toEqual({ ok: false, reason: 'not_found' });
  });

  it('lit les sanctions recentes avec total exact et signale une base indisponible', async () => {
    const recent = findCommand('sanctions-recentes');
    expect(recent).toBeTruthy();
    expect(findCommand('dernieres-sanctions')).toBe(recent);
    expect(recent?.alias).toContain('dernieres-sanctions');
    const rows = Array.from({ length: 20 }, (_, i) => ({
      userId: String(1000 + i), type: 'warn', reason: 'motif ' + i + ' ' + 'r'.repeat(900), createdAt: new Date('2026-12-20T00:00:00Z'), caseNumber: i + 1,
    }));
    db.sanction.findMany.mockResolvedValueOnce(rows);
    db.sanction.count.mockResolvedValueOnce(42);
    const out: any = await recent!.run(ctx(), undefined);
    expect(out.title).toContain('Sanctions');
    expect(out.fields?.[0]).toEqual({ name: 'Total', value: '42', inline: true });
    expect(out.fields).toHaveLength(16);
    for (const field of out.fields ?? []) expect(field.value.length).toBeLessThanOrEqual(900);
    expect(db.sanction.findMany).toHaveBeenCalledWith({ where: { botId: 'b1', guildId: 'g1' }, orderBy: { createdAt: 'desc' }, take: 15 });
    expect(db.sanction.count).toHaveBeenCalledWith({ where: { botId: 'b1', guildId: 'g1' } });
    const noGuild: any = await recent!.run(ctx({ guild: null }), undefined);
    expect(noGuild.title).toBe('Serveur uniquement');
    db.sanction.findMany.mockRejectedValueOnce(new Error('db down token=SECRET_SANCTION2'));
    const failed: any = await recent!.run(ctx(), undefined);
    expect(failed.title).toContain('indisponible');
    expect(JSON.stringify(failed)).not.toContain('SECRET_SANCTION2');
  });

  it('lit les mots interdits, deduplique et remonte les erreurs de stockage', async () => {
    const cmd = findCommand('mots-interdits');
    expect(cmd).toBeTruthy();
    db.moduleSettings.findUnique.mockResolvedValueOnce({ settings: { words: ['spam', 'pub', 'spam'] } });
    const out: any = await cmd!.run(ctx(), undefined);
    expect(out.title).toBe('Mots interdits');
    expect(out.fields?.[0]).toEqual({ name: 'Total', value: '2', inline: true });
    expect(out.fields?.[1]?.value).toContain('spam');
    expect(db.moduleSettings.findUnique).toHaveBeenCalledWith({ where: { guildId_moduleId: { guildId: 'g1', moduleId: 'b1:automod' } } });
    const noGuild: any = await cmd!.run(ctx({ guild: null }), undefined);
    expect(noGuild.title).toBe('Serveur uniquement');
    db.moduleSettings.findUnique.mockRejectedValueOnce(new Error('db down token=SECRET_WORDS'));
    const failed: any = await cmd!.run(ctx(), undefined);
    expect(failed.title).toContain('indisponible');
    expect(JSON.stringify(failed)).not.toContain('SECRET_WORDS');
  });

  it('liste les tickets ouverts avec total exact, bornage et erreur explicite', async () => {
    const cmd = findCommand('tickets-ouverts');
    expect(cmd).toBeTruthy();
    const rows = Array.from({ length: 15 }, (_, i) => ({ id: 't' + i, channelId: 'c' + i, userId: 'u' + i, subject: 'sujet ' + i }));
    db.ticket.findMany.mockResolvedValueOnce(rows);
    db.ticket.count.mockResolvedValueOnce(30);
    const out: any = await cmd!.run(ctx(), undefined);
    expect(out.title).toBe('Tickets ouverts');
    expect(out.fields?.[0]).toEqual({ name: 'Total', value: '30', inline: true });
    expect(out.fields).toHaveLength(11);
    for (const field of out.fields ?? []) expect(field.value.length).toBeLessThanOrEqual(900);
    expect(db.ticket.findMany).toHaveBeenCalledWith({ where: { botId: 'b1', guildId: 'g1', status: 'open' }, orderBy: { createdAt: 'desc' }, take: 10 });
    expect(db.ticket.count).toHaveBeenCalledWith({ where: { botId: 'b1', guildId: 'g1', status: 'open' } });
    db.ticket.findMany.mockResolvedValueOnce([]);
    db.ticket.count.mockResolvedValueOnce(0);
    const empty: any = await cmd!.run(ctx(), undefined);
    expect(empty.fields?.[1]).toEqual({ name: 'Ouvrir', value: '!ticket', inline: true });
    const noGuild: any = await cmd!.run(ctx({ guild: null }), undefined);
    expect(noGuild.title).toBe('Serveur uniquement');
    db.ticket.findMany.mockRejectedValueOnce(new Error('db down token=SECRET_TICKETS'));
    const failed: any = await cmd!.run(ctx(), undefined);
    expect(failed.title).toContain('indisponible');
    expect(JSON.stringify(failed)).not.toContain('SECRET_TICKETS');
  });

  it('ferme un ticket cible ou courant avec mise a jour reelle et repli propre', async () => {
    const close = findCommand('close');
    expect(close).toBeTruthy();
    expect(findCommand('ticket-fermer2')).toBe(close);
    expect(close?.alias).toContain('ticket-fermer2');
    expect(close?.permission).toBe(PermissionFlagsBits.ManageChannels);
    db.ticket.findMany.mockResolvedValueOnce([{ id: 'ticket-123456', channelId: 'c9', status: 'open' }]);
    db.ticket.update.mockResolvedValueOnce({ id: 'ticket-123456' });
    const guildOther = { id: 'g1', channels: { cache: new Map([['c9', { id: 'c9' }]]) } };
    const out: any = await close!.run(ctx({ guild: guildOther, args: ['#123456'] }), undefined);
    expect(out.title).toContain('Ticket ferm');
    expect(out.description).toContain('reste conserv');
    expect(out.fields?.[0]).toEqual({ name: 'Ticket', value: '#ticket-123456', inline: true });
    expect(out.fields?.[1]).toEqual({ name: 'Salon', value: '<#c9>', inline: true });
    expect(db.ticket.findMany).toHaveBeenCalledWith({ where: { botId: 'b1', guildId: 'g1', status: 'open' }, orderBy: { createdAt: 'desc' }, take: 200 });
    expect(db.ticket.update).toHaveBeenCalledWith({ where: { id: 'ticket-123456' }, data: { status: 'closed', closedAt: expect.any(Date) } });

    vi.useFakeTimers();
    db.ticket.findFirst.mockResolvedValueOnce({ id: 't1', channelId: 'c1', status: 'open' });
    db.ticket.update.mockResolvedValueOnce({ id: 't1' });
    const del = vi.fn(async () => undefined);
    const guildCurrent = { id: 'g1', channels: { cache: new Map([['c1', { id: 'c1', name: 'ticket-x', delete: del }]]) } };
    const current: any = await close!.run(ctx({ guild: guildCurrent }), undefined);
    expect(current.description).toContain('supprim');
    expect(del).not.toHaveBeenCalled();
    vi.advanceTimersByTime(4000);
    await Promise.resolve();
    await Promise.resolve();
    expect(del).toHaveBeenCalledTimes(1);
    vi.useRealTimers();

    db.ticket.findMany.mockResolvedValueOnce([{ id: 'a-12345', channelId: 'c1' }, { id: 'b-12345', channelId: 'c2' }]);
    const ambiguous: any = await close!.run(ctx({ args: ['12345'] }), undefined);
    expect(ambiguous.title).toBe('Ticket introuvable');
    db.ticket.findMany.mockResolvedValueOnce([{ id: 't11', channelId: 'c1' }]);
    const missing: any = await close!.run(ctx({ args: ['zzz'] }), undefined);
    expect(missing.title).toBe('Ticket introuvable');
    db.ticket.findFirst.mockResolvedValueOnce(null);
    const notTicket: any = await close!.run(ctx(), undefined);
    expect(notTicket.title).toBe('Pas un ticket');
    const noGuild: any = await close!.run(ctx({ guild: null }), undefined);
    expect(noGuild.title).toBe('Serveur uniquement');
    db.ticket.findMany.mockRejectedValueOnce(new Error('db down token=SECRET_CLOSE'));
    const searchFailed: any = await close!.run(ctx({ args: ['123'] }), undefined);
    expect(searchFailed.title).toBe('Fermeture impossible');
    expect(searchFailed.description).toContain('recherche');
    expect(JSON.stringify(searchFailed)).not.toContain('SECRET_CLOSE');
    db.ticket.findFirst.mockRejectedValueOnce(new Error('db down token=SECRET_VERIFY'));
    const verifyFailed: any = await close!.run(ctx(), undefined);
    expect(verifyFailed.title).toBe('Fermeture impossible');
    expect(verifyFailed.description).toContain('reste ouvert');
    expect(JSON.stringify(verifyFailed)).not.toContain('SECRET_VERIFY');
    db.ticket.findFirst.mockResolvedValueOnce({ id: 't1', channelId: 'c1', status: 'open' });
    db.ticket.update.mockRejectedValueOnce(new Error('db down token=SECRET_UPDATE'));
    const updateFailed: any = await close!.run(ctx(), undefined);
    expect(updateFailed.title).toBe('Fermeture impossible');
    expect(updateFailed.description).toContain('statut');
    expect(JSON.stringify(updateFailed)).not.toContain('SECRET_UPDATE');
  });

  it('presente modpanel, trace les actions reelles et evite les faux succes', async () => {
    const modpanel = findCommand('modpanel');
    expect(modpanel).toBeTruthy();
    expect(modpanel?.permission).toBe(PermissionFlagsBits.ModerateMembers);
    const out: any = await modpanel!.run(ctx(), undefined);
    expect(out.title.startsWith('Mod')).toBe(true);
    expect(out.fields).toHaveLength(3);
    expect(String(out.fields?.[0]?.value)).toContain('Bannir');
    expect(String(out.fields?.[1]?.value)).toContain('Mod');
    const payload = buildModPanel();
    const embed = payload.embeds[0]!.toJSON();
    expect(String(embed.title)).toContain('rapide');
    const component = (payload.components[0]!.toJSON() as any).components[0];
    expect(component.custom_id).toBe('mod:target');
    const bots = read('apps/bot/src/bots.ts');
    expect(bots).toContain("failureEmbed('Avertissement impossible'");
    expect(bots).toContain('Sanction appliquee, historique non enregistre');
    expect(bots).toContain("storageFailureEmbed('Fermeture impossible'");
    expect(bots).toContain("boundedNotice('Pas un ticket'");
  });

  it('publie 0.3.20, documente la livraison et garde slash et migrations', () => {
    expect(VERSION).toBe('0.3.20');
    expect(VERSION).toBe(CHANGELOG[0]?.version);
    expect(CHANGELOG.some((entry) => entry.version === '0.3.20')).toBe(true);
    expect(CHANGELOG.some((entry) => entry.version === '0.3.19')).toBe(true);
    for (const name of ['dernieres-sanctions', 'sanctions-recentes', 'modpanel', 'mots-interdits', 'tickets-ouverts', 'close']) {
      expect(findCommand(name), name).toBeTruthy();
    }
    expect(findCommand('dernieres-sanctions')?.name).toBe('sanctions-recentes');
    expect(findCommand('ticket-fermer2')?.name).toBe('close');
    const note = read('docs/v2-84-commandes-lot2.md');
    expect(note).toContain('V2-84');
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
