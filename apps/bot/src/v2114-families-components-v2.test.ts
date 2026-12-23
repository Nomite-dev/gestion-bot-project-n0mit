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
  FAMILY_V2_CHARTER_ICONS,
  FAMILY_V2_DOMAINS,
  FAMILY_V2_LABELS,
  buildFamilyV2Text,
  buildPartnersPanelV2Text,
  familyForCommand,
  maskFamilyId,
  maskFamilyText,
  withFamilyV2Text,
  type FamilyV2Key,
} from './families-v2';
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

describe('V2-114 six familles restantes en Components V2 avec repli embed', () => {
  it('rend une famille en Container 17 + TextDisplay 10 avec les 12 emojis', () => {
    const manifest = publishTwelveCustomEmojis();
    expect(manifest.icons).toHaveLength(12);
    expect(FAMILY_V2_CHARTER_ICONS).toBe(12);

    const text = buildFamilyV2Text('economie', {
      title: 'Boutique',
      description: 'Articles disponibles sur ce serveur.',
      fields: [{ name: 'Solde', value: '**250** pièces' }],
      footer: 'Achète avec boutique-acheter',
    });
    for (const icon of manifest.icons) expect(text, icon.key).toContain('<:' + icon.name + ':');
    expect(text).toContain('Boutique');
    expect(text).toContain('Économie et boutique');
    expect(text).toContain('**Solde** : **250** pièces');
    expect(text).toContain('Domaines de la charte');

    const payload = buildSpecV2Payload({ title: 'Boutique', domain: FAMILY_V2_DOMAINS.economie, v2Text: text }, FAMILY_V2_DOMAINS.economie);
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

  it('rattache les commandes des six familles sans toucher aux autres vues', () => {
    expect(FAMILY_V2_DOMAINS.partenariats).toBe('general');
    expect(FAMILY_V2_DOMAINS.automatisations).toBe('administration');
    expect(FAMILY_V2_DOMAINS.economie).toBe('jeux');
    expect(FAMILY_V2_DOMAINS.animations).toBe('jeux');
    expect(FAMILY_V2_DOMAINS.niveaux).toBe('activite');
    expect(FAMILY_V2_DOMAINS.assistant).toBe('outils');
    expect(Object.keys(FAMILY_V2_LABELS)).toHaveLength(6);

    expect(familyForCommand('solde')).toBe('economie');
    expect(familyForCommand('boutique-acheter')).toBe('economie');
    expect(familyForCommand('giveaway')).toBe('animations');
    expect(familyForCommand('sondage')).toBe('animations');
    expect(familyForCommand('niveau')).toBe('niveaux');
    expect(familyForCommand('classement')).toBe('niveaux');
    expect(familyForCommand('partenariat')).toBe('partenariats');
    expect(familyForCommand('ping')).toBeNull();

    const migrated = withFamilyV2Text('niveau', { title: 'Niveau de Alice', fields: [{ name: 'XP', value: '120', inline: true }] });
    expect(migrated.v2Text).toContain('Niveaux et progression');
    expect(migrated.v2Text).toContain('**XP** : 120');
    expect(migrated.title).toBe('Niveau de Alice');

    const untouched = { title: 'Ping', description: 'Latence du bot.' };
    expect(withFamilyV2Text('ping', untouched)).toBe(untouched);

    const alreadyV2 = { title: 'Solde', v2Text: 'VUE DEJA MIGREE' };
    expect(withFamilyV2Text('solde', alreadyV2).v2Text).toBe('VUE DEJA MIGREE');
  });

  it('masque jetons, licences et identifiants tout en gardant les mentions', () => {
    const dirty = buildFamilyV2Text('economie', {
      title: 'Solde',
      description: 'token=abc123 licence NT-1111-2222-3333-4444 clé sk-live-secret auteur 987654321098765432',
      fields: [{ name: 'Membre', value: '<@123456789012345678> possède 12 pièces' }],
    });
    expect(dirty).not.toContain('abc123');
    expect(dirty).not.toContain('NT-1111-2222-3333-4444');
    expect(dirty).not.toContain('sk-live-secret');
    expect(dirty).not.toContain('987654321098765432');
    expect(dirty).toContain('[licence masquee]');
    expect(dirty).toContain('…5432');
    expect(dirty).toContain('<@123456789012345678>');

    expect(maskFamilyId('id 987654321098765432')).toBe('id …5432');
    expect(maskFamilyId('salon <#123456789012345678>')).toBe('salon <#123456789012345678>');
    expect(maskFamilyText('authorization: Bearer abc.def.ghi')).not.toContain('abc.def.ghi');
  });

  it('borne le rendu a 4000 caracteres et tronque proprement', () => {
    const fields = Array.from({ length: 10 }, (_, index) => ({ name: 'champ-' + index, value: 'valeur '.repeat(80) }));
    const long = buildFamilyV2Text('animations', { title: 'Tirage', description: 'description '.repeat(200), fields });
    expect(long.length).toBeLessThanOrEqual(4000);

    const short = buildFamilyV2Text('niveaux', { title: 'Classement', description: 'membre '.repeat(120) }, 200);
    expect(short.length).toBeLessThanOrEqual(200);
    expect(short.endsWith('…')).toBe(true);
  });

  it('rend le panneau partenariats depuis son embed de repli', () => {
    const panel = buildPartnersPanelV2Text({
      embeds: [
        {
          data: {
            title: 'Partenariats',
            description: 'Deux liens actifs sur ce serveur.',
            fields: [{ name: 'Liens', value: '2' }, { name: 'En attente', value: '0' }],
            footer: { text: 'n0mit partenariats' },
          },
        },
      ],
    });
    expect(panel).toContain('Partenariats');
    expect(panel).toContain('Deux liens actifs sur ce serveur.');
    expect(panel).toContain('**Liens** : 2');
    expect(panel).toContain('**En attente** : 0');
    expect(panel).toContain('Domaines de la charte');

    expect(buildPartnersPanelV2Text({ embeds: [] })).toContain('Partenariats');
    expect(buildPartnersPanelV2Text({} as { embeds?: [] })).toContain('Partenariats');
  });

  it('envoie en V2 puis replie sur l embed si Discord refuse le payload', async () => {
    const v2Text = buildFamilyV2Text('economie', { title: 'Boutique', description: 'Articles disponibles.' });
    const spec = { title: 'Boutique', domain: FAMILY_V2_DOMAINS.economie, v2Text };
    const legacy = { embeds: [{ toJSON: () => ({ title: 'Boutique', description: 'Articles disponibles.' }) }] } as unknown as MessageCreateOptions;

    const okSender = vi.fn(async (_payload: MessageCreateOptions) => true);
    expect(await sendSpecWithV2Fallback(okSender, spec, legacy, { category: 'Jeux' })).toEqual({ mode: 'v2' });
    expect(okSender.mock.calls[0]![0].flags).toBe(MessageFlags.IsComponentsV2);

    const sent: MessageCreateOptions[] = [];
    const refused = vi.fn(async (payload: MessageCreateOptions) => {
      sent.push(payload);
      if (payload.flags === MessageFlags.IsComponentsV2) throw Object.assign(new Error('Invalid Form Body'), { code: 50035 });
      return true;
    });
    const onFallback = vi.fn();
    const result = await sendSpecWithV2Fallback(refused, spec, legacy, { category: 'Jeux', onFallback });
    expect(result.mode).toBe('legacy');
    expect(result.reason).toBe('refuse');
    expect(onFallback).toHaveBeenCalledWith(expect.objectContaining({ reason: 'refuse' }));
    expect(sent).toHaveLength(2);
    expect(sent[1]!.flags).toBeUndefined();
  });

  it('ne porte ni le flag ni le builder de conteneur et se branche en un seul point', () => {
    const module = readFileSync(join(ROOT, 'apps/bot/src/families-v2.ts'), 'utf8');
    expect(module).not.toContain('IsComponentsV2');
    expect(module).not.toContain('ContainerBuilder');
    expect(module).toContain('truncateComponentsV2Text');
    expect(module).toContain('appEmoji(');

    const bots = readFileSync(join(ROOT, 'apps/bot/src/bots.ts'), 'utf8');
    expect(bots).toContain('withFamilyV2Text(cmd.name, await cmd.run(ctx, t))');
    expect(bots).toContain('withFamilyV2Text(cmd.name, await cmd.run(ctx, target))');
    expect(bots).toContain('buildPartnersPanelV2Text(payload)');

    for (const family of Object.keys(FAMILY_V2_LABELS) as FamilyV2Key[]) {
      const text = buildFamilyV2Text(family, { title: 'Titre', description: 'Description' });
      expect(text).not.toMatch(/V2-\d+/);
    }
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

    expect(loadAppEmojiManifest(manifestPath).icons).toHaveLength(12);
  });
});
