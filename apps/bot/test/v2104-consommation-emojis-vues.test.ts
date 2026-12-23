import { afterEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@nomite/database', () => ({
  prisma: new Proxy({}, { get: () => ({ findMany: vi.fn(async () => []), findUnique: vi.fn(async () => null), findFirst: vi.fn(async () => null), create: vi.fn(async () => ({})), upsert: vi.fn(async () => ({})), update: vi.fn(async () => ({})), delete: vi.fn(async () => true), deleteMany: vi.fn(async () => ({ count: 0 })), count: vi.fn(async () => 0) }) }),
  sanctionEvents: { on: () => {} },
}));

import { AppEmojiResolver, loadAppEmojiManifest } from '../src/app-emojis';
import { activeCustomAppEmojiCount, publishAppEmojiEntries, resetActiveAppEmojis } from '../src/app-emoji-registry';
import { appEmoji, appEmojiDomainForCategory, appEmojiForCategory, appEmojiId, appEmojiPrefix } from '../src/app-emoji-views';
import { buildHelp, searchHelp, type HelpContext } from '../src/help';
import { botApiStatusText, type BotApiStatus } from '../src/bot-api-status';
import { extensionActionNotice } from '../src/extensions-panel';
import { failureEmbed, successEmbed } from '../src/action-feedback';
import { REGISTRY, SLASH_JSON } from '../src/commands';
import { planSlashSync } from '../src/slash-sync';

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

const helpCtx: HelpContext = {
  prefix: '?',
  plan: 'free',
  licence: 'NT-TEST',
  member: null,
  enabledCategories: new Set(['Moderation', 'Administration', 'Membres', 'Serveur', 'Accueil', 'Automod', 'Tickets', 'Tirages', 'Activite', 'Outils', 'Jeux', 'Owner']),
};

const apiStatus: BotApiStatus = {
  ai: { enabled: true, configured: true, provider: 'groq', model: 'llama-3.1-8b-instant', keyMasked: '****abcd' },
  blacklist: { enabled: true, entries: 2, apiConfigured: true, keyMasked: '****wxyz', hmacConfigured: false },
  extensions: { installed: 3, active: 2, unavailable: 0 },
};

function publishCustomEmojis() {
  const manifest = loadAppEmojiManifest(manifestPath);
  const resolver = new AppEmojiResolver(manifest, new Map([
    ['nomite_general', '100000000000000001'],
    ['nomite_administration', '100000000000000002'],
    ['nomite_moderation', '100000000000000003'],
    ['nomite_outils', '100000000000000004'],
    ['nomite_tickets', '100000000000000005'],
  ]));
  publishAppEmojiEntries(resolver.snapshot());
}

afterEach(() => {
  resetActiveAppEmojis();
});

