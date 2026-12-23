import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@nomite/database', () => ({
  prisma: new Proxy({}, { get: () => ({ findMany: vi.fn(async () => []), findUnique: vi.fn(async () => null), findFirst: vi.fn(async () => null), create: vi.fn(async () => ({})), upsert: vi.fn(async () => ({})), update: vi.fn(async () => ({})), delete: vi.fn(async () => true), deleteMany: vi.fn(async () => ({ count: 0 })), count: vi.fn(async () => 0) }) }),
  sanctionEvents: { on: () => {} },
}));

import { ContainerBuilder, MessageFlags, type MessageCreateOptions } from 'discord.js';
import { VERSION } from './changelog';
import { loadAppEmojiManifest } from './app-emojis';
import { publishAppEmojiEntries, resetActiveAppEmojis } from './app-emoji-registry';
import {
  JOURNAL_V2_DOMAIN,
  STRUCTURE_V2_CHARTER_ICONS,
  STRUCTURE_V2_DOMAIN,
  WELCOME_V2_DOMAIN,
  buildChannelListV2Text,
  buildJournalTestV2Text,
  buildLogGuideV2Text,
  buildRoleListV2Text,
  buildWelcomeTestV2Text,
  buildWelcomeV2Text,
  maskStructureId,
  maskStructureText,
} from './structure-v2';
import { buildSpecV2Payload, sendSpecWithV2Fallback } from './components-v2-response';
import { REGISTRY, SLASH_JSON } from './commands';
import { planSlashSync } from './slash-sync';

const ROOT = process.cwd();
const manifestPath = join(ROOT, 'apps/bot/assets/app-emojis/manifest.json');

function publishTwelveCustomEmojis() {
  const manifest = loadAppEmojiManifest(manifestPath);
  publishAppEmojiEntries(
    manifest.icons.map((icon, index) => ({
      key: icon.key,
      domain: icon.domain,
      name: icon.name,
      emoji: '<:' + icon.name + ':' + String(950000000000000000n + BigInt(index)) + '>',
      unicode: icon.fallback,
      source: 'custom' as const,
    })),
  );
  return manifest;
}

function containerOf(payload: MessageCreateOptions) {
  return (payload.components![0] as unknown as ContainerBuilder).toJSON() as unknown as {
    type: number;
    components: Array<{ type: number; content?: string }>;
  };
}

afterEach(() => {
  resetActiveAppEmojis();
});

