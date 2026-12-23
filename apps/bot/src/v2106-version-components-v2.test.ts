import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@nomite/database', () => ({
  prisma: new Proxy({}, { get: () => ({ findMany: vi.fn(async () => []), findUnique: vi.fn(async () => null), findFirst: vi.fn(async () => null), create: vi.fn(async () => ({})), upsert: vi.fn(async () => ({})), update: vi.fn(async () => ({})), delete: vi.fn(async () => true), deleteMany: vi.fn(async () => ({ count: 0 })), count: vi.fn(async () => 0) }) }),
  sanctionEvents: { on: () => {} },
}));

import { ContainerBuilder, MessageFlags, type MessageCreateOptions } from 'discord.js';
import { notesFor, VERSION } from './changelog';
import { loadAppEmojiManifest } from './app-emojis';
import { publishAppEmojiEntries, resetActiveAppEmojis } from './app-emoji-registry';
import { buildSpecV2Payload, sendSpecWithV2Fallback } from './components-v2-response';
import { buildVersionEmbed, buildVersionV2Text, type VersionSummary } from './version-info';
import { REGISTRY, SLASH_JSON } from './commands';
import { planSlashSync } from './slash-sync';

const ROOT = process.cwd();
const manifestPath = join(ROOT, 'apps/bot/assets/app-emojis/manifest.json');
const ctx = {
  guildCount: 2,
  pingMs: 42,
  uptimeSec: 3600,
  licence: 'NT-••••-••••-••••-1234',
  plan: 'premium',
};

function summary(overrides: Partial<VersionSummary> = {}): VersionSummary {
  return {
    version: VERSION,
    revision: 'd0c5872e6660f5fa30c02cfcafd0957c73038253',
    revisionShort: 'd0c5872e6660',
    notesSource: 'local',
    notes: [notesFor(VERSION)],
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
      emoji: '<:' + icon.name + ':' + String(910000000000000000n + BigInt(index)) + '>',
      unicode: icon.fallback,
      source: 'custom' as const,
    })),
  );
  return manifest;
}

afterEach(() => {
  resetActiveAppEmojis();
});

describe('V2-106 vue version en Components V2 avec repli embed', () => {
  it('construit un Container type 17 + TextDisplay type 10 avec les 12 emojis Lucide via le helper', () => {
    const manifest = publishTwelveCustomEmojis();
    expect(manifest.icons).toHaveLength(12);
    const text = buildVersionV2Text(summary(), ctx);
    for (const icon of manifest.icons) {
      expect(text, icon.key).toContain('<:' + icon.name + ':');
    }
    expect(text).toContain('v' + VERSION);
    expect(text).toContain('d0c5872e6660');
    expect(text).toContain('Nouveautés récentes');

    const spec = buildVersionEmbed(summary(), ctx);
    expect(spec.v2Text).toBe(text);
    expect(spec.title).toContain(VERSION);
    const payload = buildSpecV2Payload(spec, 'Serveur');
    expect(payload).not.toBeNull();
    expect(Object.keys(payload!).sort()).toEqual(['components', 'flags']);
    expect(payload!.flags).toBe(MessageFlags.IsComponentsV2);
    expect(payload!.components).toHaveLength(1);
    expect('content' in payload!).toBe(false);
    expect('embeds' in payload!).toBe(false);

    const container = payload!.components![0] as unknown as ContainerBuilder;
    const json = container.toJSON() as unknown as { type: number; accent_color?: number; components: Array<{ type: number; content?: string }> };
    expect(json.type).toBe(17);
    expect(json.components).toHaveLength(1);
    expect(json.components[0]?.type).toBe(10);
    expect(json.components[0]?.content).toBe(text);
  });

  it('tronque proprement a 4000 caracteres avant de construire le Container V2', () => {
    const huge = summary({
      notes: [{
        version: VERSION,
        date: '2026-12-23',
        titre: 'Notes tres longues',
        points: ['x'.repeat(5000)],
      }],
    });
    const text = buildVersionV2Text(huge, ctx);
    expect(text.length).toBeLessThanOrEqual(4000);
    expect(text.endsWith('…')).toBe(true);

    const payload = buildSpecV2Payload(buildVersionEmbed(huge, ctx), 'Serveur');
    expect(payload).not.toBeNull();
    const container = payload!.components![0] as unknown as ContainerBuilder;
    const json = container.toJSON() as unknown as { components: Array<{ content?: string }> };
    const content = json.components[0]?.content ?? '';
    expect(content.length).toBeGreaterThan(0);
    expect(content.length).toBeLessThanOrEqual(4000);
    expect(content.endsWith('…')).toBe(true);
  });

  it('envoie en V2 quand c est accepte et replie automatiquement sur l embed si le payload est refuse', async () => {
    const spec = buildVersionEmbed(summary(), ctx);
    const legacy: MessageCreateOptions = { embeds: [{ title: 'Repli embed historique' }] };

    const okSender = vi.fn(async (_payload: MessageCreateOptions) => true);
    const ok = await sendSpecWithV2Fallback(okSender, spec, legacy, { category: 'Serveur' });
    expect(ok).toEqual({ mode: 'v2' });
    expect(okSender).toHaveBeenCalledTimes(1);

    const sent: MessageCreateOptions[] = [];
    const refused = vi.fn(async (payload: MessageCreateOptions) => {
      sent.push(payload);
      if (payload.flags === MessageFlags.IsComponentsV2) {
        throw Object.assign(new Error('Invalid Form Body'), { code: 50035 });
      }
      return true;
    });
    const onFallback = vi.fn();
    const result = await sendSpecWithV2Fallback(refused, spec, legacy, { category: 'Serveur', onFallback });
    expect(result.mode).toBe('legacy');
    expect(result.reason).toBe('refuse');
    expect(refused).toHaveBeenCalledTimes(2);
    expect(sent[0]?.flags).toBe(MessageFlags.IsComponentsV2);
    expect('embeds' in sent[0]!).toBe(false);
    expect(sent[1]).toBe(legacy);
    expect(onFallback).toHaveBeenCalledWith(expect.objectContaining({ reason: 'refuse' }));
  });

  it('laisse toutes les autres commandes sur leur embed actuel sans tenter V2', async () => {
    const legacy: MessageCreateOptions = { embeds: [{ title: 'Embed existant' }] };
    const sender = vi.fn(async (_payload: MessageCreateOptions) => true);
    const result = await sendSpecWithV2Fallback(sender, { title: 'Commande non migree' }, legacy);
    expect(result).toEqual({ mode: 'legacy', reason: 'absent' });
    expect(sender).toHaveBeenCalledTimes(1);
    expect(sender).toHaveBeenCalledWith(legacy);
  });

  it('conserve slash 435 / 223 / 23 et les 25 migrations sans nouvelle migration', () => {
    const rappelPayload = { name: 'rappel', description: 'Creer, lister ou annuler un rappel personnel borne.', options: [{ type: 3, name: 'action', description: 'Action', required: true, choices: [{ name: 'Creer', value: 'creer' }] }] };
    const autresModules = Array.from({ length: 19 }, (_, i) => ({ name: 'module-neutre-' + String(i + 1).padStart(2, '0'), description: 'Commande de module existante' }));
    const plan = planSlashSync({ moduleCommands: [rappelPayload, ...autresModules], botCommands: SLASH_JSON });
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
