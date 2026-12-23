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
import { buildExtensionsPanel, EXTENSIONS_REFRESH_ID } from './extensions-panel';
import {
  buildExtensionsPanelV2Payload,
  buildExtensionsPanelV2Text,
  sendExtensionsPanelWithV2Fallback,
} from './extensions-panel-v2';
import type { ExtensionQuotaSummary, ExtensionRuntime, ExtensionRuntimeEntry } from './extension-registry';
import { REGISTRY, SLASH_JSON } from './commands';
import { planSlashSync } from './slash-sync';

const ROOT = process.cwd();
const manifestPath = join(ROOT, 'apps/bot/assets/app-emojis/manifest.json');

function entry(over: Partial<ExtensionRuntimeEntry> = {}): ExtensionRuntimeEntry {
  return {
    id: 'partenariats',
    name: 'Partenariats',
    version: '1.0.0',
    description: 'Partenariats et échanges de serveurs.',
    status: 'installed_default',
    source: 'builtin',
    installed: true,
    installable: true,
    hasRealHandler: true,
    free: true,
    quotaExempt: true,
    commands: ['partenariats'],
    active: true,
    declared: true,
    authorized: true,
    health: { status: 'healthy', label: 'sain', active: true, isolated: false, failures: 0, totalCalls: 0, totalFailures: 0 },
    ...over,
  };
}

function quota(over: Partial<ExtensionQuotaSummary> = {}): ExtensionQuotaSummary {
  return { premium: false, limit: 5, used: 2, remaining: 3, enforced: true, ...over };
}

function runtime(entries: ExtensionRuntimeEntry[], summary: ExtensionQuotaSummary = quota()): ExtensionRuntime {
  return {
    snapshot: () => entries,
    quota: () => summary,
  } as unknown as ExtensionRuntime;
}

