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
import { buildSpecV2Payload, sendSpecWithV2Fallback } from './components-v2-response';
import { botApiStatusText, buildBotApiStatusEmbed, buildBotApiStatusV2Text, type BotApiStatus } from './bot-api-status';
import { REGISTRY, SLASH_JSON } from './commands';
import { planSlashSync } from './slash-sync';

const ROOT = process.cwd();
const manifestPath = join(ROOT, 'apps/bot/assets/app-emojis/manifest.json');

function status(overrides: Partial<BotApiStatus> = {}): BotApiStatus {
  return {
    ai: { enabled: true, configured: true, provider: 'openai', model: 'gpt-4o-mini', keyMasked: '••••1234' },
    blacklist: { enabled: true, entries: 12, apiConfigured: true, keyMasked: '••••5678', hmacConfigured: false },
    extensions: { installed: 12, active: 8, unavailable: 1 },
    ...overrides,
  };
}

function publishTwelveCustomEmojis() {
  const manifest = loadAppEmojiManifest(manifestPath);
  publishAppEmojiEntries(
    manifest.icons.map((icon, index) => ({
      key: icon.key,
      domain: icon.domain,
      name: icon.name,
      emoji: '<:' + icon.name + ':' + String(920000000000000000n + BigInt(index)) + '>',
      unicode: icon.fallback,
      source: 'custom' as const,
    })),
  );
  return manifest;
}

afterEach(() => {
  resetActiveAppEmojis();
});