describe('V2-113 accueil, roles/salons et journal en Components V2 avec repli embed', () => {
  it('construit un Container 17 + TextDisplay 10 avec les 12 emojis', () => {
    const manifest = publishTwelveCustomEmojis();
    expect(manifest.icons).toHaveLength(12);
    expect(STRUCTURE_V2_CHARTER_ICONS).toBe(12);

    const text = buildWelcomeV2Text({ channelId: '123456789012345678', message: 'Bienvenue {membre} sur {serveur}', prefix: '!' });
    for (const icon of manifest.icons) expect(text, icon.key).toContain('<:' + icon.name + ':');
    expect(text).toContain('Accueil');
    expect(text).toContain('<#123456789012345678>');
    expect(text).toContain('Bienvenue {membre} sur {serveur}');
    expect(text).toContain('Domaines de la charte');

    const payload = buildSpecV2Payload({ title: 'Accueil', domain: WELCOME_V2_DOMAIN, v2Text: text }, WELCOME_V2_DOMAIN);
    expect(payload).not.toBeNull();
    expect(Object.keys(payload!).sort()).toEqual(['components', 'flags']);
    expect(payload!.flags).toBe(MessageFlags.IsComponentsV2);
    expect('content' in payload!).toBe(false);
    expect('embeds' in payload!).toBe(false);

    const json = containerOf(payload!);
    expect(json.type).toBe(17);
    expect(json.components[0]?.type).toBe(10);
    expect(json.components[0]?.content).toBe(text);
  });

  it('rend les salons, les roles et le guide journal sans valeur inventee', () => {
    const salons = buildChannelListV2Text({ kind: 'textuels', entries: ['<#123456789012345678>', '<#223456789012345678>'], total: 2 });
    expect(salons).toContain('Salons textuels');
    expect(salons).toContain('Total : **2**');
    expect(salons).toContain('<#123456789012345678>');

    const vocaux = buildChannelListV2Text({ kind: 'vocaux', entries: [], total: 0 });
    expect(vocaux).toContain('Salons vocaux');
    expect(vocaux).toContain('⚪ Aucun salon à afficher.');

    const roles = buildRoleListV2Text([{ name: 'Staff', members: 4 }, { name: 'Membre', members: 120 }], 2);
    expect(roles).toContain('2 rôles');
    expect(roles).toContain('**Staff** · 4 membre(s)');
    expect(roles).toContain('role-temporaire');

    const guide = buildLogGuideV2Text({ logChannelId: '123456789012345678', flags: { messages: true, members: false, salons: true } });
    expect(guide).toContain('Journalisation');
    expect(guide).toContain('<#123456789012345678>');
    expect(guide).toContain('messages, salons');
    expect(guide).not.toContain('membres,');

    const missing = buildLogGuideV2Text({ logChannelId: null, flags: null });
    expect(missing).toContain('**non configuré**');
    expect(missing).toContain('valeurs par défaut');
  });

  it('rend les confirmations accueil et journal', () => {
    const welcomeTest = buildWelcomeTestV2Text('123456789012345678', 'Bienvenue Alice sur le serveur');
    expect(welcomeTest).toContain('Message de test envoyé');
    expect(welcomeTest).toContain('<#123456789012345678>');
    expect(welcomeTest).toContain('Bienvenue Alice');

    const journalTest = buildJournalTestV2Text('223456789012345678', 'alice#0001');
    expect(journalTest).toContain('Test du journal');
    expect(journalTest).toContain('<#223456789012345678>');
    expect(journalTest).toContain('alice#0001');
    expect(JOURNAL_V2_DOMAIN).toBe('administration');
    expect(STRUCTURE_V2_DOMAIN).toBe('serveur');
  });

  it('masque jetons, licences et identifiants tout en gardant les mentions', () => {
    const dirty = buildWelcomeV2Text({
      channelId: '123456789012345678',
      message: 'token=abc123 licence NT-1111-2222-3333-4444 auteur 987654321098765432 clé sk-live-secret',
    });
    expect(dirty).not.toContain('abc123');
    expect(dirty).not.toContain('NT-1111-2222-3333-4444');
    expect(dirty).not.toContain('sk-live-secret');
    expect(dirty).not.toContain('987654321098765432');
    expect(dirty).toContain('[licence masquee]');
    expect(dirty).toContain('…5432');
    expect(dirty).toContain('<#123456789012345678>');

    expect(maskStructureId('id 987654321098765432')).toBe('id …5432');
    expect(maskStructureId('mention <@123456789012345678>')).toBe('mention <@123456789012345678>');
    expect(maskStructureText('authorization: Bearer abc.def.ghi')).not.toContain('abc.def.ghi');
  });

  it('borne le rendu a 4000 caracteres et tronque proprement', () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ name: 'role-' + i + '-' + 'nom '.repeat(40), members: i }));
    const long = buildRoleListV2Text(many, 5000);
    expect(long.length).toBeLessThanOrEqual(4000);

    const short = buildWelcomeV2Text({ channelId: '123456789012345678', message: 'message '.repeat(120) }, 200);
    expect(short.length).toBeLessThanOrEqual(200);
    expect(short.endsWith('…')).toBe(true);
  });

  it('envoie en V2 puis replie sur l embed si Discord refuse le payload', async () => {
    const v2Text = buildLogGuideV2Text({ logChannelId: '123456789012345678', flags: { messages: true } });
    const spec = { title: 'Journalisation', domain: JOURNAL_V2_DOMAIN, v2Text };
    const legacy = { embeds: [{ toJSON: () => ({ title: 'Journalisation', description: 'Salon de journal actif.' }) }] } as unknown as MessageCreateOptions;

    const okSender = vi.fn(async (_payload: MessageCreateOptions) => true);
    expect(await sendSpecWithV2Fallback(okSender, spec, legacy, { category: JOURNAL_V2_DOMAIN })).toEqual({ mode: 'v2' });
    expect(okSender.mock.calls[0]![0].flags).toBe(MessageFlags.IsComponentsV2);

    const sent: MessageCreateOptions[] = [];
    const refused = vi.fn(async (payload: MessageCreateOptions) => {
      sent.push(payload);
      if (payload.flags === MessageFlags.IsComponentsV2) throw Object.assign(new Error('Invalid Form Body'), { code: 50035 });
      return true;
    });
    const onFallback = vi.fn();
    const result = await sendSpecWithV2Fallback(refused, spec, legacy, { category: JOURNAL_V2_DOMAIN, onFallback });
    expect(result.mode).toBe('legacy');
    expect(result.reason).toBe('refuse');
    expect(onFallback).toHaveBeenCalledWith(expect.objectContaining({ reason: 'refuse' }));
    expect(sent).toHaveLength(2);
    expect(sent[1]!.flags).toBeUndefined();
  });

  it('branche accueil, roles/salons et journal sur le rendu V2', () => {
    const module = readFileSync(join(ROOT, 'apps/bot/src/structure-v2.ts'), 'utf8');
    expect(module).not.toContain('IsComponentsV2');
    expect(module).not.toContain('ContainerBuilder');

    const packs = readFileSync(join(ROOT, 'apps/bot/src/packs3.ts'), 'utf8');
    expect(packs).toContain('buildWelcomeV2Text(');
    expect(packs).toContain('buildWelcomeTestV2Text(');
    expect(packs).toContain('buildChannelListV2Text(');
    expect(packs).toContain('buildRoleListV2Text(');
    expect(packs).toContain('buildJournalTestV2Text(');

    const commands = readFileSync(join(ROOT, 'apps/bot/src/commands.ts'), 'utf8');
    expect(commands).toContain('buildLogGuideV2Text(');
    expect(commands).toContain('buildRoleListV2Text(');

    const bots = readFileSync(join(ROOT, 'apps/bot/src/bots.ts'), 'utf8');
    expect(bots).toContain('v2Rows: panel.components');
  });

  it('garde les invariants : version 0.4.0, slash 435 / 223 / 23, 25 migrations et 12 emojis', () => {
    expect(VERSION).toBe('0.4.0');
    const rappelPayload = { name: 'rappel', description: 'Creer, lister ou annuler un rappel personnel borne.', options: [{ type: 3, name: 'action', description: 'Action', required: true, choices: [{ name: 'Creer', value: 'creer' }] }] };
    const autresModules = Array.from({ length: 19 }, (_, i) => ({ name: 'module-neutre-' + String(i + 1).padStart(2, '0'), description: 'Commande de module existante' }));
    const plan = planSlashSync({ moduleCommands: [rappelPayload, ...autresModules], botCommands: SLASH_JSON });
    expect(REGISTRY.all()).toHaveLength(415);
    expect(plan.counts.available).toBe(435);
    expect(plan.counts.unique).toBe(223);
    expect(plan.counts.skipped).toBe(23);

    const migrations = readdirSync(join(ROOT, 'packages/database/prisma/migrations'), { withFileTypes: true })
      .filter((directory) => directory.isDirectory() && readFileSync(join(ROOT, 'packages/database/prisma/migrations', directory.name, 'migration.sql'), 'utf8').length > 0).length;
    expect(migrations).toBe(25);

    expect(loadAppEmojiManifest(manifestPath).icons).toHaveLength(12);
  });
});
