import { describe, expect, it } from 'vitest';
import { embedCharterColor } from './embed-charter';
import {
  buttonRows,
  containsThirdPartySchool,
  createPanelCard,
  createSelectMenu,
  isPlaceholderTestData,
  paginate,
  paginationButtons,
  panelPayload,
  whitelabelText,
} from './panel-kit';
import { CONFIG_RUBRICS, buildConfig, type ConfigState } from './config-ui';
import { buildHelp } from './help';
import { buildPartnersPanel, type PartnersPanelRuntime } from './partners-command';

const state: ConfigState = {
  prefix: '?',
  botName: 'n0mit GestionBot -Ext',
  plan: 'free',
  licence: 'NT-••••',
  licenceSince: '20/12/2026',
  automod: false,
  welcomeChannelId: null,
  welcomeText: null,
  logChannelId: null,
  autoRoleId: null,
  ticketCategoryId: null,
  tickets: 0,
  giveaways: 0,
  levels: 0,
  modules: { accueil: true, journal: true, niveaux: true, tickets: true },
  automodRules: { invites: false, links: false, mentions: 4, words: [], exemptRoles: [] },
  antiraid: { enabled: false, joinsPerMinute: 5 },
  logFlags: { messages: true, members: true, salons: true, moderation: true },
  xp: { min: 15, max: 25 },
};

function runtimeWithName(name: string): PartnersPanelRuntime {
  return {
    configured: true,
    lookup: async (code: string) => ({ ok: true, server: { code, name, members: 120, online: 34, open: true } }),
    getServer: async () => ({ ok: true, code: 'VH-ABC123' }),
    propose: async () => ({ ok: true }),
    listLinks: async () => ({ ok: true, links: [] }),
    status: () => ({ configured: true, running: true, connected: true, keyMasked: 'vhp_••••••••', pendingRequests: 0, activeLinks: 0, requests: [], links: [] }),
  };
}