describe('V2-104 consommation des emojis application dans les vues cles', () => {
  it('resout une mention et un identifiant d emoji d application, avec repli Unicode par domaine', () => {
    expect(appEmoji('moderation', '🛡️')).toBe('🛡️');
    expect(appEmojiPrefix('moderation')).toBe('');
    expect(appEmojiId('moderation')).toBeNull();

    publishCustomEmojis();
    expect(activeCustomAppEmojiCount()).toBe(5);
    expect(appEmoji('moderation', '🛡️')).toBe('<:nomite_moderation:100000000000000003>');
    expect(appEmoji('nomite_moderation', '🛡️')).toBe('<:nomite_moderation:100000000000000003>');
    expect(appEmoji('Moderation', '🛡️')).toBe('<:nomite_moderation:100000000000000003>');
    expect(appEmojiId('moderation')).toBe('100000000000000003');
    expect(appEmojiPrefix('moderation')).toBe('<:nomite_moderation:100000000000000003> ');
    expect(appEmojiDomainForCategory('Moderation')).toBe('moderation');
    expect(appEmojiForCategory('Moderation', '🛡️')).toBe('<:nomite_moderation:100000000000000003>');
    expect(appEmojiForCategory('Outils', '🧰')).toBe('<:nomite_outils:100000000000000004>');
    // Domaine non synchronise ou sans domaine dedie : repli Unicode exact de la vue.
    expect(appEmoji('jeux', '🎲')).toBe('🎲');
    expect(appEmojiForCategory('Tirages', '🎉')).toBe('🎉');
    expect(appEmojiId('jeux')).toBeNull();
  });

  it('replie en Unicode en mode degrade et ignore toute mention personnalisee invalide', () => {
    const manifest = loadAppEmojiManifest(manifestPath);
    publishAppEmojiEntries(new AppEmojiResolver(manifest, new Map()).snapshot());
    expect(activeCustomAppEmojiCount()).toBe(0);
    expect(appEmoji('moderation', '🛡️')).toBe('🛡️');
    expect(appEmojiPrefix('moderation')).toBe('');
    expect(appEmojiId('moderation')).toBeNull();

    resetActiveAppEmojis();
    expect(appEmoji('general', '📚')).toBe('📚');

    const published = publishAppEmojiEntries([
      { key: 'moderation', domain: 'moderation', name: 'nomite_moderation', emoji: '<:nomite_moderation:abc>', unicode: '🛡️', source: 'custom' },
      { key: 'general', domain: 'general', name: 'nomite_general', emoji: '<:nomite_general:100000000000000001>', unicode: '📘', source: 'custom' },
      null,
      'invalide',
    ]);
    expect(published).toBe(2);
    expect(activeCustomAppEmojiCount()).toBe(1);
    expect(appEmoji('moderation', '🛡️')).toBe('🛡️');
    expect(appEmojiId('moderation')).toBeNull();
    expect(appEmoji('general', '📚')).toBe('<:nomite_general:100000000000000001>');
  });

  it('consomme les emojis dans ?help sans introduire de blocs Components V2', () => {
    const home = buildHelp(helpCtx);
    const beforeTitle = String(home.embeds[0]!.toJSON().title);
    expect(beforeTitle).toContain('📚');
    expect(beforeTitle).toContain("Centre d'aide");
    const beforeJson = JSON.stringify(home);
    expect(beforeJson).not.toContain('IsComponentsV2');
    expect(beforeJson).not.toContain('"type":17');
    expect(beforeJson).toContain('🛡️');

    publishCustomEmojis();
    const enriched = buildHelp(helpCtx);
    const title = String(enriched.embeds[0]!.toJSON().title);
    const description = String(enriched.embeds[0]!.toJSON().description);
    expect(title).toContain("<:nomite_general:100000000000000001> Centre d'aide");
    expect(description).toContain('<:nomite_moderation:100000000000000003> **Modération**');
    expect(JSON.stringify(enriched)).not.toContain('IsComponentsV2');
    expect(JSON.stringify(enriched)).not.toContain('"type":17');

    const tools = buildHelp(helpCtx, 'Outils');
    expect(String(tools.embeds[0]!.toJSON().title)).toContain('<:nomite_outils:100000000000000004> Outils');
    const recherche = searchHelp(helpCtx, 'ban');
    expect(String(recherche.embeds[0]!.toJSON().title)).toContain('<:nomite_outils:100000000000000004> Recherche');
  });

  it('applique le helper aux statuts extensions/API et aux confirmations critiques', () => {
    expect(botApiStatusText(apiStatus)).toContain('Etat des API du bot');
    expect(botApiStatusText(apiStatus)).not.toContain('<:nomite_');
    expect(extensionActionNotice('enabled', 'Sondages')).toBe('✅ Sondages activée.');
    expect(extensionActionNotice('disabled', 'Sondages')).toContain('⏸️ Sondages désactivée');
    expect(successEmbed('Succes', 'Description').title).toBe('Succes');
    expect(failureEmbed('Bannissement impossible', { code: 50013 }, { action: 'Bannir' }).title).toBe('Bannissement impossible');

    publishCustomEmojis();
    const apiText = botApiStatusText(apiStatus);
    expect(apiText).toContain('<:nomite_administration:100000000000000002> Etat des API du bot');
    expect(apiText).toContain('<:nomite_outils:100000000000000004> IA BYOK : active');
    expect(apiText).toContain('<:nomite_moderation:100000000000000003> Blacklist : active');
    expect(apiText).toContain('<:nomite_administration:100000000000000002> Extensions : 2 active(s) / 3 installee(s)');
    expect(apiText).toContain('<:nomite_outils:100000000000000004> Dernier test IA : aucun test enregistre');
    expect(extensionActionNotice('enabled', 'Sondages')).toBe('<:nomite_administration:100000000000000002> Sondages activée.');
    expect(extensionActionNotice('invalid', 'Test')).toContain('<:nomite_moderation:100000000000000003> Test est invalide');
    expect(successEmbed('Succes', 'Description').title).toBe('<:nomite_general:100000000000000001> Succes');
    expect(failureEmbed('Bannissement impossible', { code: 50013 }, { action: 'Bannir' }).title).toBe('<:nomite_moderation:100000000000000003> Bannissement impossible');
  });

  it('conserve le plancher discord.js releve par V2-105 et la note V2-104 sans bump', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'apps/bot/package.json'), 'utf8')) as { dependencies?: Record<string, string> };
    expect(pkg.dependencies?.['discord.js']).toBe('^14.19.0');
    expect(trackedInRepository('package-lock.json')).toBe(false);
    expect(trackedInRepository('npm-shrinkwrap.json')).toBe(false);
    expect(trackedInRepository('apps/bot/package.json')).toBe(true);
    const note = readFileSync(join(ROOT, 'docs/v2-104-consommation-emojis-vues.md'), 'utf8');
    expect(note).toContain('^14.16.0');
    expect(note).toContain('14.19.0');
    expect(note).toContain('sans bump');
  });

  it('conserve les invariants slash 435 / 223 / 23 et les 25 migrations', () => {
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
