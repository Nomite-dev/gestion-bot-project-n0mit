import { afterEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@nomite/database', () => ({
  prisma: new Proxy({}, { get: () => ({ findMany: vi.fn(async () => []), findUnique: vi.fn(async () => null), findFirst: vi.fn(async () => null), create: vi.fn(async () => ({})), upsert: vi.fn(async () => ({})), update: vi.fn(async () => ({})), delete: vi.fn(async () => true), deleteMany: vi.fn(async () => ({ count: 0 })), count: vi.fn(async () => 0) }) }),
  sanctionEvents: { on: () => {} },
}));

import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  SectionBuilder,
  SeparatorBuilder,
  TextDisplayBuilder,
  version,
  type MessageCreateOptions,
} from 'discord.js';
import {
  COMPONENTS_V2_FLAG,
  COMPONENTS_V2_MAX_TEXT_LENGTH,
  COMPONENTS_V2_MIN_DISCORD_JS,
  buildComponentsV2TextContainer,
  buildComponentsV2TextPayload,
  componentsV2Compatibility,
  isDiscordVersionAtLeast,
  parseDiscordVersion,
} from './components-v2-compat';
import { loadAppEmojiManifest, syncApplicationEmojis } from './app-emojis';
import { resetActiveAppEmojis } from './app-emoji-registry';
import { REGISTRY, SLASH_JSON } from './commands';
import { planSlashSync } from './slash-sync';

const ROOT = process.cwd();
const manifestPath = join(ROOT, 'apps/bot/assets/app-emojis/manifest.json');

