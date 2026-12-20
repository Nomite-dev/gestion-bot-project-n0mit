import { describe, expect, it } from 'vitest';
import { REGISTRY } from './commands';
import {
  ADMIN_CARD_COMMANDS,
  STRUCTURED_PANEL_COMMANDS,
  buildAdminPanel,
  buildLicenceBlockPanel,
  buildLicenceRevealPanel,
  buildModPanel,
  buildRoleMenuPanel,
  buildStructuredPanel,
  isAdminCardCommand,
  isStructuredPanelCommand,
  modActionRow,
} from './admin-panels';
import { MOD_OWNER_PANEL_COMMANDS } from './moderation-owner-panels';

const opts = { prefix: '!', panelUrl: 'https://example.test/bot/b1' };

function idsOf(payload: { components: Array<{ toJSON: () => any }> }): string[] {
  return payload.components.flatMap((row) => (row.toJSON().components ?? []).map((c: any) => String(c.custom_id ?? '')));
}

describe('V2-26 — panneaux critiques sur panel-kit', () => {
  it('déclare les cinq cartes admin/owner et laisse Outils et Jeux sur le rendu léger', () => {
    expect([...ADMIN_CARD_COMMANDS]).toEqual(['setup', 'maintenance', 'permissions-recommandees', 'diagnostic-serveur', 'etat-modules']);
    expect([...STRUCTURED_PANEL_COMMANDS]).toEqual([
      ...ADMIN_CARD_COMMANDS,
      'licence',
      'prefixe',
      'ticket',
      'tickets-ouverts',
      'aide-tickets',
      'automod',
      'automod-etat',
      'antiraid-etat',
      ...MOD_OWNER_PANEL_COMMANDS,
    ]);
    expect(isAdminCardCommand('setup')).toBe(true);
    expect(isStructuredPanelCommand('licence')).toBe(true);
    expect(isStructuredPanelCommand('prefixe')).toBe(true);
    for (const name of ['ping', 'de', 'pileouface', 'blague', 'aide', 'config', 'partenariat']) {
      expect(isStructuredPanelCommand(name)).toBe(false);
    }
    const light = REGISTRY.all().filter((cmd) => cmd.category === 'Outils' || cmd.category === 'Jeux');
    expect(light.length).toBeGreaterThan(0);
    expect(light.filter((cmd) => isStructuredPanelCommand(cmd.name)).map((cmd) => cmd.name)).toEqual([]);
  });

  it('construit une carte setup structurée avec boutons d’action et lien panneau', () => {
    const payload = buildAdminPanel('setup', {
      title: 'Setup',
      description: 'Étapes de configuration',
      fields: [{ name: 'Étapes', value: '4 étapes', inline: false }],
    }, opts);
    const embed = payload.embeds[0]!.toJSON();
    expect(String(embed.title)).toContain('Configuration du serveur');
    expect((embed.fields ?? []).some((f) => f.name === 'Étapes' && String(f.value) === '4 étapes')).toBe(true);
    const ids = idsOf(payload);
    expect(ids).toEqual(expect.arrayContaining(['admin:refresh:setup', 'admin:refresh:diagnostic-serveur', 'admin:refresh:permissions-recommandees', 'cfg:btn:prefix']));
    const urls = payload.components.flatMap((row) => (row.toJSON().components ?? []).map((c: any) => String(c.url ?? '')));
    expect(urls).toContain('https://example.test/bot/b1');
  });

  it('transforme le diagnostic et l’état des modules en champs structurés sans marque tierce', () => {
    const diag = buildAdminPanel('diagnostic-serveur', {
      title: 'Diagnostic',
      description: '✅ Gérer les rôles\n❌ Salon de journal\n✅ Expulser',
    }, opts);
    const fields = diag.embeds[0]!.toJSON().fields ?? [];
    expect(fields.map((f) => f.name)).toEqual(expect.arrayContaining(['Gérer les rôles', 'Salon de journal', 'Expulser']));
    expect(String(fields.find((f) => f.name === 'Salon de journal')?.value)).toContain('❌');

    const modules = buildAdminPanel('etat-modules', {
      title: 'Modules',
      description: '🟢 accueil\n🔴 tickets\nNote G.S. Victor Hugo',
    }, opts);
    const raw = JSON.stringify(modules.embeds[0]!.toJSON());
    expect(raw).toContain('accueil');
    expect(raw).toContain('Coupé');
    expect(raw).toContain('Serveur communautaire');
    expect(raw).not.toMatch(/Victor Hugo|G\.S\./i);
    expect(idsOf(modules)).toEqual(expect.arrayContaining(['admin:refresh:etat-modules', 'admin:refresh:diagnostic-serveur']));
  });

  it('migre licence et préfixe avec cartes structurées et actions', () => {
    const licence = buildStructuredPanel('licence', {
      title: 'Licence',
      fields: [{ name: 'Clé masquée', value: 'NT-••••••••', inline: false }],
    }, opts);
    const licenceRaw = JSON.stringify(licence.embeds[0]!.toJSON());
    expect(licenceRaw).toContain('Licence du bot');
    expect(licenceRaw).toContain('NT-••••••••');
    expect(idsOf(licence)).toContain('admin:refresh:licence');

    const prefixe = buildStructuredPanel('prefixe', {
      title: 'Préfixe',
      description: 'Nouveau préfixe : ?',
      fields: [{ name: 'Astuce', value: 'Les commandes slash restent disponibles.' }],
    }, opts);
    const prefixRaw = JSON.stringify(prefixe.embeds[0]!.toJSON());
    expect(prefixRaw).toContain('Préfixe des commandes');
    expect(prefixRaw).toContain('?');
    expect(idsOf(prefixe)).toContain('cfg:btn:prefix');
  });

  it('construit les cartes licence bloquée et licence complète en message privé', () => {
    const block = buildLicenceBlockPanel({ state: 'EXPIRED', message: 'Licence expirée', reason: 'Paiement' });
    const blockRaw = JSON.stringify(block.embeds[0]!.toJSON());
    expect(blockRaw).toContain('Licence EXPIRED');
    expect(blockRaw).toContain('Paiement');

    const reveal = buildLicenceRevealPanel('G.S. Victor Hugo', 'NT-DEMO-0000', 'pro', 'ACTIVE');
    const revealRaw = JSON.stringify(reveal.embeds[0]!.toJSON());
    expect(revealRaw).toContain('NT-DEMO-0000');
    expect(revealRaw).toContain('Serveur communautaire');
    expect(revealRaw).not.toMatch(/Victor Hugo|G\.S\./i);
  });

  it('migre modpanel sur panel-kit avec sélecteur utilisateur et boutons groupés', () => {
    const payload = buildModPanel();
    const embed = payload.embeds[0]!.toJSON();
    expect(String(embed.title)).toContain('Modération rapide');
    const component = (payload.components[0]!.toJSON() as any).components[0];
    expect(component.custom_id).toBe('mod:target');
    expect(component.type).toBe(5);
    expect(component.max_values).toBe(1);
    const row = modActionRow('u1').toJSON() as any;
    expect(row.components.map((c: any) => c.custom_id)).toEqual(['mod:act:ban:u1', 'mod:act:kick:u1', 'mod:act:timeout:u1', 'mod:act:warn:u1']);
  });

  it('migre rolemenu sur panel-kit avec descriptions, plafond et filtre test : test', () => {
    const payload = buildRoleMenuPanel([
      { id: 'r1', name: 'Rôle A' },
      { id: 'r2', name: 'test : test' },
      { id: 'r3', name: 'G.S. Victor Hugo' },
    ]);
    expect(payload).not.toBeNull();
    const menu = (payload!.components[0]!.toJSON() as any).components[0];
    expect(menu.custom_id).toBe('rr:pick');
    expect(menu.options).toHaveLength(2);
    expect(menu.options.every((o: any) => typeof o.description === 'string' && o.description.length > 0)).toBe(true);
    const raw = JSON.stringify(menu.options);
    expect(raw).toContain('Serveur communautaire');
    expect(raw).not.toMatch(/Victor Hugo|G\.S\./i);
    expect(buildRoleMenuPanel([{ id: 'r2', name: 'test : test' }])).toBeNull();
  });
});
