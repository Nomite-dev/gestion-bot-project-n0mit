import { describe, expect, it } from 'vitest';
import {
  ADMIN_CARD_COMMANDS,
  STRUCTURED_PANEL_COMMANDS,
  buildLicenceRevealPanel,
  buildStructuredPanel,
  isStructuredPanelCommand,
} from './admin-panels';
import { REGISTRY } from './commands';
import { embedCharterColor } from './embed-charter';
import { canActivateRpExtension, isRpExtension, maskLicenceKey, normaliseLicenceKey, rpQuota } from './licence-admin';
import { containsThirdPartySchool } from './panel-kit';
import { buildPartnersLinksPanel, buildPartnersPanel, type PartnersPanelRuntime } from './partners-command';
import {
  AUTOMOD_PANEL_COMMANDS,
  OPS_PANEL_COMMANDS,
  TICKETS_PANEL_COMMANDS,
  buildOpsPanel,
  buildTicketOpenedPanel,
  isAutomodPanelCommand,
  isOpsPanelCommand,
  isTicketsPanelCommand,
  type OpsPanelCommand,
  type OpsPanelSpecLike,
} from './tickets-automod-panels';
import { MOD_OWNER_PANEL_COMMANDS } from './moderation-owner-panels';

type PayloadLike = {
  embeds: Array<{ toJSON: () => any }>;
  components: Array<{ toJSON: () => any }>;
};

const opts = { prefix: '?', panelUrl: 'https://example.test/bot/b1' };

function embedOf(payload: PayloadLike): any {
  return payload.embeds[0]!.toJSON();
}

function rawOf(payload: PayloadLike): string {
  return JSON.stringify({
    embeds: payload.embeds.map((embed) => embed.toJSON()),
    components: payload.components.map((row) => row.toJSON()),
  });
}

function idsOf(payload: PayloadLike): string[] {
  return payload.components
    .flatMap((row) => ((row.toJSON() as any).components ?? []).map((component: any) => String(component.custom_id ?? '')))
    .filter(Boolean);
}

function urlsOf(payload: PayloadLike): string[] {
  return payload.components
    .flatMap((row) => ((row.toJSON() as any).components ?? []).map((component: any) => String(component.url ?? '')))
    .filter(Boolean);
}

function labelsOf(payload: PayloadLike): string[] {
  const labels: string[] = [];
  for (const row of payload.components) {
    for (const component of (row.toJSON() as any).components ?? []) {
      if (typeof component.label === 'string') labels.push(component.label);
      if (typeof component.placeholder === 'string') labels.push(component.placeholder);
      for (const option of component.options ?? []) if (typeof option.label === 'string') labels.push(option.label);
    }
  }
  return labels;
}

function expectShort(labels: string[], requireNonEmpty = true, maxLength = 22): void {
  if (requireNonEmpty) expect(labels.length).toBeGreaterThan(0);
  for (const label of labels) {
    expect(label.length, label).toBeLessThanOrEqual(maxLength);
    expect(label, label).not.toMatch(/…|\.\.\./);
  }
}

const partnerRuntime: PartnersPanelRuntime = {
  configured: true,
  lookup: async (code: string) => ({ ok: true, server: { code, name: 'G.S. Victor Hugo', members: 120, online: 34, open: true } }),
  getServer: async () => ({ ok: true, code: 'VH-8HHWMJ' }),
  propose: async () => ({ ok: true }),
  listLinks: async () => ({ ok: true, links: [] }),
  status: () => ({ configured: true, running: true, connected: true, keyMasked: 'vhp_••••••••', pendingRequests: 0, activeLinks: 0, requests: [], links: [] }),
};