function trackedInRepository(path: string): boolean {
  try {
    execFileSync('git', ['ls-files', '--error-unmatch', path], { cwd: ROOT, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function packageFilesDeclaringDiscordJs(): string[] {
  const out: string[] = [];
  for (const base of ['apps', 'modules', 'packages']) {
    for (const entry of readdirSync(join(ROOT, base), { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const pkg = join(ROOT, base, entry.name, 'package.json');
      try {
        if (readFileSync(pkg, 'utf8').includes('"discord.js"')) out.push(pkg);
      } catch {
        // workspace sans package.json : ignore
      }
    }
  }
  return out.sort();
}

function productionSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) productionSourceFiles(path, out);
    else if (entry.isFile() && path.endsWith('.ts') && !path.endsWith('.test.ts')) out.push(path);
  }
  return out;
}

afterEach(() => {
  resetActiveAppEmojis();
});

describe('V2-105 compatibilite Components V2 et plancher discord.js', () => {
  it('fixe le plancher ^14.19.0 sur tous les workspaces sans versionner de lockfile', () => {
    const files = packageFilesDeclaringDiscordJs();
    expect(files).toHaveLength(21);
    expect(files).toContain(join(ROOT, 'apps/bot/package.json'));
    for (const file of files) {
      const pkg = JSON.parse(readFileSync(file, 'utf8')) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      const range = pkg.dependencies?.['discord.js'] ?? pkg.devDependencies?.['discord.js'];
      expect(range, file).toMatch(/^\^\d+\.\d+\.\d+$/);
      const floor = range!.slice(1);
      expect(parseDiscordVersion(floor), file).not.toBeNull();
      expect(isDiscordVersionAtLeast(floor, COMPONENTS_V2_MIN_DISCORD_JS), file).toBe(true);
    }
    expect(trackedInRepository('apps/bot/package.json')).toBe(true);
    expect(trackedInRepository('package-lock.json')).toBe(false);
    expect(trackedInRepository('npm-shrinkwrap.json')).toBe(false);
  });

  it('expose reellement les builders, le flag et la version discord.js >= 14.19.0', () => {
    expect(parseDiscordVersion(version)).not.toBeNull();
    expect(isDiscordVersionAtLeast(version, COMPONENTS_V2_MIN_DISCORD_JS)).toBe(true);
    expect(parseDiscordVersion('14.19.0')).toEqual([14, 19, 0]);
    expect(isDiscordVersionAtLeast('14.18.9', '14.19.0')).toBe(false);
    expect(isDiscordVersionAtLeast('14.19.0', '14.19.0')).toBe(true);
    expect(isDiscordVersionAtLeast('14.28.1', '14.19.0')).toBe(true);

    const compat = componentsV2Compatibility();
    expect(compat.available).toBe(true);
    expect(compat.version).toBe(version);
    expect(compat.minimumVersion).toBe('14.19.0');
    expect(compat.flagMatches).toBe(true);
    expect(compat.flag).toBe(COMPONENTS_V2_FLAG);
    expect(MessageFlags.IsComponentsV2).toBe(1 << 15);
    expect(MessageFlags.IsComponentsV2).toBe(32768);
    expect(compat.missingBuilders).toEqual([]);
  });

  it('produit un Container de texte type 17 et un payload accepte par MessageCreateOptions', () => {
    const text = '**Nomite**\nEtat OK';
    const payload: MessageCreateOptions = buildComponentsV2TextPayload(text, { accentColor: 0x5865f2 });
    expect(payload.flags).toBe(MessageFlags.IsComponentsV2);
    expect('content' in payload).toBe(false);
    expect('embeds' in payload).toBe(false);
    expect(payload.components).toHaveLength(1);
    const container = payload.components![0] as unknown as ContainerBuilder;
    const json = container.toJSON();
    expect(json.type).toBe(17);
    expect(json.accent_color).toBe(0x5865f2);
    expect(json.components).toHaveLength(1);
    expect(json.components[0]).toMatchObject({ type: 10, content: text });
    expect(() => buildComponentsV2TextContainer('   ')).toThrow('texte Components V2 vide');
    expect(() => buildComponentsV2TextContainer('x'.repeat(COMPONENTS_V2_MAX_TEXT_LENGTH + 1))).toThrow('texte Components V2 hors limite');
  });

  it('compose Section, Separator, ActionRow et Button dans un meme Container V2', () => {
    const section = new SectionBuilder()
      .addTextDisplayComponents(new TextDisplayBuilder().setContent('### Resume'))
      .setButtonAccessory(
        new ButtonBuilder().setCustomId('v2105:section').setLabel('OK').setStyle(ButtonStyle.Primary),
      );
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId('v2105:row').setLabel('Detail').setStyle(ButtonStyle.Secondary),
    );
    const container = new ContainerBuilder()
      .setAccentColor(0x2ecc71)
      .addSectionComponents(section)
      .addSeparatorComponents(new SeparatorBuilder().setDivider(true))
      .addActionRowComponents(row);
    const json = container.toJSON();
    expect(json.type).toBe(17);
    expect(json.components.map((component) => component.type)).toEqual([9, 14, 1]);
    const raw = JSON.parse(JSON.stringify(json)) as { components: Array<{ accessory?: { type: number }; components?: Array<{ type: number }> }> };
    expect(raw.components[0]?.accessory?.type).toBe(2);
    expect(raw.components[2]?.components?.[0]?.type).toBe(2);
  });

  it('n utilise aucune API retiree et garde les primitives V2 encapsulees hors des autres vues', () => {
    const files = productionSourceFiles(join(ROOT, 'apps/bot/src'));
    const sources = files.map((file) => ({ file: file.replace(ROOT + '/', ''), text: readFileSync(file).toString('utf8') }));
    const all = sources.map((entry) => entry.text).join('\n');
    expect(all).not.toMatch(/\bcreateComponent(Builder)?\b/);
    expect(all).not.toMatch(/Events\.Ready\b/);
    expect(all).not.toMatch(/\bSelectMenuBuilder\b/);
    expect(all).toContain('Events.ClientReady');

    const v2Users = sources
      .filter((entry) => entry.file !== 'apps/bot/src/components-v2-compat.ts')
      .filter((entry) => /ContainerBuilder|TextDisplayBuilder|SectionBuilder|SeparatorBuilder|IsComponentsV2/.test(entry.text))
      .map((entry) => entry.file);
    expect(v2Users).toEqual([]);
    for (const view of ['help.ts', 'extensions-panel.ts', 'bot-api-status.ts', 'action-feedback.ts']) {
      const text = readFileSync(join(ROOT, 'apps/bot/src', view), 'utf8');
      expect(text, view).not.toContain('IsComponentsV2');
      expect(text, view).not.toContain('ContainerBuilder');
    }
    expect(readFileSync(join(ROOT, 'apps/bot/src/version-info.ts'), 'utf8')).toContain('buildVersionV2Text');
  });

  it('conserve slash 435 / 223 / 23, les 25 migrations et la sync idempotente des 12 emojis', async () => {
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

    const manifest = loadAppEmojiManifest(manifestPath);
    expect(manifest.icons).toHaveLength(12);
    const store = new Map<string, { id: string; name: string }>();
    let createCalls = 0;
    const app = {
      emojis: {
        async fetch() {
          return new Map([...store.entries()].map(([name, value]) => [value.id, value]));
        },
        async create(input: { name: string; attachment: string }) {
          createCalls += 1;
          if (!input.attachment.startsWith('data:image/png;base64,')) throw new Error('image non conforme');
          const value = { id: String(900000000000000000n + BigInt(createCalls)), name: input.name };
          store.set(input.name, value);
          return value;
        },
      },
    };
    const logger = { info: () => {}, warn: () => {} };
    const first = await syncApplicationEmojis({ application: app, manifestPath, logger, scope: 'v2105' });
    expect(first.created).toBe(12);
    expect(first.existing).toBe(0);
    expect(first.fallback).toBe(false);
    const second = await syncApplicationEmojis({ application: app, manifestPath, logger, scope: 'v2105' });
    expect(second.created).toBe(0);
    expect(second.existing).toBe(12);
    expect(second.fallback).toBe(false);
    expect(createCalls).toBe(12);
    expect(second.entries.every((entry) => entry.source === 'custom' && entry.emoji.startsWith('<:nomite_'))).toBe(true);
  });
});
