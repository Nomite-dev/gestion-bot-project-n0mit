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
import { buildHelp, type HelpContext } from './help';
import { buildHelpV2Payload, buildHelpV2Text, helpV2Summary, sendHelpWithV2Fallback } from './help-v2';
import { REGISTRY, SLASH_JSON } from './commands';
import { planSlashSync } from './slash-sync';

const ROOT = process.cwd();
const manifestPath = join(ROOT, 'apps/bot/assets/app-emojis/manifest.json');

const ctx: HelpContext = {
  prefix: '!',
  plan: 'free',
  licence: 'NT-TEST',
  member: null,
  enabledCategories: new Set(['Outils', 'Jeux', 'Moderation', 'Tickets', 'Administration', 'Activite', 'Automod', 'Tirages', 'Membres', 'Serveur', 'Accueil', 'Owner']),
  publicUrl: 'https://bot.example.test/',
};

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
    components: Array<{ type: number; content?: string; components?: Array<{ custom_id?: string }> }>;
  };
}

afterEach(() => {
  resetActiveAppEmojis();
});

describe('V2-109 centre d aide en Components V2 avec repli embed', () => {
  it('construit un Container 17 + TextDisplay 10 avec les 12 emojis et les menus de l aide', () => {
    const manifest = publishTwelveCustomEmojis();
    expect(manifest.icons).toHaveLength(12);

    const text = buildHelpV2Text(ctx, 'Outils');
    for (const icon of manifest.icons) {
      expect(text, icon.key).toContain('<:' + icon.name + ':');
    }
    expect(text).toContain('Outils');
    expect(text).toContain('commandes');
    expect(buildHelpV2Text(ctx)).toContain("Centre d'aide");
    expect(text).toContain('!');
    expect(text).toContain('Domaines de la charte');

    const payload = buildHelpV2Payload(ctx, 'Outils');
    expect(Object.keys(payload).sort()).toEqual(['components', 'flags']);
    expect(payload.flags).toBe(MessageFlags.IsComponentsV2);
    expect('content' in payload).toBe(false);
    expect('embeds' in payload).toBe(false);
    expect(payload.components).toHaveLength(1);

    const json = containerOf(payload);
    expect(json.type).toBe(17);
    expect(json.components[0]?.type).toBe(10);
    expect(json.components[0]?.content).toBe(text);

    const rows = json.components.slice(1);
    expect(rows.length).toBeGreaterThanOrEqual(2);
    for (const row of rows) expect(row.type).toBe(1);
    const customIds = rows.flatMap((row) => (row.components ?? []).map((button) => button.custom_id ?? ''));
    expect(customIds).toContain('aide:cat');
    expect(customIds).toContain('aide:search');
    expect(customIds).toContain('aide:close');
    expect(customIds).toContain('aide:home');

    const legacy = buildHelp(ctx, 'Outils');
    expect(legacy.embeds).toHaveLength(1);
    expect(JSON.stringify(legacy)).toContain('aide:cat');
    expect(helpV2Summary(ctx, 'Outils')).toContain('rubriques');
  });

  it('tronque proprement a la borne demandee et reste sous 4000 caracteres', () => {
    const short = buildHelpV2Text(ctx, undefined, 0, 200);
    expect(short.length).toBeLessThanOrEqual(200);
    expect(short.endsWith('…')).toBe(true);

    const long = buildHelpV2Text(ctx);
    expect(long.length).toBeGreaterThan(0);
    expect(long.length).toBeLessThanOrEqual(4000);
  });

  it('envoie en V2 puis replie sur l aide embed si Discord refuse le payload', async () => {
    const okSender = vi.fn(async (_payload: MessageCreateOptions) => true);
    const ok = await sendHelpWithV2Fallback(okSender, ctx, 'Outils');
    expect(ok).toEqual({ mode: 'v2' });
    expect(okSender).toHaveBeenCalledTimes(1);
    const v2Payload = okSender.mock.calls[0]![0] as MessageCreateOptions;
    expect(v2Payload.flags).toBe(MessageFlags.IsComponentsV2);
    expect('embeds' in v2Payload).toBe(false);

    const sent: MessageCreateOptions[] = [];
    const refused = vi.fn(async (payload: MessageCreateOptions) => {
      sent.push(payload);
      if (payload.flags === MessageFlags.IsComponentsV2) throw Object.assign(new Error('Invalid Form Body'), { code: 50035 });
      return true;
    });
    const onFallback = vi.fn();
    const result = await sendHelpWithV2Fallback(refused, ctx, 'Outils', 0, { onFallback });
    expect(result.mode).toBe('legacy');
    expect(result.reason).toBe('refuse');
    expect(onFallback).toHaveBeenCalledWith(expect.objectContaining({ reason: 'refuse' }));
    expect(sent).toHaveLength(2);
    const fallback = sent[1]!;
    expect(fallback.flags).toBeUndefined();
    expect(fallback.embeds?.length).toBe(1);
    const rendered = JSON.stringify(fallback);
    expect(rendered).toContain('aide:cat');
    expect(rendered).toContain('Outils');
  });

  it('ne laisse aucun marqueur de version ni secret dans le rendu', () => {
    const text = buildHelpV2Text(ctx);
    expect(text).not.toMatch(/V2-\d+/);
    expect(text).not.toContain('sk-');
    expect(text).not.toContain('NT-TEST');
    expect(JSON.stringify(buildHelpV2Payload(ctx))).not.toMatch(/V2-\d+/);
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

    const manifest = loadAppEmojiManifest(manifestPath);
    expect(manifest.icons).toHaveLength(12);
    expect(new Set(manifest.icons.map((icon) => icon.key)).size).toBe(12);
  });

  it('branche les points d envoi de l aide sur le dispatcher V2 avec repli', () => {
    const bots = readFileSync(join(ROOT, 'apps/bot/src/bots.ts'), 'utf8');
    expect((bots.match(/sendHelpWithV2Fallback\(/g) ?? []).length).toBe(3);
    expect(bots).toContain('buildHelpV2Payload(');
    expect(bots).toContain('fallbackFor:');
    expect(bots).toContain('Repli Components V2 vers embed');

    const router = readFileSync(join(ROOT, 'apps/bot/src/help-router.ts'), 'utf8');
    expect(router).toContain('fallbackFor?:');
    expect(router).toContain(':fallbackUpdate');

    const helpV2 = readFileSync(join(ROOT, 'apps/bot/src/help-v2.ts'), 'utf8');
    expect(helpV2).not.toContain('IsComponentsV2');
    expect(helpV2).not.toContain('ContainerBuilder');
    for (const sensitive of ['http.ts', 'packs.ts', 'packs3.ts']) {
      expect(readFileSync(join(ROOT, 'apps/bot/src', sensitive), 'utf8'), sensitive).not.toContain('help-v2');
    }
  });
});