function sampleEntries(): ExtensionRuntimeEntry[] {
  return [
    entry(),
    entry({ id: 'veille-statuts', name: 'Veille des statuts', commands: ['veille'], active: false, status: 'installed_default', quotaExempt: false, free: false }),
    entry({ id: 'faq-auto', name: 'FAQ automatique', status: 'available', installed: false, active: false, commands: [], quotaExempt: false }),
    entry({ id: 'ecole-rp', name: 'Ecole RP', status: 'coming_soon', installed: false, active: false, commands: [] }),
    entry({ id: 'casse', name: 'Extension cassée', status: 'invalid', installed: false, active: false, commands: [], error: 'handler introuvable' }),
  ];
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

describe('V2-108 panneau des extensions en Components V2 avec repli embed', () => {
  it('construit un Container 17 + TextDisplay 10 avec les 12 emojis et les boutons du panneau', () => {
    const manifest = publishTwelveCustomEmojis();
    expect(manifest.icons).toHaveLength(12);
    const rt = runtime(sampleEntries());
    const text = buildExtensionsPanelV2Text(rt, { plan: 'free' });

    for (const icon of manifest.icons) {
      expect(text, icon.key).toContain('<:' + icon.name + ':');
    }
    expect(text).toContain('Extensions · 1 active(s) / 2 installée(s)');
    expect(text).toContain('**Partenariats**');
    expect(text).toContain('**FAQ automatique**');
    expect(text).toContain('Gratuit : 2 / 5 extension comptabilisée');
    expect(text).toContain('handler introuvable');

    const payload = buildExtensionsPanelV2Payload(rt, { plan: 'free' });
    expect(Object.keys(payload).sort()).toEqual(['components', 'flags']);
    expect(payload.flags).toBe(MessageFlags.IsComponentsV2);
    expect('content' in payload).toBe(false);
    expect('embeds' in payload).toBe(false);
    expect(payload.components).toHaveLength(1);

    const container = payload.components![0] as unknown as ContainerBuilder;
    const json = container.toJSON() as unknown as { type: number; components: Array<{ type: number; content?: string; components?: Array<{ custom_id?: string }> }> };
    expect(json.type).toBe(17);
    expect(json.components[0]?.type).toBe(10);
    expect(json.components[0]?.content).toBe(text);

    const rows = json.components.slice(1);
    expect(rows.length).toBeGreaterThanOrEqual(2);
    for (const row of rows) expect(row.type).toBe(1);
    const customIds = rows.flatMap((row) => (row.components ?? []).map((button) => button.custom_id ?? ''));
    expect(customIds).toContain('ext:toggle:partenariats');
    expect(customIds).toContain('ext:toggle:veille-statuts');
    expect(customIds).toContain(EXTENSIONS_REFRESH_ID);
    expect(customIds).toContain('ext:api');
    expect(customIds).toContain('ext:api:test:ai');

    const legacy = buildExtensionsPanel(rt, { plan: 'free' });
    expect(legacy.embeds).toHaveLength(1);
    expect(JSON.stringify(legacy)).toContain(EXTENSIONS_REFRESH_ID);
  });

  it('tronque proprement a la borne demandee et reste sous 4000 caracteres', () => {
    const rt = runtime(sampleEntries());
    const short = buildExtensionsPanelV2Text(rt, { plan: 'free' }, 200);
    expect(short.length).toBeLessThanOrEqual(200);
    expect(short.endsWith('…')).toBe(true);

    const many = Array.from({ length: 40 }, (_, index) => entry({
      id: 'ext-' + index,
      name: 'Extension ' + index + ' ' + 'x'.repeat(60),
      commands: ['a', 'b', 'c'],
    }));
    const payload = buildExtensionsPanelV2Payload(runtime(many), { plan: 'free' });
    const json = (payload.components![0] as unknown as ContainerBuilder).toJSON() as unknown as { components: Array<{ type: number; content?: string }> };
    const content = json.components[0]?.content ?? '';
    expect(content.length).toBeGreaterThan(0);
    expect(content.length).toBeLessThanOrEqual(4000);
  });

  it('envoie en V2 puis replie sur le panneau embed si Discord refuse le payload', async () => {
    const rt = runtime(sampleEntries());

    const okSender = vi.fn(async (_payload: MessageCreateOptions) => true);
    const ok = await sendExtensionsPanelWithV2Fallback(okSender, rt, { plan: 'free' }, { category: 'administration' });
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
    const result = await sendExtensionsPanelWithV2Fallback(refused, rt, { plan: 'free' }, { onFallback });
    expect(result.mode).toBe('legacy');
    expect(result.reason).toBe('refuse');
    expect(onFallback).toHaveBeenCalledWith(expect.objectContaining({ reason: 'refuse' }));
    expect(sent).toHaveLength(2);
    const fallback = sent[1]!;
    expect(fallback.flags).toBeUndefined();
    expect(fallback.embeds?.length).toBe(1);
    expect(JSON.stringify(fallback)).toContain(EXTENSIONS_REFRESH_ID);
    expect(JSON.stringify(fallback)).toContain('Extensions');
  });

  it('masque les valeurs dynamiques et ne laisse fuiter aucun secret dans le rendu', () => {
    const secret = 'sk-live-A1b2C3d4E5f6G7h8I9j0K1l2';
    const leaked = runtime([entry({ id: 'blacklist-n0mit-api', name: 'Blacklist ' + secret, error: 'jeton ' + secret })]);
    const text = buildExtensionsPanelV2Text(leaked, { plan: 'free' });
    expect(text).not.toContain(secret);
    expect(text).not.toContain('A1b2C3d4E5f6G7h8I9j0K1l2');
    expect(text).toContain('••••');
    expect(text).toContain('Blacklist');
  });

  it('garde les invariants : version 0.4.0, slash 435 / 223 / 23, 25 migrations et 12 emojis', () => {
    expect(VERSION).toBe('0.5.0');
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

  it('branche les trois points d envoi sur le dispatcher V2 sans toucher aux fichiers sensibles', () => {
    const bots = readFileSync(join(ROOT, 'apps/bot/src/bots.ts'), 'utf8');
    expect((bots.match(/sendExtensionsPanelWithV2Fallback\(/g) ?? []).length).toBe(3);
    expect(bots).not.toContain('buildExtensionsPanel(');
    expect(bots).toContain('Repli Components V2 vers embed');

    const panelV2 = readFileSync(join(ROOT, 'apps/bot/src/extensions-panel-v2.ts'), 'utf8');
    expect(panelV2).not.toContain('IsComponentsV2');
    expect(panelV2).not.toContain('ContainerBuilder');
    const compat = readFileSync(join(ROOT, 'apps/bot/src/components-v2-compat.ts'), 'utf8');
    expect(compat).toContain('addActionRowComponents');
    for (const sensitive of ['http.ts', 'packs.ts', 'packs3.ts']) {
      expect(readFileSync(join(ROOT, 'apps/bot/src', sensitive), 'utf8'), sensitive).not.toContain('extensions-panel-v2');
    }
  });
});