describe('V2-29 — Vague C Tickets et Automod sur panel-kit', () => {
  it('déclare les six commandes sur le socle structuré sans modifier le registre', () => {
    expect([...TICKETS_PANEL_COMMANDS]).toEqual(['ticket', 'tickets-ouverts', 'aide-tickets']);
    expect([...AUTOMOD_PANEL_COMMANDS]).toEqual(['automod', 'automod-etat', 'antiraid-etat']);
    expect([...OPS_PANEL_COMMANDS]).toEqual([...TICKETS_PANEL_COMMANDS, ...AUTOMOD_PANEL_COMMANDS]);
    expect([...STRUCTURED_PANEL_COMMANDS]).toEqual([
      ...ADMIN_CARD_COMMANDS,
      'licence',
      'prefixe',
      ...OPS_PANEL_COMMANDS,
      ...MOD_OWNER_PANEL_COMMANDS,
    ]);
    for (const name of OPS_PANEL_COMMANDS) {
      expect(isStructuredPanelCommand(name)).toBe(true);
      expect(isOpsPanelCommand(name)).toBe(true);
      expect(REGISTRY.get(name)?.name).toBe(name);
    }
    expect(REGISTRY.all()).toHaveLength(415);
    expect(REGISTRY.duplicates).toEqual([]);
    expect(REGISTRY.aliasConflicts).toEqual([]);
    expect(isTicketsPanelCommand('ticket')).toBe(true);
    expect(isAutomodPanelCommand('automod-etat')).toBe(true);
    for (const name of ['ping', 'de', 'config', 'partenariat', 'licence', 'prefixe']) {
      expect(isOpsPanelCommand(name)).toBe(false);
    }
  });

  it('construit le panneau d’ouverture ticket avec sujet réel et garde-fou marque blanche', () => {
    const payload = buildTicketOpenedPanel({ subject: 'Lycée Victor Hugo · test : test', memberTag: 'alice#0001' });
    const embed = embedOf(payload);
    const raw = rawOf(payload);
    expect(String(embed.title)).toBe('🎫 Ticket ouvert');
    expect(embed.color).toBe(embedCharterColor('tickets'));
    const subject = (embed.fields ?? []).find((field: any) => field.name === 'Sujet');
    expect(String(subject?.value)).toContain('Serveur communautaire');
    expect((embed.fields ?? []).some((field: any) => field.name === 'Demandeur' && String(field.value) === 'alice#0001')).toBe(true);
    expect(raw).not.toMatch(/Victor Hugo|Lycée|test\s*:\s*test/i);
    expect(containsThirdPartySchool(raw)).toBe(false);
    expect(idsOf(payload)).toEqual(['ticket:close']);
    const labels = labelsOf(payload);
    expect(labels).toEqual(['Fermer']);
    expectShort(labels);
  });

  it('migre la confirmation ticket sur une carte structurée sans ellipse', () => {
    const payload = buildStructuredPanel('ticket', {
      title: 'Ticket ouvert',
      description: 'Ton salon privé est prêt.',
      fields: [
        { name: 'Salon', value: '<#c1>', inline: true },
        { name: 'Sujet', value: 'G.S. Victor Hugo', inline: false },
      ],
      footer: 'Ferme avec /close',
    }, opts);
    const embed = embedOf(payload);
    expect(String(embed.title)).toBe('🎫 Ticket ouvert');
    expect(embed.color).toBe(embedCharterColor('tickets'));
    expect((embed.fields ?? []).some((field: any) => field.name === 'Sujet' && String(field.value) === 'Serveur communautaire')).toBe(true);
    expect(rawOf(payload)).not.toMatch(/Victor Hugo|G\.S\./i);
    expect(urlsOf(payload)).toContain(opts.panelUrl);
    expectShort(labelsOf(payload));
  });

  it('structure la liste des tickets ouverts en champs réels et filtre les données de test', () => {
    const payload = buildStructuredPanel('tickets-ouverts', {
      title: 'Tickets ouverts',
      description: '2 ticket(s) ouvert(s) sur ce serveur.',
      fields: [
        { name: 'Total', value: '2', inline: true },
        { name: 'Ticket 1', value: '<#c1> · <@u1>\nSujet : G.S. Victor Hugo', inline: false },
        { name: 'Ticket 2', value: '<#c2> · <@u2>\nSujet : test : test', inline: false },
      ],
      footer: '20 derniers tickets maximum',
    }, opts);
    const embed = embedOf(payload);
    const raw = rawOf(payload);
    expect(String(embed.title)).toBe('🎫 Tickets ouverts');
    expect(embed.color).toBe(embedCharterColor('tickets'));
    expect((embed.fields ?? []).map((field: any) => field.name)).toEqual(expect.arrayContaining(['Total', 'Ticket 1', 'Ticket 2']));
    expect(raw).toContain('Serveur communautaire');
    expect(raw).not.toMatch(/Victor Hugo|G\.S\.|test\s*:\s*test/i);
    expect(containsThirdPartySchool(raw)).toBe(false);
    expect(idsOf(payload)).toContain('admin:refresh:tickets-ouverts');
    expect(urlsOf(payload)).toContain(opts.panelUrl);
    expectShort(labelsOf(payload));
  });

  it('migre l’aide Tickets avec commandes courtes et réglages réels', () => {
    const payload = buildStructuredPanel('aide-tickets', {
      title: 'Aide aux tickets',
      description: 'Ouvre, suis et ferme les demandes d’assistance du serveur.',
      fields: [
        { name: 'Ouvrir', value: '?ticket [sujet]', inline: true },
        { name: 'Lister', value: '?tickets-ouverts', inline: true },
        { name: 'Fermer', value: 'Bouton Fermer ou ?close', inline: true },
        { name: 'Réglages', value: '- **categoryId** : Groupe Scolaire Victor Hugo', inline: false },
      ],
      footer: 'Panneau de tickets : bouton d’ouverture, catégorie staff, archive.',
    }, opts);
    const embed = embedOf(payload);
    const raw = rawOf(payload);
    expect(String(embed.title)).toBe('🎫 Aide aux tickets');
    expect(embed.color).toBe(embedCharterColor('tickets'));
    expect(String((embed.fields ?? []).find((field: any) => field.name === 'Ouvrir')?.value)).toBe('?ticket [sujet]');
    expect(raw).toContain('Serveur communautaire');
    expect(raw).not.toMatch(/Victor Hugo|Groupe Scolaire/i);
    expect(containsThirdPartySchool(raw)).toBe(false);
    expect(idsOf(payload)).toContain('admin:refresh:aide-tickets');
    expectShort(labelsOf(payload));
  });

  it('migre le retour de la commande automod avec état réel et accès à l’état', () => {
    const on = buildStructuredPanel('automod', {
      title: 'Automod activé',
      description: 'Les invitations Discord et le spam seront supprimés automatiquement.',
      fields: [
        { name: 'État', value: '🟢 Activé', inline: true },
        { name: 'Filtres', value: 'Invitations et spam', inline: true },
      ],
      footer: 'n0mit GestionBot -Ext · automod',
    }, opts);
    const onEmbed = embedOf(on);
    expect(String(onEmbed.title)).toBe('🤖 Automod activé');
    expect(onEmbed.color).toBe(embedCharterColor('automod'));
    expect((onEmbed.fields ?? []).some((field: any) => field.name === 'État' && String(field.value).includes('Activé'))).toBe(true);
    expect(idsOf(on)).toContain('admin:refresh:automod-etat');
    expect(idsOf(on)).not.toContain('admin:refresh:automod');
    expect(labelsOf(on)).toContain('Voir l’état');
    expectShort(labelsOf(on));

    const off = buildStructuredPanel('automod', {
      title: 'Automod désactivé',
      description: 'Aucune suppression automatique.',
      fields: [{ name: 'État', value: '🔴 Désactivé', inline: true }],
    }, opts);
    expect(String(embedOf(off).title)).toBe('🤖 Automod désactivé');
    expect((embedOf(off).fields ?? []).some((field: any) => field.name === 'État' && String(field.value).includes('Désactivé'))).toBe(true);
  });

  it('migre automod-etat en carte de règles avec statut global et seuils', () => {
    const payload = buildStructuredPanel('automod-etat', {
      title: 'État de l’automod',
      description: 'La modération automatique est active sur ce serveur.',
      fields: [
        { name: 'État', value: '🟢 Activé', inline: true },
        { name: 'Invitations', value: '🔴 Bloquées', inline: true },
        { name: 'Liens externes', value: '🟢 Autorisés', inline: true },
        { name: 'Seuil mentions', value: '6', inline: true },
        { name: 'Mots bloqués', value: '2', inline: true },
        { name: 'Rôles exemptés', value: '1', inline: true },
      ],
      footer: 'Active ou coupe avec ?automod oui/non.',
    }, opts);
    const embed = embedOf(payload);
    expect(String(embed.title)).toBe('🤖 État de l’automod');
    expect(embed.color).toBe(embedCharterColor('automod'));
    const fields = embed.fields ?? [];
    expect(fields).toHaveLength(6);
    expect(fields.find((field: any) => field.name === 'Invitations')?.value).toContain('Bloquées');
    expect(fields.find((field: any) => field.name === 'Seuil mentions')?.value).toBe('6');
    expect(fields.find((field: any) => field.name === 'Mots bloqués')?.value).toBe('2');
    expect(rawOf(payload)).not.toMatch(/Victor Hugo|G\.S\./i);
    expect(idsOf(payload)).toEqual(expect.arrayContaining(['admin:refresh:automod-etat']));
    expectShort(labelsOf(payload));
  });

  it('migre antiraid-etat en carte réelle active ou inactive', () => {
    const payload = buildStructuredPanel('antiraid-etat', {
      title: 'Antiraid',
      description: 'La protection antiraid est active sur ce serveur.',
      fields: [
        { name: 'Protection', value: '🟢 Active', inline: true },
        { name: 'Seuil', value: '8 arrivées/min', inline: true },
        { name: 'Réglage', value: 'Active avec ?antiraid-activer.', inline: false },
      ],
      footer: 'n0mit GestionBot -Ext · antiraid',
    }, opts);
    const embed = embedOf(payload);
    expect(String(embed.title)).toBe('🤖 Antiraid');
    expect(embed.color).toBe(embedCharterColor('automod'));
    expect((embed.fields ?? []).find((field: any) => field.name === 'Protection')?.value).toContain('Active');
    expect((embed.fields ?? []).find((field: any) => field.name === 'Seuil')?.value).toBe('8 arrivées/min');
    expect(idsOf(payload)).toContain('admin:refresh:antiraid-etat');
    expectShort(labelsOf(payload));

    const inactive = buildStructuredPanel('antiraid-etat', {
      title: 'Antiraid',
      description: 'La protection antiraid est inactive sur ce serveur.',
      fields: [
        { name: 'Protection', value: '🔴 Inactive', inline: true },
        { name: 'Seuil', value: '8 arrivées/min', inline: true },
      ],
    }, opts);
    expect((embedOf(inactive).fields ?? []).find((field: any) => field.name === 'Protection')?.value).toContain('Inactive');
  });

  it('garde tous les libellés Vague C courts et sans troncature', () => {
    const samples: Array<[OpsPanelCommand, OpsPanelSpecLike]> = [
      ['ticket', { title: 'Ticket ouvert', description: 'Ton salon privé est prêt.', fields: [{ name: 'Salon', value: '<#c1>' }] }],
      ['tickets-ouverts', { title: 'Tickets ouverts', description: 'Aucun ticket ouvert.', fields: [{ name: 'Total', value: '0' }] }],
      ['aide-tickets', { title: 'Aide aux tickets', description: 'Aide réelle.', fields: [{ name: 'Ouvrir', value: '?ticket' }] }],
      ['automod', { title: 'Automod activé', description: 'Actif.', fields: [{ name: 'État', value: '🟢 Activé' }] }],
      ['automod-etat', { title: 'État de l’automod', description: 'Actif.', fields: [{ name: 'État', value: '🟢 Activé' }] }],
      ['antiraid-etat', { title: 'Antiraid', description: 'Active.', fields: [{ name: 'Protection', value: '🟢 Active' }] }],
    ];
    for (const [name, spec] of samples) {
      const payload = buildStructuredPanel(name, spec, opts);
      expectShort(labelsOf(payload));
      expect(rawOf(payload)).not.toContain('…');
    }
    const direct = buildOpsPanel('aide-tickets', {
      title: 'G.S. Victor Hugo',
      description: 'test : test',
      fields: [{ name: 'Note', value: 'Groupe Scolaire Victor Hugo' }],
    });
    const directRaw = rawOf(direct);
    expect(directRaw).toContain('Serveur communautaire');
    expect(directRaw).not.toMatch(/Victor Hugo|G\.S\.|Groupe Scolaire|test\s*:\s*test/i);
    expect(containsThirdPartySchool(directRaw)).toBe(false);
  });

  it('non-régression school-rp : quota gratuit, premium et marque blanche', () => {
    expect(isRpExtension('school-rp')).toBe(true);
    expect(isRpExtension('school-rp-2')).toBe(true);
    expect(rpQuota('free', ['school-rp'])).toEqual({ premium: false, limit: 1, used: 1, remaining: 0, enforced: true });
    expect(canActivateRpExtension('free', ['school-rp'], 'school-rp-2')).toBe(false);
    expect(canActivateRpExtension('monthly', ['school-rp'], 'school-rp-2')).toBe(true);
    const payload = buildOpsPanel('aide-tickets', {
      title: 'Aide aux tickets',
      fields: [{ name: 'Réglages', value: 'Établissement : Groupe Scolaire Victor Hugo' }],
    });
    const raw = rawOf(payload);
    expect(raw).toContain('Serveur communautaire');
    expect(raw).not.toMatch(/Victor Hugo|Groupe Scolaire/i);
    expect(containsThirdPartySchool(raw)).toBe(false);
  });

  it('non-régression licences : clé masquée dans le panneau et révélation filtrée', () => {
    const full = 'NT-AAAA-BBBB-CCCC-DDDD';
    expect(normaliseLicenceKey(' nt-aaaa-bbbb-cccc-dddd ')).toBe(full);
    expect(normaliseLicenceKey('invalide')).toBeNull();
    const masked = maskLicenceKey(full);
    expect(masked).toBe('NT-••••-••••-••••-DDDD');
    expect(masked).not.toContain('BBBB');
    const payload = buildStructuredPanel('licence', {
      title: 'Licence',
      fields: [{ name: 'Clé masquée', value: masked, inline: false }],
    }, opts);
    const raw = rawOf(payload);
    expect(raw).toContain(masked);
    expect(raw).not.toContain(full);
    expect(raw).not.toContain('BBBB');
    const reveal = buildLicenceRevealPanel('G.S. Victor Hugo', full, 'monthly', 'ACTIVE');
    const revealRaw = rawOf(reveal);
    expect(revealRaw).toContain(full);
    expect(revealRaw).toContain('Serveur communautaire');
    expect(revealRaw).not.toMatch(/Victor Hugo|G\.S\./i);
  });

  it('non-régression partenariats : panneau et liens protégés, libellés courts', async () => {
    const payload = await buildPartnersPanel(partnerRuntime, { guildId: 'g1', args: ['VH-8HHWMJ'], memberCanManage: true });
    const raw = rawOf(payload);
    expect(raw).toContain('Partenariats inter-serveurs');
    expect(raw).toContain('Serveur communautaire');
    expect(raw).not.toMatch(/Victor Hugo|G\.S\./i);
    expect(containsThirdPartySchool(raw)).toBe(false);
    const labels = labelsOf(payload);
    expect(labels).toContain('Demander un partenariat');
    expectShort(labels, true, 23);
    const links = await buildPartnersLinksPanel(partnerRuntime, 'g1');
    expect(rawOf(links)).not.toMatch(/Victor Hugo|G\.S\./i);
    expectShort(labelsOf(links), false, 23);
  });
});