describe('V2-25 — socle de panneaux Discord interactifs', () => {
  it('construit une carte structurée et applique le garde-fou marque blanche', () => {
    const card = createPanelCard({
      title: 'Partenariats',
      domain: 'accueil',
      description: 'Partenariat avec G.S. Victor Hugo et École Test.',
      fields: [{ name: 'École tierce', value: 'Groupe Scolaire Victor Hugo', inline: true }],
      footer: 'G.S. Victor Hugo · test',
    });
    expect(card.title).toBe('👋 Partenariats');
    expect(card.color).toBe(embedCharterColor('accueil'));
    expect(containsThirdPartySchool(card.title + card.description + JSON.stringify(card.fields) + card.footer)).toBe(false);
    expect(card.description).toContain('Serveur communautaire');
    expect(JSON.stringify(card)).not.toMatch(/Victor Hugo|G\.S\./i);
    expect(containsThirdPartySchool('G.S. Victor Hugo')).toBe(true);
    expect(whitelabelText('Partenariat avec Victor Hugo')).toBe('Partenariat avec Serveur communautaire');
    expect(whitelabelText('Connecteur Test : test actif')).toBe('Connecteur actif');
    expect(panelPayload(card).embeds[0]!.toJSON().title).toBe('👋 Partenariats');
  });

  it('génère des sélecteurs avec descriptions, plafonne à 25 et retire les données test : test', () => {
    expect(isPlaceholderTestData('Test : test')).toBe(true);
    const options = [
      { value: 'apercu', label: 'Aperçu', description: 'Vue générale', emoji: '🏠', default: true },
      { value: 'test', label: 'Test : test', description: 'Test : test' },
      ...Array.from({ length: 30 }, (_, i) => ({ value: 'opt-' + i, label: 'Option ' + i, description: 'Description ' + i })),
    ];
    const json = createSelectMenu({ id: 'demo:menu', placeholder: 'Choisir', options }).toJSON() as any;
    expect(json.custom_id).toBe('demo:menu');
    expect(json.options).toHaveLength(25);
    expect(json.options[0]).toMatchObject({ value: 'apercu', label: 'Aperçu', description: 'Vue générale', default: true });
    expect(json.options.some((o: any) => o.value === 'test')).toBe(false);
  });

  it('groupe les boutons par lignes de cinq et applique les styles', () => {
    const rows = buttonRows(Array.from({ length: 7 }, (_, i) => ({ id: 'btn:' + i, label: 'Action ' + i, style: i === 0 ? ('primary' as const) : ('secondary' as const) })));
    expect(rows).toHaveLength(2);
    const first = rows[0]!.toJSON().components as any[];
    const second = rows[1]!.toJSON().components as any[];
    expect(first).toHaveLength(5);
    expect(second).toHaveLength(2);
    expect(first[0].style).toBe(1);
    expect(first[1].style).toBe(2);
  });

  it('pagine une liste et expose les boutons Précédent/Suivant/Page x/y', () => {
    const page = paginate([1, 2, 3, 4, 5], 1, 2);
    expect(page).toMatchObject({ page: 1, pages: 3, items: [3, 4], total: 5, hasPrev: true, hasNext: true });
    const buttons = paginationButtons(page, (n) => 'aide:nav:Outils:' + n);
    expect(buttons.map((b) => b.id)).toEqual([
      'aide:nav:Outils:0:first',
      'aide:nav:Outils:0:prev',
      'aide:nav:Outils:1:page',
      'aide:nav:Outils:2:next',
      'aide:nav:Outils:2:last',
    ]);
    expect(new Set(buttons.map((b) => b.id)).size).toBe(buttons.length);
    expect(buttons[1]!.disabled).toBe(false);
    expect(buttons[2]!.label).toBe('Page 2/3');
    expect(buttons[2]!.disabled).toBe(true);
    const firstPage = paginate([1, 2, 3, 4, 5], -4, 2);
    expect(firstPage.page).toBe(0);
    expect(paginationButtons(firstPage, (n) => 'p:' + n)[0]!.disabled).toBe(true);
  });

  it('branche le hub de config sur les cartes et sélecteurs partagés', () => {
    const payload = buildConfig(state, 'apercu');
    const embed = payload.embeds[0]!.toJSON();
    expect(embed.title).toContain('Vue d’ensemble');
    expect(embed.color).toBe(embedCharterColor('administration'));
    const menuRow = payload.components.find((row) => (row.toJSON() as any).components[0]?.custom_id === 'cfg:rubric')!;
    const menu = (menuRow.toJSON() as any).components[0];
    expect(menu.type).toBe(3);
    expect(menu.options).toHaveLength(CONFIG_RUBRICS.length);
    expect(menu.options.every((o: any) => typeof o.description === 'string' && o.description.length > 0)).toBe(true);
    expect(menu.options.find((o: any) => o.value === 'apercu').default).toBe(true);
    const dirty = buildConfig({ ...state, botName: 'G.S. Victor Hugo' }, 'apercu');
    expect(JSON.stringify(dirty.embeds[0]!.toJSON())).not.toMatch(/Victor Hugo|G\.S\./i);
  });

  it('branche l’aide sur la pagination réelle et les sélecteurs à descriptions', () => {
    const ctx = {
      prefix: '?',
      plan: 'free',
      licence: 'NT-TEST',
      member: null,
      enabledCategories: new Set(['Outils', 'Jeux', 'Moderation', 'Tickets', 'Administration', 'Activite', 'Automod', 'Tirages', 'Membres', 'Serveur', 'Accueil', 'Owner']),
    };
    const p0 = buildHelp(ctx, 'secondaire', 0);
    const p1 = buildHelp(ctx, 'secondaire', 1);
    const title0 = String(p0.embeds[0]!.toJSON().title);
    const title1 = String(p1.embeds[0]!.toJSON().title);
    expect(title0).toContain('Autres commandes');
    expect(title0).toContain('page 1/');
    expect(title1).toContain('page 2/');
    expect(p0.embeds[0]!.toJSON().description).not.toBe(p1.embeds[0]!.toJSON().description);
    const ids = p0.components.flatMap((row) => (row.toJSON() as any).components.map((c: any) => c.custom_id));
    expect(ids.some((id) => String(id).startsWith('aide:nav:secondaire:0:'))).toBe(true);
    expect(ids.some((id) => String(id).startsWith('aide:nav:secondaire:1:'))).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
    const catMenu = p0.components.map((row) => (row.toJSON() as any).components[0]).find((c) => c?.custom_id === 'aide:cat');
    expect(catMenu.options.some((o: any) => typeof o.description === 'string' && o.description.length > 0)).toBe(true);
    const home = buildHelp(ctx);
    const homeMenu = home.components.map((row) => (row.toJSON() as any).components[0]).find((c) => c?.custom_id === 'aide:cat');
    expect(homeMenu.options.some((o: any) => typeof o.description === 'string' && o.description.length > 0)).toBe(true);
  });

  it('applique le garde-fou au panneau partenariat sans fuite d’école tierce', async () => {
    const payload = await buildPartnersPanel(runtimeWithName('G.S. Victor Hugo'), { guildId: 'g1', args: ['VH-8HHWMJ'], memberCanManage: true });
    const raw = JSON.stringify(payload.embeds[0]!.toJSON());
    expect(raw).toContain('Partenariats inter-serveurs');
    expect(raw).not.toMatch(/Victor Hugo|G\.S\./i);
    expect(raw).toContain('Serveur communautaire');
  });
});
