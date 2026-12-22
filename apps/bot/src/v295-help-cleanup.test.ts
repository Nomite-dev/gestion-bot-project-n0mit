import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { REGISTRY, SLASH_JSON } from './commands';
import { planSlashSync } from './slash-sync';
import { buildHelp } from './help';
import { buildVersionEmbed } from './version-info';
import { CHANGELOG, VERSION } from './changelog';

const ROOT = process.cwd();
const ctx = {
  prefix: '!',
  plan: 'free',
  licence: 'NT-TEST',
  member: null,
  enabledCategories: new Set(['Outils', 'Jeux', 'Moderation', 'Tickets', 'Administration', 'Activite', 'Automod', 'Tirages', 'Membres', 'Serveur', 'Accueil', 'Owner']),
  publicUrl: 'https://bot.example.test/',
};

function render(payload: any): string {
  return JSON.stringify({
    embeds: payload.embeds.map((e: any) => e.toJSON()),
    components: payload.components.map((c: any) => c.toJSON()),
  });
}

describe('V2-95 - nettoyage du centre d aide', () => {
  it('retire de ?aide les blocs de version et le pave/bouton Blacklist', () => {
    const home = render(buildHelp(ctx));
    expect(home).not.toMatch(/V2-\d+/);
    expect(home).not.toContain('/blacklist-doc');
    expect(home).not.toContain('Doc Blacklist');
    expect(home.toLowerCase()).not.toContain('blacklist');
    expect(home.toLowerCase()).not.toContain('file pending');
    expect(home).not.toContain('historique');
  });

  it('garde les rubriques recentes et l entree Extensions sans surcharger le menu', () => {
    const home = render(buildHelp(ctx));
    expect(home).toContain('Extensions');
    expect(home).toContain('Assistant IA');
    expect(home).toContain('Menus contextuels');
    expect(home).toContain('Autocomplétion');
    expect(home).toContain('"value":"extensions"');
    const menu = buildHelp(ctx) as any;
    const options = menu.components[0].toJSON().components[0].options;
    expect(options.length).toBeLessThanOrEqual(25);
    expect(options.map((o: any) => o.value ?? o.data?.value)).toContain('extensions');
  });

  it('garde la vue Extensions informative mais sans documentation Blacklist dediee', () => {
    const ext = render(buildHelp(ctx, 'extensions'));
    expect(ext).toContain('Bientôt disponible');
    expect(ext).not.toMatch(/V2-\d+/);
    expect(ext).not.toContain('/blacklist-doc');
    expect(ext).not.toContain('Doc Blacklist');
    expect(ext.toLowerCase()).not.toContain('file pending');
  });

  it('laisse ?version intact avec la version courante et ses notes', () => {
    expect(VERSION).toBe('0.3.30');
    expect(CHANGELOG[0]?.version).toBe(VERSION);
    expect(typeof buildVersionEmbed).toBe('function');
    const embed = buildVersionEmbed({
      version: VERSION,
      revision: '0f6ee11844f8993010ce72d602bdb3fd4a5f0e3e',
      revisionShort: '0f6ee118',
      notesSource: 'local',
      notes: [],
    }, { guildCount: 2, pingMs: 100, uptimeSec: 3600, licence: 'NT-TEST', plan: 'free' }) as any;
    expect(JSON.stringify(embed)).toContain(VERSION);
    expect(JSON.stringify(embed)).toContain('0f6ee118');
  });

  it('garde les compteurs slash et les migrations inchanges', () => {
    const rappelPayload = {
      name: 'rappel', description: 'Creer, lister ou annuler un rappel personnel borne.',
      options: [{ type: 3, name: 'action', description: 'Action', required: true, choices: [{ name: 'Creer', value: 'creer' }] }],
    };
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
