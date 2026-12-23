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
  MODERATION_V2_CHARTER_ICONS,
  MODERATION_V2_DOMAIN,
  buildAntiraidStateV2Text,
  buildAutomodStateV2Text,
  buildSanctionHistoryV2Text,
  maskDiscordId,
  maskModerationLine,
} from './moderation-v2';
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
      emoji: '<:' + icon.name + ':' + String(930000000000000000n + BigInt(index)) + '>',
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

const rows = [
  { type: 'warn', reason: 'Comportement irrespectueux répété', createdAt: new Date('2026-12-01T10:00:00Z'), caseNumber: 12 },
  { type: 'mute', reason: 'Spam dans le salon général', createdAt: new Date('2026-12-05T18:30:00Z'), caseNumber: 13 },
];

afterEach(() => {
  resetActiveAppEmojis();
});

describe('V2-111 modération en Components V2 avec repli embed', () => {
  it('construit un Container 17 + TextDisplay 10 avec les 12 emojis', () => {
    const manifest = publishTwelveCustomEmojis();
    expect(manifest.icons).toHaveLength(12);
    expect(MODERATION_V2_CHARTER_ICONS).toBe(12);

    const text = buildSanctionHistoryV2Text({ target: 'Alice#0001', rows, total: 2 });
    for (const icon of manifest.icons) expect(text, icon.key).toContain('<:' + icon.name + ':');
    expect(text).toContain('Historique de Alice#0001');
    expect(text).toContain('Total : **2**');
    expect(text).toContain('Cas #12');
    expect(text).toContain('Domaines de la charte');

    const payload = buildSpecV2Payload({ title: 'Historique de Alice#0001', domain: MODERATION_V2_DOMAIN, v2Text: text }, MODERATION_V2_DOMAIN);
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

  it('rend les etats automod et antiraid sans valeur trompeuse', () => {
    const automod = buildAutomodStateV2Text({ active: true, invitesAllowed: false, linksBlocked: true, mentions: 99, words: 4, exemptRoles: 2 });
    expect(automod).toContain('État de l’automod');
    expect(automod).toContain('🟢 Automod : Activé');
    expect(automod).toContain('🔴 Bloquées');
    expect(automod).toContain('🔴 Bloqués');
    expect(automod).toContain('Seuil de mentions : 50');
    expect(automod).toContain('Mots bloqués : 4');

    const anti = buildAntiraidStateV2Text({ active: false, joinsPerMinute: 1 });
    expect(anti).toContain('Antiraid');
    expect(anti).toContain('🔴 Protection : Inactive');
    expect(anti).toContain('Seuil : 3 arrivées/min');
    expect(anti).toContain('🔴 Protection : Inactive');
  });

  it('masque jetons, licences et identifiants dans le rendu', () => {
    const dirty = buildSanctionHistoryV2Text({
      target: 'Bob token=abc123',
      rows: [
        { type: 'ban', reason: 'compte 123456789012345678 - licence NT-1111-2222-3333-4444', createdAt: new Date('2026-12-02T00:00:00Z'), caseNumber: 7 },
        { type: 'warn', reason: 'clé sk-live-secret utilisée', createdAt: 'date-invalide', caseNumber: 8 },
      ],
      total: 2,
    });
    expect(dirty).not.toContain('abc123');
    expect(dirty).not.toContain('NT-1111-2222-3333-4444');
    expect(dirty).not.toContain('sk-live-secret');
    expect(dirty).not.toContain('123456789012345678');
    expect(dirty).toContain('…5678');
    expect(dirty).toContain('[licence masquee]');
    expect(maskDiscordId('id 987654321098765432')).toBe('id …5432');
    expect(maskModerationLine('authorization: Bearer abc.def.ghi')).not.toContain('abc.def.ghi');
  });

  it('borne le rendu a 4000 caracteres et tronque proprement', () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ type: 'warn', reason: 'motif '.repeat(60) + i, createdAt: new Date('2026-12-01T00:00:00Z'), caseNumber: i + 1 }));
    const long = buildSanctionHistoryV2Text({ target: 'Alice', rows: many, total: 500 });
    expect(long.length).toBeLessThanOrEqual(4000);

    const short = buildSanctionHistoryV2Text({ target: 'Alice', rows, total: 2 }, 200);
    expect(short.length).toBeLessThanOrEqual(200);
    expect(short.endsWith('…')).toBe(true);
  });

  it('envoie en V2 puis replie sur l embed si Discord refuse le payload', async () => {
    const v2Text = buildSanctionHistoryV2Text({ target: 'Alice#0001', rows, total: 2 });
    const spec = { title: 'Historique de Alice#0001', domain: MODERATION_V2_DOMAIN, v2Text };
    const legacy = { embeds: [{ toJSON: () => ({ title: 'Historique de Alice#0001', description: 'Sanctions enregistrees pour ce membre.' }) }] } as unknown as MessageCreateOptions;

    const okSender = vi.fn(async (_payload: MessageCreateOptions) => true);
    expect(await sendSpecWithV2Fallback(okSender, spec, legacy, { category: MODERATION_V2_DOMAIN })).toEqual({ mode: 'v2' });
    expect(okSender.mock.calls[0]![0].flags).toBe(MessageFlags.IsComponentsV2);

    const sent: MessageCreateOptions[] = [];
    const refused = vi.fn(async (payload: MessageCreateOptions) => {
      sent.push(payload);
      if (payload.flags === MessageFlags.IsComponentsV2) throw Object.assign(new Error('Invalid Form Body'), { code: 50035 });
      return true;
    });
    const onFallback = vi.fn();
    const result = await sendSpecWithV2Fallback(refused, spec, legacy, { category: MODERATION_V2_DOMAIN, onFallback });
    expect(result.mode).toBe('legacy');
    expect(result.reason).toBe('refuse');
    expect(onFallback).toHaveBeenCalledWith(expect.objectContaining({ reason: 'refuse' }));
    expect(sent).toHaveLength(2);
    expect(sent[1]!.flags).toBeUndefined();
  });

  it('branche les trois vues de moderation sur le rendu V2', () => {
    const module = readFileSync(join(ROOT, 'apps/bot/src/moderation-v2.ts'), 'utf8');
    expect(module).not.toContain('IsComponentsV2');
    expect(module).not.toContain('ContainerBuilder');

    const commands = readFileSync(join(ROOT, 'apps/bot/src/commands.ts'), 'utf8');
    expect(commands).toContain('buildSanctionHistoryV2Text(');

    const packs = readFileSync(join(ROOT, 'apps/bot/src/packs3.ts'), 'utf8');
    expect(packs).toContain('buildAutomodStateV2Text(');
    expect(packs).toContain('buildAntiraidStateV2Text(');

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
