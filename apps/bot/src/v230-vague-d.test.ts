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
import {
  MODERATION_PANEL_COMMANDS,
  MOD_OWNER_PANEL_COMMANDS,
  OWNER_PANEL_COMMANDS,
  buildModerationOwnerPanel,
  isModerationPanelCommand,
  isModOwnerPanelCommand,
  isOwnerPanelCommand,
  maskLicenceTokens,
  type ModOwnerPanelCommand,
  type ModOwnerPanelSpecLike,
} from './moderation-owner-panels';
import { containsThirdPartySchool } from './panel-kit';
import { buildPartnersLinksPanel, buildPartnersPanel, type PartnersPanelRuntime } from './partners-command';
import { OPS_PANEL_COMMANDS } from './tickets-automod-panels';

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

describe('V2-30 — Vague D Modération et Owner sur panel-kit', () => {
  it('déclare les cinq commandes sur le socle structuré sans modifier le registre', () => {
    expect([...MODERATION_PANEL_COMMANDS]).toEqual(['sanctions-recentes', 'avertissements']);
    expect([...OWNER_PANEL_COMMANDS]).toEqual(['licence-info', 'licence-verifier', 'sauvegarde']);
    expect([...MOD_OWNER_PANEL_COMMANDS]).toEqual([...MODERATION_PANEL_COMMANDS, ...OWNER_PANEL_COMMANDS]);
    expect([...STRUCTURED_PANEL_COMMANDS]).toEqual([
      ...ADMIN_CARD_COMMANDS,
      'licence',
      'prefixe',
      ...OPS_PANEL_COMMANDS,
      ...MOD_OWNER_PANEL_COMMANDS,
    ]);
    for (const name of MOD_OWNER_PANEL_COMMANDS) {
      expect(isStructuredPanelCommand(name)).toBe(true);
      expect(isModOwnerPanelCommand(name)).toBe(true);
      expect(REGISTRY.get(name)?.name).toBe(name);
    }
    expect(isModerationPanelCommand('sanctions-recentes')).toBe(true);
    expect(isModerationPanelCommand('avertissements')).toBe(true);
    expect(isModerationPanelCommand('sauvegarde')).toBe(false);
    expect(isOwnerPanelCommand('licence-info')).toBe(true);
    expect(isOwnerPanelCommand('licence-verifier')).toBe(true);
    expect(isOwnerPanelCommand('sauvegarde')).toBe(true);
    expect(isOwnerPanelCommand('avertissements')).toBe(false);
    expect(REGISTRY.all()).toHaveLength(414);
    expect(REGISTRY.duplicates).toEqual([]);
    expect(REGISTRY.aliasConflicts).toEqual([]);
    for (const name of ['ping', 'de', 'config', 'partenariat', 'licence', 'prefixe']) {
      expect(isModOwnerPanelCommand(name)).toBe(false);
    }
  });

  it('migre sanctions-recentes en champs réels avec bouton d’actualisation', () => {
    const payload = buildStructuredPanel('sanctions-recentes', {
      title: 'Sanctions récentes',
      description: 'Dernières sanctions enregistrées sur ce serveur.',
      fields: [
        { name: 'Total', value: '2', inline: true },
        { name: 'Sanction 1', value: 'warn · <@u1>\nRappel au règlement', inline: false },
        { name: 'Sanction 2', value: 'mute · <@u2>\nGroupe Scolaire Victor Hugo', inline: false },
      ],
      footer: '15 dernières sanctions maximum',
    }, opts);
    const embed = embedOf(payload);
    const fields = embed.fields ?? [];
    const raw = rawOf(payload);
    expect(String(embed.title)).toBe('🛡️ Sanctions récentes');
    expect(embed.color).toBe(embedCharterColor('moderation'));
    expect(fields.find((field: any) => field.name === 'Total')?.value).toBe('2');
    expect(fields.find((field: any) => field.name === 'Sanction 1')?.value).toContain('warn');
    expect(fields.find((field: any) => field.name === 'Sanction 2')?.value).toContain('Serveur communautaire');
    expect(raw).not.toMatch(/Victor Hugo|Groupe Scolaire/i);
    expect(containsThirdPartySchool(raw)).toBe(false);
    expect(idsOf(payload)).toContain('admin:refresh:sanctions-recentes');
    expect(urlsOf(payload)).toContain(opts.panelUrl);
    expectShort(labelsOf(payload));
  });

  it('migre avertissements en dossier structuré sans bouton d’actualisation cassé', () => {
    const payload = buildStructuredPanel('avertissements', {
      title: 'Historique de alice#0001',
      description: 'Sanctions enregistrées pour ce membre.',
      fields: [
        { name: 'Total', value: '2', inline: true },
        { name: 'Sanction 1', value: 'warn · 20/12/2026\nRaison réelle', inline: false },
        { name: 'Sanction 2', value: 'mute · 19/12/2026', inline: false },
      ],
      footer: '15 dernières sanctions maximum',
    }, opts);
    const embed = embedOf(payload);
    expect(String(embed.title)).toBe('🛡️ Historique de alice#0001');
    expect(embed.color).toBe(embedCharterColor('moderation'));
    expect((embed.fields ?? []).find((field: any) => field.name === 'Total')?.value).toBe('2');
    expect((embed.fields ?? []).find((field: any) => field.name === 'Sanction 1')?.value).toContain('warn');
    expect(idsOf(payload)).toContain('admin:refresh:sanctions-recentes');
    expect(idsOf(payload)).not.toContain('admin:refresh:avertissements');
    expect(labelsOf(payload)).toContain('Sanctions récentes');
    expect(urlsOf(payload)).toContain(opts.panelUrl);
    expectShort(labelsOf(payload));
  });

  it('migre licence-info avec masquage strict dans tous les textes', () => {
    const full = 'NT-AAAA-BBBB-CCCC-DDDD';
    const masked = 'NT-••••-••••-••••-DDDD';
    expect(maskLicenceTokens(full)).toBe(masked);
    const payload = buildStructuredPanel('licence-info', {
      title: 'Licence ' + full,
      description: 'Clé brute : ' + full,
      fields: [
        { name: 'Clé masquée', value: full, inline: false },
        { name: 'Plan', value: 'monthly', inline: true },
        { name: 'Rappel', value: 'Accès ' + full, inline: false },
      ],
    }, opts);
    const embed = embedOf(payload);
    const raw = rawOf(payload);
    expect(String(embed.title)).toContain('Licence');
    expect(embed.color).toBe(embedCharterColor('owner'));
    expect(raw).toContain(masked);
    expect(raw).not.toContain(full);
    expect(raw).not.toContain('AAAA');
    expect(raw).not.toContain('BBBB');
    expect(raw).not.toContain('CCCC');
    expect(idsOf(payload)).toEqual(expect.arrayContaining(['admin:refresh:licence-info', 'admin:refresh:licence-verifier']));
    expect(urlsOf(payload)).toContain(opts.panelUrl);
    expectShort(labelsOf(payload));
  });

  it('migre licence-verifier en lecture seule avec clé masquée et sans ellipse', () => {
    const full = 'NT-1234-5678-9ABC-DEF0';
    const payload = buildStructuredPanel('licence-verifier', {
      title: 'Vérification de licence',
      description: 'Licence et plan affichés en lecture seule, sans la clé complète.',
      fields: [
        { name: 'Clé masquée', value: full, inline: false },
        { name: 'Plan', value: 'lifetime', inline: true },
        { name: 'Bot', value: 'n0mit', inline: true },
      ],
      footer: 'Vérification en lecture seule · clé masquée',
    }, opts);
    const embed = embedOf(payload);
    const raw = rawOf(payload);
    expect(String(embed.title)).toBe('🔑 Vérification de licence');
    expect(embed.color).toBe(embedCharterColor('owner'));
    expect(raw).toContain('NT-••••-••••-••••-DEF0');
    expect(raw).not.toContain(full);
    expect(raw).not.toContain('5678');
    expect(raw).not.toContain('…');
    expect(idsOf(payload)).toEqual(expect.arrayContaining(['admin:refresh:licence-verifier', 'admin:refresh:licence-info']));
    expectShort(labelsOf(payload));
  });

  it('migre sauvegarde sans bouton d’actualisation à effet de bord', () => {
    const payload = buildStructuredPanel('sauvegarde', {
      title: 'Sauvegarde effectuée',
      description: 'Sauvegarde enregistrée pour ce serveur.',
      fields: [
        { name: 'Configuration', value: 'Enregistrée', inline: true },
        { name: 'Réglages modules', value: '4', inline: true },
        { name: 'Restauration', value: 'Lance ?restaurer.', inline: false },
      ],
      footer: 'Sauvegarde locale du serveur',
    }, opts);
    const embed = embedOf(payload);
    expect(String(embed.title)).toBe('🔑 Sauvegarde effectuée');
    expect(embed.color).toBe(embedCharterColor('owner'));
    expect((embed.fields ?? []).find((field: any) => field.name === 'Configuration')?.value).toBe('Enregistrée');
    expect((embed.fields ?? []).find((field: any) => field.name === 'Réglages modules')?.value).toBe('4');
    expect(idsOf(payload)).not.toContain('admin:refresh:sauvegarde');
    expect(urlsOf(payload)).toContain(opts.panelUrl);
    expect(labelsOf(payload)).toEqual(['Panneau complet']);
    expectShort(labelsOf(payload));

    const denied = buildStructuredPanel('sauvegarde', {
      title: 'Sauvegarde',
      description: 'Permission Gérer le serveur requise.',
    }, opts);
    expect(String(embedOf(denied).title)).toBe('🔑 Sauvegarde');
    expect(rawOf(denied)).toContain('Permission Gérer le serveur requise.');
  });

  it('garde tous les libellés V2-30 courts, sans ellipse et sans marque tierce', () => {
    const samples: Array<[ModOwnerPanelCommand, ModOwnerPanelSpecLike]> = [
      ['sanctions-recentes', { title: 'G.S. Victor Hugo', description: 'test : test', fields: [{ name: 'Note', value: 'Lycée Victor Hugo' }] }],
      ['avertissements', { title: 'Historique de test : test', description: 'Groupe Scolaire Victor Hugo', fields: [{ name: 'Sanction 1', value: 'G.S. Victor Hugo' }] }],
      ['licence-info', { title: 'Licence G.S. Victor Hugo', description: 'test : test', fields: [{ name: 'Plan', value: 'Groupe Scolaire Victor Hugo' }] }],
      ['licence-verifier', { title: 'Vérification', description: 'Lycée Victor Hugo', fields: [{ name: 'Bot', value: 'G.S. Victor Hugo' }] }],
      ['sauvegarde', { title: 'Sauvegarde G.S. Victor Hugo', description: 'test : test', fields: [{ name: 'Configuration', value: 'Lycée Victor Hugo' }] }],
    ];
    for (const [name, spec] of samples) {
      const payload = buildStructuredPanel(name, spec, opts);
      const raw = rawOf(payload);
      expect(raw).toContain('Serveur communautaire');
      expect(raw).not.toMatch(/Victor Hugo|G\.S\.|Groupe Scolaire|Lycée|test\s*:\s*test/i);
      expect(containsThirdPartySchool(raw)).toBe(false);
      expect(raw).not.toContain('…');
      expectShort(labelsOf(payload));
    }
    const direct = buildModerationOwnerPanel('licence-info', {
      title: 'G.S. Victor Hugo',
      description: 'test : test',
      fields: [{ name: 'Note', value: 'Groupe Scolaire Victor Hugo' }],
    }, opts);
    expect(rawOf(direct)).not.toMatch(/Victor Hugo|G\.S\.|Groupe Scolaire|test\s*:\s*test/i);
    expect(containsThirdPartySchool(rawOf(direct))).toBe(false);
  });

  it('masque strictement une clé de licence dans toutes les cartes V2-30', () => {
    const full = 'NT-DEAD-BEEF-CAFE-1234';
    for (const name of MOD_OWNER_PANEL_COMMANDS) {
      const payload = buildStructuredPanel(name, {
        title: 'Rapport ' + full,
        description: 'Valeur brute ' + full,
        fields: [{ name: 'Détail', value: 'Clé ' + full, inline: false }],
        footer: 'Source ' + full,
      }, opts);
      const raw = rawOf(payload);
      expect(raw).toContain('NT-••••-••••-••••-1234');
      expect(raw).not.toContain(full);
      expect(raw).not.toContain('DEAD');
      expect(raw).not.toContain('BEEF');
      expect(raw).not.toContain('CAFE');
    }
  });

  it('non-régression school-rp : quota gratuit, premium et marque blanche', () => {
    expect(isRpExtension('school-rp')).toBe(true);
    expect(isRpExtension('school-rp-2')).toBe(true);
    expect(rpQuota('free', ['school-rp'])).toEqual({ premium: false, limit: 1, used: 1, remaining: 0, enforced: true });
    expect(canActivateRpExtension('free', ['school-rp'], 'school-rp-2')).toBe(false);
    expect(canActivateRpExtension('monthly', ['school-rp'], 'school-rp-2')).toBe(true);
    const payload = buildModerationOwnerPanel('sanctions-recentes', {
      title: 'Sanctions récentes',
      fields: [{ name: 'Établissement', value: 'Groupe Scolaire Victor Hugo' }],
    }, opts);
    const raw = rawOf(payload);
    expect(raw).toContain('Serveur communautaire');
    expect(raw).not.toMatch(/Victor Hugo|Groupe Scolaire/i);
    expect(containsThirdPartySchool(raw)).toBe(false);
  });

  it('non-régression licences : normalisation, masquage et révélation filtrée', () => {
    const full = 'NT-AAAA-BBBB-CCCC-DDDD';
    expect(normaliseLicenceKey(' nt-aaaa-bbbb-cccc-dddd ')).toBe(full);
    expect(normaliseLicenceKey('invalide')).toBeNull();
    const masked = maskLicenceKey(full);
    expect(masked).toBe('NT-••••-••••-••••-DDDD');
    expect(masked).not.toContain('BBBB');
    const payload = buildStructuredPanel('licence-info', {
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
