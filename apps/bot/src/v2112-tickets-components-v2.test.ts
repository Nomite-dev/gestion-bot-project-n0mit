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
  TICKETS_V2_CHARTER_ICONS,
  TICKETS_V2_DOMAIN,
  TICKETS_V2_MAX_ROWS,
  buildExtensionReplyV2Text,
  buildModmailV2Text,
  buildOpenTicketsV2Text,
  buildTicketOpenedV2Text,
  buildTicketsPanelV2Text,
  maskTicketId,
  maskTicketText,
} from './tickets-v2';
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
      emoji: '<:' + icon.name + ':' + String(940000000000000000n + BigInt(index)) + '>',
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

const ticketRows = [
  { channelId: '123456789012345678', userId: '987654321098765432', subject: 'Problème de rôle' },
  { channelId: '223456789012345678', userId: '887654321098765432', subject: 'Commande cassée' },
];

afterEach(() => {
  resetActiveAppEmojis();
});

describe('V2-112 tickets et extensions en Components V2 avec repli embed', () => {
  it('construit un Container 17 + TextDisplay 10 avec les 12 emojis', () => {
    const manifest = publishTwelveCustomEmojis();
    expect(manifest.icons).toHaveLength(12);
    expect(TICKETS_V2_CHARTER_ICONS).toBe(12);

    const text = buildTicketsPanelV2Text('aide-tickets', {
      title: 'Aide aux tickets',
      description: 'Ouvre, suis et ferme les demandes d’assistance du serveur.',
      fields: [
        { name: 'Ouvrir', value: '!ticket [sujet]', inline: true },
        { name: 'Lister', value: '!tickets-ouverts', inline: true },
        { name: 'Réglages', value: 'Aucun réglage spécifique.', inline: false },
      ],
      footer: 'Panneau de tickets : bouton d’ouverture, catégorie staff, archive.',
    });
    for (const icon of manifest.icons) expect(text, icon.key).toContain('<:' + icon.name + ':');
    expect(text).toContain('Aide aux tickets');
    expect(text).toContain('Ouvrir');
    expect(text).toContain('Domaines de la charte');

    const payload = buildSpecV2Payload({ title: 'Aide aux tickets', domain: TICKETS_V2_DOMAIN, v2Text: text }, TICKETS_V2_DOMAIN);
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

  it('rend la liste des tickets ouverts sans identifiant complet', () => {
    const list = buildOpenTicketsV2Text(ticketRows, 7, '!');
    expect(list).toContain('Tickets ouverts');
    expect(list).toContain('Total : **7**');
    expect(list).toContain('7 ticket(s) ouvert(s) ; 2 affiché(s).');
    expect(list).toContain('<#123456789012345678>');
    expect(list).not.toContain('987654321098765432');
    expect(list).toContain('membre …5432');
    expect(list).toContain('Problème de rôle');

    const empty = buildOpenTicketsV2Text([], 0, '!');
    expect(empty).toContain('Aucun ticket ouvert.');
    expect(empty).toContain('⚪ Aucun ticket à afficher.');
    expect(TICKETS_V2_MAX_ROWS).toBe(15);
    const many = buildOpenTicketsV2Text(Array.from({ length: 40 }, (_, i) => ({ channelId: '12345678901234567' + (i % 10), userId: '987654321098765432', subject: 'sujet ' + i })), 40, '!');
    expect(many).toContain('15 affiché(s)');
  });

  it('rend les vues ticket ouvert, modmail et reponse d extension', () => {
    const opened = buildTicketOpenedV2Text({ subject: 'Lycée Victor Hugo', memberTag: 'alice#0001' });
    expect(opened).toContain('Ticket ouvert');
    expect(opened).toContain('**Sujet** : Lycée Victor Hugo');
    expect(opened).toContain('**Demandeur** : alice#0001');
    expect(opened).toContain('bouton Fermer');

    const modmail = buildModmailV2Text('Aucun module modmail actif sur ce bot.');
    expect(modmail).toContain('Modmail');
    expect(modmail).toContain('Aucun module modmail actif sur ce bot.');

    const extension = buildExtensionReplyV2Text('Reglement v1', 'Le reglement est disponible dans le salon dedie.');
    expect(extension).toContain('Reglement v1');
    expect(extension).toContain('manifeste du bot');
  });

  it('masque jetons, licences et identifiants dans le rendu', () => {
    const dirty = buildTicketsPanelV2Text('ticket', {
      title: 'Ticket token=abc123',
      description: 'compte 123456789012345678 licence NT-1111-2222-3333-4444',
      fields: [{ name: 'Clé', value: 'sk-live-secret', inline: false }],
    });
    expect(dirty).not.toContain('abc123');
    expect(dirty).not.toContain('NT-1111-2222-3333-4444');
    expect(dirty).not.toContain('sk-live-secret');
    expect(dirty).not.toContain('123456789012345678');
    expect(dirty).toContain('[licence masquee]');
    expect(dirty).toContain('…5678');
    expect(maskTicketId('id 987654321098765432')).toBe('id …5432');
    expect(maskTicketText('authorization: Bearer abc.def.ghi')).not.toContain('abc.def.ghi');
  });

  it('borne le rendu a 4000 caracteres et tronque proprement', () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ channelId: '123456789012345678', userId: '987654321098765432', subject: 'motif '.repeat(60) + i }));
    const long = buildOpenTicketsV2Text(many, 500, '!');
    expect(long.length).toBeLessThanOrEqual(4000);

    const short = buildTicketsPanelV2Text('ticket', { title: 'Ticket', description: 'Sujet '.repeat(80) }, 200);
    expect(short.length).toBeLessThanOrEqual(200);
    expect(short.endsWith('…')).toBe(true);
  });

  it('envoie en V2 puis replie sur l embed si Discord refuse le payload', async () => {
    const v2Text = buildTicketsPanelV2Text('ticket', { title: 'Ticket', description: 'Demande d’assistance du serveur.' });
    const spec = { title: 'Ticket', domain: TICKETS_V2_DOMAIN, v2Text };
    const legacy = { embeds: [{ toJSON: () => ({ title: 'Ticket', description: 'Demande d’assistance du serveur.' }) }] } as unknown as MessageCreateOptions;

    const okSender = vi.fn(async (_payload: MessageCreateOptions) => true);
    expect(await sendSpecWithV2Fallback(okSender, spec, legacy, { category: TICKETS_V2_DOMAIN })).toEqual({ mode: 'v2' });
    expect(okSender.mock.calls[0]![0].flags).toBe(MessageFlags.IsComponentsV2);

    const sent: MessageCreateOptions[] = [];
    const refused = vi.fn(async (payload: MessageCreateOptions) => {
      sent.push(payload);
      if (payload.flags === MessageFlags.IsComponentsV2) throw Object.assign(new Error('Invalid Form Body'), { code: 50035 });
      return true;
    });
    const onFallback = vi.fn();
    const result = await sendSpecWithV2Fallback(refused, spec, legacy, { category: TICKETS_V2_DOMAIN, onFallback });
    expect(result.mode).toBe('legacy');
    expect(result.reason).toBe('refuse');
    expect(onFallback).toHaveBeenCalledWith(expect.objectContaining({ reason: 'refuse' }));
    expect(sent).toHaveLength(2);
    expect(sent[1]!.flags).toBeUndefined();
  });

  it('branche les vues tickets et extensions sur le rendu V2', () => {
    const module = readFileSync(join(ROOT, 'apps/bot/src/tickets-v2.ts'), 'utf8');
    expect(module).not.toContain('IsComponentsV2');
    expect(module).not.toContain('ContainerBuilder');

    const commands = readFileSync(join(ROOT, 'apps/bot/src/commands.ts'), 'utf8');
    expect(commands).toContain('buildTicketsPanelV2Text(');
    expect(commands).toContain('sendTicketOpenedPanelWithV2Fallback(');

    const packs = readFileSync(join(ROOT, 'apps/bot/src/packs3.ts'), 'utf8');
    expect(packs).toContain('buildOpenTicketsV2Text(');
    expect(packs).toContain('buildTicketsPanelV2Text(');
    expect(packs).toContain('buildModmailV2Text(');

    const extensions = readFileSync(join(ROOT, 'apps/bot/src/extensions.ts'), 'utf8');
    expect(extensions).toContain('buildExtensionReplyV2Text(');

    const bots = readFileSync(join(ROOT, 'apps/bot/src/bots.ts'), 'utf8');
    expect(bots).toContain('v2Rows: panel.components');
  });

  it('garde les invariants : version 0.4.0, slash 435 / 223 / 23, 25 migrations et 12 emojis', () => {
    expect(VERSION).toBe('0.7.0');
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
