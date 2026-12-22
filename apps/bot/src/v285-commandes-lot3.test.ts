import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const db = vi.hoisted(() => ({
  sanction: { findMany: vi.fn(), count: vi.fn(), create: vi.fn() },
  moduleSettings: { findUnique: vi.fn(), upsert: vi.fn() },
  ticket: { findMany: vi.fn(), count: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
  guildConfig: { findUnique: vi.fn(), upsert: vi.fn(), update: vi.fn() },
  giveaway: { create: vi.fn() },
}));
vi.mock('@nomite/database', () => ({ prisma: db, sanctionEvents: { on: () => {} } }));

import {
  GIVEAWAY_MAX_MS,
  GIVEAWAY_MIN_MS,
  SHOP_MAX_ITEMS,
  boundEmbedSpec,
  buildConfigNoticeEmbed,
  buildGiveawayEmbed,
  buildLicenceCommandEmbed,
  buildLicenceInfoEmbed,
  buildPartnersUnavailableEmbed,
  buildResponsibleEmbed,
  buildShopAddedEmbed,
  buildWelcomeTestEmbed,
  normalizeGiveawayWinners,
  parseGiveawayDuration,
  parseRoleColor,
  parseShopItemInput,
  renderWelcomeMessage,
} from './command-quality-lot3';
import { REGISTRY, SLASH_JSON, findCommand } from './commands';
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
  const { guild: guildOver, member: memberOver, ...rest } = over;
  const fetchOwner = vi.fn(async () => ({ id: 'owner1', user: { tag: 'Owner#1' } }));
  const guild = guildOver === null ? null : {
    id: 'g1', name: 'Serveur test', ownerId: 'owner1', memberCount: 42,
    members: { fetch: fetchOwner, cache: new Map() },
    channels: { cache: new Map(), fetch: vi.fn() },
    roles: { cache: new Map() },
    ...(guildOver ?? {}),
  };
  const member = memberOver === null ? null : {
    id: 'u1', user: { username: 'Noim' }, permissions: { has: () => true },
    ...(memberOver ?? {}),
  };
  return {
    botId: 'b1', channelId: 'c1', prefix: '!', args: [], licence: 'free', plan: 'free', botName: 'Nomite',
    guildCount: 1, uptimeSec: 60, pingMs: 10, guild, member,
    ...rest,
  } as any;
}

beforeEach(() => {
  vi.clearAllMocks();
  db.moduleSettings.findUnique.mockResolvedValue(null);
  db.moduleSettings.upsert.mockResolvedValue({});
  db.guildConfig.findUnique.mockResolvedValue(null);
  db.guildConfig.upsert.mockResolvedValue({});
  db.guildConfig.update.mockResolvedValue({});
  db.giveaway.create.mockResolvedValue({});
});

afterEach(() => {
  vi.useRealTimers();
});

