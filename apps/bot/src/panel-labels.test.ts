import { describe, expect, it } from 'vitest';
import { CONFIG_RUBRICS, buildConfig, type ConfigState } from './config-ui';
import { buildHelp } from './help';
import { buildPartnersLinksPanel, buildPartnersPanel, type PartnersPanelRuntime } from './partners-command';
import { buildAdminPanel, buildModPanel } from './admin-panels';

const state: ConfigState = {
  prefix: '?', botName: 'n0mit GestionBot -Ext', plan: 'free', licence: 'NT-••••', licenceSince: '20/12/2026',
  automod: false, welcomeChannelId: null, welcomeText: null, logChannelId: null, autoRoleId: null, ticketCategoryId: null,
  tickets: 0, giveaways: 0, levels: 0, modules: { accueil: true, journal: true, niveaux: true, tickets: true },
  automodRules: { invites: false, links: false, mentions: 4, words: [], exemptRoles: [] },
  antiraid: { enabled: false, joinsPerMinute: 5 },
  logFlags: { messages: true, members: true, salons: true, moderation: true },
  xp: { min: 15, max: 25 },
};

const runtime: PartnersPanelRuntime = {
  configured: true,
  lookup: async (code: string) => ({ ok: true, server: { code, name: 'Serveur Test', members: 120, online: 34, open: true } }),
  getServer: async () => ({ ok: true, code: 'VH-ABC123' }),
  propose: async () => ({ ok: true }),
  listLinks: async () => ({ ok: true, links: [] }),
  status: () => ({ configured: true, running: true, connected: true, keyMasked: 'vhp_••••••••', pendingRequests: 0, activeLinks: 0, requests: [], links: [] }),
};

function labelsOf(payload: { components: Array<{ toJSON: () => any }> }): string[] {
  const labels: string[] = [];
  for (const row of payload.components) {
    for (const component of row.toJSON().components ?? []) {
      if (typeof component.label === 'string') labels.push(component.label);
      if (typeof component.placeholder === 'string') labels.push(component.placeholder);
      for (const option of component.options ?? []) if (typeof option.label === 'string') labels.push(option.label);
    }
  }
  return labels;
}

function expectShort(labels: string[], maxLength = 22) {
  expect(labels.length).toBeGreaterThan(0);
  for (const label of labels) {
    expect(label.length, label).toBeLessThanOrEqual(maxLength);
    expect(label, label).not.toMatch(/…|\.\.\./);
  }
}

describe('V2-27 — libellés de boutons et sélecteurs courts et stables', () => {
  it('garde tous les menus et boutons d aide sous 22 caractères sans ellipse', () => {
    const ctx = { prefix: '?', plan: 'free', licence: 'NT-TEST', member: null, enabledCategories: new Set(['Outils', 'Jeux', 'Moderation', 'Tickets', 'Administration', 'Activite', 'Automod', 'Tirages', 'Membres', 'Serveur', 'Accueil', 'Owner']) };
    const payloads = [buildHelp(ctx), buildHelp(ctx, 'secondaire')];
    for (const name of ['Moderation', 'Administration', 'Membres', 'Serveur', 'Accueil', 'Automod', 'Tickets', 'Tirages', 'Activite', 'Outils', 'Jeux', 'Owner']) payloads.push(buildHelp(ctx, name));
    for (const payload of payloads) expectShort(labelsOf(payload));
  });

  it('garde le panneau partenariat sans Dem... ni Voir les ...', async () => {
    const withCode = await buildPartnersPanel(runtime, { guildId: 'g1', args: ['VH-8HHWMJ'], memberCanManage: true });
    const withoutCode = await buildPartnersPanel(runtime, { guildId: 'g1', args: [], memberCanManage: false });
    const staffPanel = await buildPartnersPanel(runtime, { guildId: 'g1', args: [], memberCanManage: true });
    const links = await buildPartnersLinksPanel(runtime, 'g1');
    for (const payload of [withCode, withoutCode, staffPanel, links]) {
      const labels = labelsOf(payload);
      expectShort(labels, 23);
      expect(labels.some((label) => label.startsWith('Dem...') || label.startsWith('Voir les'))).toBe(false);
    }
    expect(labelsOf(withCode)).toContain('Demander un partenariat');
    expect(labelsOf(withCode)).toContain('Demandes & partenaires');
    expect(labelsOf(staffPanel)).toContain('Rappeler le code');
  });

  it('couvre les boutons et sélecteurs de configuration et des cartes admin', () => {
    const configs = CONFIG_RUBRICS.map((r) => buildConfig(state, r.id));
    for (const payload of configs) expectShort(labelsOf(payload));
    const panels = [
      buildAdminPanel('setup', { title: 'Setup', description: 'Étapes', fields: [{ name: 'Étapes', value: '4' }] }, { prefix: '!', panelUrl: 'https://example.test/bot/b1' }),
      buildModPanel(),
    ];
    for (const payload of panels) expectShort(labelsOf(payload));
  });
});