describe('V2-107 statut API / extensions en Components V2 avec repli embed', () => {
  it('construit un Container type 17 + TextDisplay type 10 avec les 12 emojis Lucide via appEmoji', () => {
    const manifest = publishTwelveCustomEmojis();
    expect(manifest.icons).toHaveLength(12);
    const text = buildBotApiStatusV2Text(status());
    for (const icon of manifest.icons) {
      expect(text, icon.key).toContain('<:' + icon.name + ':');
    }
    expect(text).toContain('État des API');
    expect(text).toContain('8 active(s) / 12 installée(s)');
    expect(text).toContain('12 entrée(s)');
    expect(text).toContain('openai');

    const spec = buildBotApiStatusEmbed(status());
    expect(spec.v2Text).toBe(text);
    expect(spec.title).toBe('Etat des API');
    expect(spec.description).toBe(botApiStatusText(status()));

    const payload = buildSpecV2Payload(spec, 'outils');
    expect(payload).not.toBeNull();
    expect(Object.keys(payload!).sort()).toEqual(['components', 'flags']);
    expect(payload!.flags).toBe(MessageFlags.IsComponentsV2);
    expect(payload!.components).toHaveLength(1);
    expect('content' in payload!).toBe(false);
    expect('embeds' in payload!).toBe(false);

    const container = payload!.components![0] as unknown as ContainerBuilder;
    const json = container.toJSON() as unknown as { type: number; components: Array<{ type: number; content?: string }> };
    expect(json.type).toBe(17);
    expect(json.components).toHaveLength(1);
    expect(json.components[0]?.type).toBe(10);
    expect(json.components[0]?.content).toBe(text);
  });

  it('masque strictement cles et secrets dans le rendu V2', () => {
    const secret = 'sk-live-A1b2C3d4E5f6G7h8I9j0K1l2';
    const bearer = 'abcdef0123456789abcdef';
    const text = buildBotApiStatusV2Text(status({
      ai: { enabled: true, configured: true, provider: secret, model: 'gpt-4o-mini', keyMasked: 'Bearer ' + bearer },
      blacklist: { enabled: true, entries: 3, apiConfigured: true, keyMasked: secret, hmacConfigured: false },
    }));
    expect(text).not.toContain(secret);
    expect(text).not.toContain('A1b2C3d4E5f6G7h8I9j0K1l2');
    expect(text).not.toContain(bearer);
    expect(text).toContain('••••');
    expect(text).toContain('gpt-4o-mini');
  });

  it('tronque proprement le rendu V2 avant construction du Container', () => {
    const text = buildBotApiStatusV2Text(status(), 240);
    expect(text.length).toBeLessThanOrEqual(240);
    expect(text.endsWith('…')).toBe(true);
    const payload = buildSpecV2Payload(buildBotApiStatusEmbed(status()), 'outils');
    expect(payload).not.toBeNull();
    const json = (payload!.components![0] as unknown as ContainerBuilder).toJSON() as unknown as { components: Array<{ content?: string }> };
    const content = json.components[0]?.content ?? '';
    expect(content.length).toBeGreaterThan(0);
    expect(content.length).toBeLessThanOrEqual(4000);
  });

  it('envoie en V2, replie sur l embed si le payload est refuse et conserve l ephemeral sur le chemin interaction', async () => {
    const spec = buildBotApiStatusEmbed(status());
    const legacy: MessageCreateOptions = { embeds: [{ title: 'Etat des API', description: botApiStatusText(status()) }] };

    const okSender = vi.fn(async (_payload: MessageCreateOptions) => true);
    const ok = await sendSpecWithV2Fallback(okSender, spec, legacy, { category: 'outils' });
    expect(ok).toEqual({ mode: 'v2' });
    expect(okSender).toHaveBeenCalledTimes(1);

    const sent: MessageCreateOptions[] = [];
    const refused = vi.fn(async (payload: MessageCreateOptions) => {
      sent.push(payload);
      if (payload.flags === MessageFlags.IsComponentsV2) throw Object.assign(new Error('Invalid Form Body'), { code: 50035 });
      return true;
    });
    const onFallback = vi.fn();
    const legacyEphemeral = { content: botApiStatusText(status()), flags: MessageFlags.Ephemeral } as unknown as MessageCreateOptions;
    const result = await sendSpecWithV2Fallback(refused, spec, legacyEphemeral, { category: 'outils', onFallback });
    expect(result.mode).toBe('legacy');
    expect(result.reason).toBe('refuse');
    expect(sent[0]?.flags).toBe(MessageFlags.IsComponentsV2);
    expect('embeds' in sent[0]!).toBe(false);
    expect(sent[1]).toBe(legacyEphemeral);
    expect(onFallback).toHaveBeenCalledWith(expect.objectContaining({ reason: 'refuse' }));

    const bots = readFileSync(join(ROOT, 'apps/bot/src/bots.ts'), 'utf8');
    expect(bots).toContain('const apiSpec = buildBotApiStatusEmbed(status);');
    expect(bots).toContain("cmd: 'api'");
    expect((bots.match(/sendSpecWithV2Fallback\(/g) ?? []).length).toBeGreaterThanOrEqual(3);
  });

  it('conserve la version 0.4.0, slash 435 / 223 / 23 et les 25 migrations', () => {
    expect(VERSION).toBe('0.4.0');
    const rappelPayload = { name: 'rappel', description: 'Creer, lister ou annuler un rappel personnel borne.', options: [{ type: 3, name: 'action', description: 'Action', required: true, choices: [{ name: 'Creer', value: 'creer' }] }] };
    const autresModules = Array.from({ length: 19 }, (_, i) => ({ name: 'module-neutre-' + String(i + 1).padStart(2, '0'), description: 'Commande de module existante' }));
    const plan = planSlashSync({ moduleCommands: [rappelPayload, ...autresModules], botCommands: SLASH_JSON });
    expect(REGISTRY.all()).toHaveLength(415);
    expect(plan.counts.available).toBe(435);
    expect(plan.counts.unique).toBe(223);
    expect(plan.counts.skipped).toBe(23);

    const migrations = readdirSync(join(ROOT, 'packages/database/prisma/migrations'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && readFileSync(join(ROOT, 'packages/database/prisma/migrations', entry.name, 'migration.sql'), 'utf8').length > 0).length;
    expect(migrations).toBe(25);
  });
});