describe('V2-85 - troisieme lot de commandes historiques', () => {
  it('valide couleur, duree, gagnants, article de boutique et accueil', () => {
    expect(parseRoleColor('#ABC')).toEqual({ ok: true, color: '#aabbcc' });
    expect(parseRoleColor('2F62F0')).toEqual({ ok: true, color: '#2f62f0' });
    expect(parseRoleColor('rouge')).toMatchObject({ ok: false });
    expect(parseRoleColor('#12345')).toMatchObject({ ok: false });
    expect(parseGiveawayDuration('')).toMatchObject({ ok: true, ms: 600000 });
    expect(parseGiveawayDuration('30s')).toMatchObject({ ok: true, ms: GIVEAWAY_MIN_MS });
    expect(parseGiveawayDuration('2h')).toMatchObject({ ok: true, ms: 7200000 });
    expect(parseGiveawayDuration('3j')).toMatchObject({ ok: true, ms: 3 * 86400000 });
    expect(parseGiveawayDuration('29s')).toMatchObject({ ok: false });
    expect(parseGiveawayDuration('31j')).toMatchObject({ ok: false });
    expect(parseGiveawayDuration('vite')).toMatchObject({ ok: false });
    expect(normalizeGiveawayWinners('3.9')).toBe(3);
    expect(normalizeGiveawayWinners('0')).toBe(1);
    expect(normalizeGiveawayWinners('99')).toBe(20);
    expect(normalizeGiveawayWinners('x')).toBe(1);
    const giveaway = buildGiveawayEmbed('x'.repeat(500), new Date('2026-12-25T10:00:00Z'), 3);
    expect(giveaway.title.length).toBeLessThanOrEqual(100);
    expect(String(giveaway.description)).toContain('Fin :');
    expect(String(giveaway.description).length).toBeLessThanOrEqual(900);
    for (const field of giveaway.fields ?? []) expect(field.value.length).toBeLessThanOrEqual(900);

    expect(parseShopItemInput(' Carte cadeau | 500 ')).toEqual({ ok: true, name: 'Carte cadeau', price: 500 });
    expect(parseShopItemInput('Pack, promo | 12,9')).toEqual({ ok: true, name: 'Pack, promo', price: 12 });
    expect(parseShopItemInput('Sans prix')).toMatchObject({ ok: false });
    expect(parseShopItemInput(' | 50')).toMatchObject({ ok: false });
    expect(parseShopItemInput('Article | 0')).toMatchObject({ ok: false });
    expect(parseShopItemInput('Article | abc')).toMatchObject({ ok: false });
    const added = buildShopAddedEmbed('x'.repeat(300), 500, 2);
    expect(added.title.length).toBeLessThanOrEqual(100);
    for (const field of added.fields ?? []) expect(field.value.length).toBeLessThanOrEqual(900);

    expect(renderWelcomeMessage('Salut {membre} sur {serveur} ({membres})', '<@1>', 'Test', 5)).toBe('Salut <@1> sur Test (5)');
    expect(renderWelcomeMessage(null, '<@1>', 'Test', 5)).toContain('Bienvenue <@1> sur Test');
    expect(renderWelcomeMessage('{membre} '.repeat(1000), '<@1>', 'Test', 5).length).toBeLessThanOrEqual(1800);
    const welcome = buildWelcomeTestEmbed('123', 'x'.repeat(2000));
    expect(welcome.title).toBe('Message de test envoye');
    for (const field of welcome.fields ?? []) expect(field.value.length).toBeLessThanOrEqual(900);

    const full = 'NT-AAAA-BBBB-CCCC-DDDD';
    const info = buildLicenceInfoEmbed(full, 'monthly');
    expect(info.title).toBe('Licence du bot');
    expect(info.fields?.[1]).toEqual({ name: 'Plan', value: 'monthly', inline: true });
    expect(JSON.stringify(info)).not.toContain('AAAA');
    expect(JSON.stringify(info)).not.toContain('BBBB');
    const commandLicence = buildLicenceCommandEmbed(full, 'monthly', '?');
    expect(commandLicence.title).toBe('Licence');
    expect(JSON.stringify(commandLicence)).not.toContain('AAAA');
    expect(JSON.stringify(commandLicence)).not.toContain('BBBB');
    expect(JSON.stringify(commandLicence)).toContain('DDDD');
    const responsible = buildResponsibleEmbed({ guildOwnerId: 'owner1', guildOwnerTag: 'Owner#1', botOwnerId: 'owner2', botOwnerTag: 'BotOwner#2', memberId: 'owner1', prefix: '!', botName: 'Nomite' });
    expect(responsible.title).toBe('Responsable de la configuration');
    expect(String(responsible.description)).toContain('<@owner2>');
    expect(responsible.fields?.length).toBe(4);
    expect(buildConfigNoticeEmbed('?').description).toContain('/config ou ?config');
    expect(buildPartnersUnavailableEmbed().title).toBe('Partenariats indisponibles');
    const bounded = boundEmbedSpec({ title: 't'.repeat(300), description: 'd'.repeat(1500), fields: Array.from({ length: 12 }, () => ({ name: 'n'.repeat(300), value: 'v'.repeat(1500) })) });
    expect(bounded.title.length).toBeLessThanOrEqual(100);
    expect(String(bounded.description).length).toBeLessThanOrEqual(900);
    expect(bounded.fields?.length).toBe(8);
    for (const field of bounded.fields ?? []) expect(field.value.length).toBeLessThanOrEqual(900);
    expect(SHOP_MAX_ITEMS).toBe(50);
    expect(GIVEAWAY_MAX_MS).toBe(30 * 86400000);
  });

  it('couleur-role valide, applique et remonte les erreurs reelles', async () => {
    const cmd = findCommand('couleur-role');
    expect(cmd).toBeTruthy();
    const setColor = vi.fn(async () => undefined);
    const guild = { id: 'g1', roles: { cache: new Map([['r1', { id: 'r1', name: 'Citoyens', setColor }]]) } };
    const out: any = await cmd!.run(ctx({ guild, args: ['Citoyens', '#ABC'] }), undefined);
    expect(out.title).toBe('Couleur changee');
    expect(out.fields?.[1]).toEqual({ name: 'Couleur', value: '#aabbcc', inline: true });
    expect(setColor).toHaveBeenCalledWith('#aabbcc', 'Couleur par commande');
    const invalid: any = await cmd!.run(ctx({ guild, args: ['Citoyens', 'rouge'] }), undefined);
    expect(invalid.title).toBe('Couleur invalide');
    const missing: any = await cmd!.run(ctx({ guild, args: ['Absent', '#fff'] }), undefined);
    expect(missing.title).toBe('Role introuvable');
    setColor.mockRejectedValueOnce({ code: 50013 });
    const denied: any = await cmd!.run(ctx({ guild, args: ['Citoyens', '#fff'] }), undefined);
    expect(denied.title).toBe('Couleur impossible');
    expect(String(denied.description)).toContain('Permissions');
    const noGuild: any = await cmd!.run(ctx({ guild: null, args: ['Citoyens', '#fff'] }), undefined);
    expect(noGuild.title).toBe('Serveur uniquement');
  });

  it('bienvenue-test envoie le vrai message configure et signale les erreurs', async () => {
    const cmd = findCommand('bienvenue-test');
    expect(cmd).toBeTruthy();
    const send = vi.fn(async () => ({}));
    const guild = { id: 'g1', name: 'Serveur test', memberCount: 42, channels: { cache: new Map([['c2', { id: 'c2', name: 'accueil', send }]]) } };
    db.guildConfig.findUnique.mockResolvedValueOnce({ welcomeChannelId: 'c2', welcomeText: 'Salut {membre} sur {serveur} ({membres})' });
    const out: any = await cmd!.run(ctx({ guild, member: { id: 'u1', user: { username: 'Noim' } } }), undefined);
    expect(out.title).toBe('Message de test envoye');
    expect(send).toHaveBeenCalledWith({ content: 'Salut <@u1> sur Serveur test (42)' });
    expect(out.fields?.[1]?.value).toContain('Salut <@u1> sur Serveur test (42)');
    db.guildConfig.findUnique.mockResolvedValueOnce(null);
    const none: any = await cmd!.run(ctx({ guild }), undefined);
    expect(none.title).toBe('Salon d accueil non configure');
    send.mockRejectedValueOnce({ code: 10003 });
    db.guildConfig.findUnique.mockResolvedValueOnce({ welcomeChannelId: 'c2', welcomeText: 'Salut {membre}' });
    const failedSend: any = await cmd!.run(ctx({ guild }), undefined);
    expect(failedSend.title).toBe('Message de test impossible');
    expect(String(failedSend.description)).toContain('Salon introuvable');
    db.guildConfig.findUnique.mockRejectedValueOnce(new Error('db down token=SECRET_WELCOME'));
    const failedDb: any = await cmd!.run(ctx({ guild }), undefined);
    expect(failedDb.title).toBe('Accueil indisponible');
    expect(JSON.stringify(failedDb)).not.toContain('SECRET_WELCOME');
    const noGuild: any = await cmd!.run(ctx({ guild: null }), undefined);
    expect(noGuild.title).toBe('Serveur uniquement');
  });

  it('licence, licence-info et setup presentent des donnees bornees et masquees', async () => {
    const licence = findCommand('licence');
    const info = findCommand('licence-info');
    const setup = findCommand('setup');
    expect(licence).toBeTruthy();
    expect(info).toBeTruthy();
    expect(setup).toBeTruthy();
    const full = 'NT-AAAA-BBBB-CCCC-DDDD';
    const licenceOut: any = await licence!.run(ctx({ licence: full, plan: 'monthly', prefix: '?' }), undefined);
    expect(licenceOut.title).toBe('Licence');
    expect(JSON.stringify(licenceOut)).not.toContain('AAAA');
    expect(JSON.stringify(licenceOut)).not.toContain('BBBB');
    expect(JSON.stringify(licenceOut)).toContain('DDDD');
    expect(JSON.stringify(licenceOut)).toContain('?licence prive');
    const infoOut: any = await info!.run(ctx({ licence: full, plan: 'monthly' }), undefined);
    expect(infoOut.title).toBe('Licence du bot');
    expect(JSON.stringify(infoOut)).not.toContain('AAAA');
    expect(infoOut.fields?.[1]).toEqual({ name: 'Plan', value: 'monthly', inline: true });
    const guide: any = await setup!.run(ctx({ guild: { id: 'g1' }, prefix: '?' }), undefined);
    expect(guide.fields?.length).toBeLessThanOrEqual(8);
    expect(String(guide.description).length).toBeLessThanOrEqual(900);
    for (const field of guide.fields ?? []) expect(field.value.length).toBeLessThanOrEqual(900);
    db.guildConfig.findUnique.mockRejectedValueOnce(new Error('db down token=SECRET_SETUP'));
    const failed: any = await setup!.run(ctx(), undefined);
    expect(failed.title).toBe('Configuration indisponible');
    expect(JSON.stringify(failed)).not.toContain('SECRET_SETUP');
    const noGuild: any = await setup!.run(ctx({ guild: null }), undefined);
    expect(noGuild.title).toBe('Serveur uniquement');
  });

  it('boutique-ajouter enregistre vraiment un article et refuse les echecs', async () => {
    const cmd = findCommand('boutique-ajouter');
    expect(cmd).toBeTruthy();
    db.moduleSettings.findUnique.mockResolvedValueOnce({ settings: { items: [{ name: 'Ancien', price: 10 }] } });
    const out: any = await cmd!.run(ctx({ args: ['Carte', 'cadeau', '|', '500'] }), undefined);
    expect(out.title).toBe('Article ajoute');
    expect(out.fields?.[0]).toEqual({ name: 'Nom', value: 'Carte cadeau', inline: true });
    expect(out.fields?.[1]).toEqual({ name: 'Prix', value: '500 pieces', inline: true });
    expect(out.fields?.[2]).toEqual({ name: 'Articles', value: '2', inline: true });
    expect(db.moduleSettings.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { guildId_moduleId: { guildId: 'eco:g1', moduleId: '__shop__' } },
      update: { settings: { items: [{ name: 'Ancien', price: 10 }, { name: 'Carte cadeau', price: 500 }] } },
    }));
    db.moduleSettings.findUnique.mockResolvedValueOnce({ settings: { items: [{ name: 'Carte cadeau', price: 500 }] } });
    const duplicate: any = await cmd!.run(ctx({ args: ['carte cadeau | 500'] }), undefined);
    expect(duplicate.title).toBe('Article deja present');
    const invalidPrice: any = await cmd!.run(ctx({ args: ['Article | 0'] }), undefined);
    expect(invalidPrice.title).toBe('Ajouter un article');
    db.moduleSettings.findUnique.mockRejectedValueOnce(new Error('db down token=SECRET_SHOP_READ'));
    const readFailed: any = await cmd!.run(ctx({ args: ['Article | 50'] }), undefined);
    expect(readFailed.title).toBe('Boutique indisponible');
    expect(JSON.stringify(readFailed)).not.toContain('SECRET_SHOP_READ');
    db.moduleSettings.findUnique.mockResolvedValueOnce(null);
    db.moduleSettings.upsert.mockRejectedValueOnce(new Error('db down token=SECRET_SHOP_WRITE'));
    const writeFailed: any = await cmd!.run(ctx({ args: ['Article | 50'] }), undefined);
    expect(writeFailed.title).toBe('Ajout impossible');
    expect(JSON.stringify(writeFailed)).not.toContain('SECRET_SHOP_WRITE');
    const noGuild: any = await cmd!.run(ctx({ guild: null, args: ['Article | 50'] }), undefined);
    expect(noGuild.title).toBe('Serveur uniquement');
  });

  it('giveaway valide, publie, enregistre et annule proprement en cas d echec', async () => {
    const cmd = findCommand('giveaway');
    expect(cmd).toBeTruthy();
    const react = vi.fn(async () => undefined);
    const del = vi.fn(async () => undefined);
    const send = vi.fn(async () => ({ id: 'm1', react, delete: del }));
    const guild = { id: 'g1', channels: { cache: new Map([['c1', { id: 'c1', send }]]) } };
    const out: any = await cmd!.run(ctx({ guild, args: ['1h', 'Cadeau', '2'] }), undefined);
    expect(out.title).toBe('Tirage lance');
    expect(out.fields?.[0]).toEqual({ name: 'Prix', value: 'Cadeau', inline: true });
    expect(out.fields?.[1]).toEqual({ name: 'Duree', value: '1 heure(s)', inline: true });
    expect(out.fields?.[2]).toEqual({ name: 'Gagnants', value: '2', inline: true });
    expect(react).toHaveBeenCalledTimes(1);
    expect(String((react.mock.calls[0] as any[])[0]).length).toBeGreaterThan(0);
    expect(db.giveaway.create).toHaveBeenCalledWith({ data: expect.objectContaining({ prize: 'Cadeau', winners: 2, messageId: 'm1', channelId: 'c1' }) });
    const badDuration: any = await cmd!.run(ctx({ guild, args: ['vite', 'Cadeau'] }), undefined);
    expect(badDuration.title).toBe('Duree invalide');
    const tooShort: any = await cmd!.run(ctx({ guild, args: ['10s', 'Cadeau'] }), undefined);
    expect(tooShort.title).toBe('Duree invalide');
    send.mockRejectedValueOnce({ code: 50013 });
    const sendFailed: any = await cmd!.run(ctx({ guild, args: ['1h', 'Cadeau'] }), undefined);
    expect(sendFailed.title).toBe('Envoi impossible');
    expect(db.giveaway.create).toHaveBeenCalledTimes(1);
    react.mockRejectedValueOnce({ code: 50035 });
    const reactFailed: any = await cmd!.run(ctx({ guild, args: ['1h', 'Cadeau'] }), undefined);
    expect(reactFailed.title).toBe('Tirage non lance');
    expect(db.giveaway.create).toHaveBeenCalledTimes(1);
    db.giveaway.create.mockRejectedValueOnce(new Error('db down token=SECRET_GIVEAWAY'));
    const dbFailed: any = await cmd!.run(ctx({ guild, args: ['1h', 'Cadeau'] }), undefined);
    expect(dbFailed.title).toBe('Enregistrement du tirage impossible');
    expect(JSON.stringify(dbFailed)).not.toContain('SECRET_GIVEAWAY');
    expect(del).toHaveBeenCalled();
    const noChannel: any = await cmd!.run(ctx({ guild: { id: 'g1', channels: { cache: new Map() } }, args: ['1h', 'Cadeau'] }), undefined);
    expect(noChannel.title).toBe('Salon introuvable');
  });

  it('delchannel programme la suppression et signale un echec reel', async () => {
    const cmd = findCommand('delchannel');
    expect(cmd).toBeTruthy();
    vi.useFakeTimers();
    const del = vi.fn(async () => undefined);
    const send = vi.fn(async () => undefined);
    const guild = { id: 'g1', channels: { cache: new Map([['c1', { id: 'c1', name: 'general', deletable: true, delete: del, send }]]) } };
    const out: any = await cmd!.run(ctx({ guild }), undefined);
    expect(out.title).toBe('Suppression programmee');
    expect(String(out.description)).toContain('3 secondes');
    expect(del).not.toHaveBeenCalled();
    vi.advanceTimersByTime(3000);
    await Promise.resolve();
    await Promise.resolve();
    expect(del).toHaveBeenCalledWith('Suppression par commande');
    expect(send).not.toHaveBeenCalled();
    vi.useRealTimers();

    vi.useFakeTimers();
    const failingDelete = vi.fn(async () => { throw { code: 50013 }; });
    const errorSend = vi.fn(async () => undefined);
    const guildFail = { id: 'g1', channels: { cache: new Map([['c1', { id: 'c1', name: 'general', deletable: true, delete: failingDelete, send: errorSend }]]) } };
    await cmd!.run(ctx({ guild: guildFail }), undefined);
    vi.advanceTimersByTime(3000);
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(errorSend).toHaveBeenCalledTimes(1);
    expect(String((errorSend.mock.calls[0] as any[])[0]?.content)).toContain('Suppression impossible');
    expect(String((errorSend.mock.calls[0] as any[])[0]?.content)).toContain('Permissions');
    vi.useRealTimers();

    const locked: any = await cmd!.run(ctx({ guild: { id: 'g1', channels: { cache: new Map([['c1', { id: 'c1', name: 'general', deletable: false, delete: vi.fn(), send }]]) } } }), undefined);
    expect(locked.title).toBe('Suppression impossible');
    expect(String(locked.description)).toContain('Permissions');
    const missing: any = await cmd!.run(ctx({ guild: { id: 'g1', channels: { cache: new Map() } } }), undefined);
    expect(missing.title).toBe('Suppression impossible');
    expect(String(missing.description)).toContain('Salon introuvable');
    const noGuild: any = await cmd!.run(ctx({ guild: null }), undefined);
    expect(noGuild.title).toBe('Serveur seulement');
  });

  it('config, responsable et partenariat ont des replis explicites et bornes', async () => {
    const config = findCommand('config');
    const responsable = findCommand('responsable');
    const partenariat = findCommand('partenariat');
    expect(config).toBeTruthy();
    expect(responsable).toBeTruthy();
    expect(partenariat).toBeTruthy();
    const configOut: any = await config!.run(ctx({ prefix: '?', guild: null }), undefined);
    expect(configOut.title).toBe('Configuration');
    expect(String(configOut.description)).toContain('/config ou ?config');
    expect(configOut.fields?.length).toBe(3);

    db.moduleSettings.findUnique.mockResolvedValueOnce({ settings: { discordId: 'owner2', tag: 'BotOwner#2' } });
    const guild = { id: 'g1', ownerId: 'owner1', members: { fetch: vi.fn(async () => ({ id: 'owner1', user: { tag: 'Owner#1' } })) } };
    const resp: any = await responsable!.run(ctx({ guild, member: { id: 'u1' } }), undefined);
    expect(resp.title).toBe('Responsable de la configuration');
    expect(String(resp.description)).toContain('<@owner2>');
    expect(resp.fields?.length).toBe(4);
    expect(db.moduleSettings.findUnique).toHaveBeenCalledWith({ where: { guildId_moduleId: { guildId: '__owner__', moduleId: 'b1' } } });
    const guildFetchFail = { id: 'g1', ownerId: 'owner1', members: { fetch: vi.fn(async () => { throw new Error('fetch down'); }) } };
    db.moduleSettings.findUnique.mockResolvedValueOnce(null);
    const partial: any = await responsable!.run(ctx({ guild: guildFetchFail }), undefined);
    expect(partial.title).toBe('Responsable de la configuration');
    expect(String(partial.fields?.[1]?.value)).toContain('nom non recupere');
    db.moduleSettings.findUnique.mockRejectedValueOnce(new Error('db down token=SECRET_RESP'));
    const respFail: any = await responsable!.run(ctx({ guild }), undefined);
    expect(respFail.title).toBe('Responsable indisponible');
    expect(JSON.stringify(respFail)).not.toContain('SECRET_RESP');
    const respNoGuild: any = await responsable!.run(ctx({ guild: null }), undefined);
    expect(respNoGuild.title).toBe('Serveur uniquement');

    const partner: any = await partenariat!.run(ctx(), undefined);
    expect(partner.title).toBe('Partenariat');
    expect(String(partner.description)).toContain('partenariat');
    expect(String(partner.description).length).toBeLessThanOrEqual(900);
    expect(buildPartnersUnavailableEmbed().description).toContain('n a pas pu etre ouvert');
    const bots = read('apps/bot/src/bots.ts');
    expect(bots.split('buildPartnersUnavailableEmbed()').length - 1).toBe(2);
    expect(bots.split("storageFailureEmbed('Configuration indisponible'").length - 1).toBe(3);
  });

  it('publie 0.3.21, documente la livraison et garde slash et migrations', () => {
    expect(VERSION).toBe('0.3.21');
    expect(VERSION).toBe(CHANGELOG[0]?.version);
    expect(CHANGELOG.some((entry) => entry.version === '0.3.21')).toBe(true);
    expect(CHANGELOG.some((entry) => entry.version === '0.3.20')).toBe(true);
    for (const name of ['boutique-ajouter', 'config', 'couleur-role', 'delchannel', 'partenariat', 'responsable', 'licence', 'licence-info', 'setup', 'bienvenue-test', 'giveaway']) {
      expect(findCommand(name), name).toBeTruthy();
    }
    expect(findCommand('couleur-role')?.name).toBe('rolecolor');
    expect(findCommand('ticket-fermer2')?.name).toBe('close');
    const note = read('docs/v2-85-commandes-lot3.md');
    expect(note).toContain('V2-85');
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
