import { describe, expect, it, vi } from 'vitest';
import { CATEGORIES } from './registry';
import { CONFIG_RUBRICS, buildConfig, type ConfigState } from './config-ui';
import { buildHelp } from './help';
import { STRUCTURED_PANEL_COMMANDS, buildModPanel, buildRoleMenuPanel, buildStructuredPanel } from './admin-panels';
import { buildPartnersLinksPanel, buildPartnersPanel, type PartnersPanelRuntime } from './partners-command';
import { auditInteractionPayload, resolveInteractionRoute } from './interaction-coherence';
import { buttonRow, createPanelCard, customIdsOf, duplicateCustomIds, panelPayload } from './panel-kit';
import { bootFailureLog, isInvalidDiscordTokenError } from './boot-errors';
import { VictorHugoPartnersClient, type FetchLikeResponse } from '../../../packages/victor-hugo-partners/src/index';

const GUILD = '333333333333333333';

const state: ConfigState = {
  prefix: '?',
  botName: 'n0mit GestionBot -Ext',
  plan: 'free',
  licence: 'NT-••••',
  licenceSince: '21/12/2026',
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
  automodRules: { invites: true, links: false, mentions: 4, words: [], exemptRoles: [] },
  antiraid: { enabled: false, joinsPerMinute: 8 },
  logFlags: { messages: true, members: true, salons: true, moderation: true },
  xp: { min: 5, max: 15 },
};

function partnerRuntime(): PartnersPanelRuntime {
  return {
    configured: true,
    lookup: vi.fn(async (code: string) => ({ ok: true, server: { code, name: 'Partenaire', open: true } })),
    getServer: vi.fn(async () => ({ ok: true, code: 'VH-OWN123', server: { code: 'VH-OWN123', name: 'Serveur' } })),
    putServer: vi.fn(async () => ({ ok: true, code: 'VH-OWN123' })),
    propose: vi.fn(async () => ({ ok: true })),
    listLinks: vi.fn(async () => ({ ok: true, links: [{ id: 42, status: 'active', peer: { name: 'Allié' } }] })),
    accept: vi.fn(async () => ({ ok: true })),
    refuse: vi.fn(async () => ({ ok: true })),
    endLink: vi.fn(async () => ({ ok: true })),
    status: () => ({
      configured: true,
      running: true,
      connected: true,
      keyMasked: 'vhp_••••••••',
      pendingRequests: 1,
      activeLinks: 1,
      requests: [{ id: 7, status: 'pending', peer: { name: 'Candidat' } }],
      links: [{ id: 42, status: 'active', peer: { name: 'Allié' } }],
    }),
  };
}

function collectPayloads() {
  const payloads: Array<{ components: any[] }> = [];
  for (const rubric of CONFIG_RUBRICS) payloads.push(buildConfig(state, rubric.id));
  const member = { permissions: { has: () => true } } as any;
  const helpCtx = { prefix: '?', plan: 'free', licence: 'NT-••••', member, enabledCategories: new Set(CATEGORIES.map((c) => c.name)) };
  payloads.push(buildHelp(helpCtx));
  payloads.push(buildHelp(helpCtx, 'Outils', 0));
  payloads.push(buildHelp(helpCtx, 'Outils~conv', 0));
  payloads.push(buildModPanel());
  const roles = buildRoleMenuPanel([{ id: '444444444444444444', name: 'Membre' }]);
  if (roles) payloads.push(roles);
  for (const name of STRUCTURED_PANEL_COMMANDS) {
    payloads.push(buildStructuredPanel(name, { title: name, description: 'État de contrôle', fields: [{ name: 'Détail', value: 'OK' }] }, { prefix: '?', panelUrl: 'https://example.test/bot/1' }));
  }
  const runtime = partnerRuntime();
  payloads.push(buildPartnersPanel(runtime, { guildId: GUILD, args: [], memberCanManage: true, settings: null }) as any);
  payloads.push(buildPartnersPanel(runtime, { guildId: GUILD, args: ['VH-8HHWMJ'], memberCanManage: true, settings: null }) as any);
  return { payloads, runtime };
}

describe('V2-40 — audit intégral des interactions', () => {
  it('résout chaque famille de custom_id vers son handler et rejette les inconnus', () => {
    expect(resolveInteractionRoute('button', 'aide:home')?.handler).toBe('help-router:home');
    expect(resolveInteractionRoute('button', 'aide:nav:Outils:0:next')?.handler).toBe('help-router:nav');
    expect(resolveInteractionRoute('string', 'partenariat:mention')?.handler).toBe('partners:mention');
    expect(resolveInteractionRoute('channel', 'cfg:ch:log')?.handler).toBe('config:log-channel');
    expect(resolveInteractionRoute('role', 'cfg:role:auto')?.handler).toBe('config:autorole');
    expect(resolveInteractionRoute('modal', 'partenariat:fiche')?.handler).toBe('partners:edit-modal');
    expect(resolveInteractionRoute('button', 'inconnu:test')).toBeNull();
    expect(resolveInteractionRoute('button', '')).toBeNull();
    expect(resolveInteractionRoute('button', 'x'.repeat(101))).toBeNull();
  });

  it('garantit zéro doublon et zéro composant orphelin sur tous les panneaux émis', async () => {
    const { payloads, runtime } = collectPayloads();
    payloads.push((await buildPartnersLinksPanel(runtime, GUILD)) as any);
    const ids: string[] = [];
    for (const payload of payloads) {
      const report = auditInteractionPayload(payload.components ?? []);
      expect(report.duplicates).toEqual([]);
      expect(report.unhandled).toEqual([]);
      ids.push(...customIdsOf(payload.components ?? []));
    }
    expect(ids).not.toContain('partenariat:action');
    expect(ids).not.toContain('cfg:refresh');
    expect(ids).toContain('aide:nav:Outils~conv:1:next');
    expect(ids).toContain('partenariat:accepter:7');
    expect(ids).toContain('partenariat:rompre:42');
  });

  it('filet central panel-kit : supprime les collisions de custom_id avant Discord', () => {
    const card = createPanelCard({ title: 'Test', description: 'Doublons' });
    const rows = [
      buttonRow([{ id: 'x:1', label: 'Premier' }, { id: 'x:2', label: 'Deuxième' }]),
      buttonRow([{ id: 'x:1', label: 'Doublon' }, { id: 'x:3', label: 'Troisième' }]),
      buttonRow([{ id: 'x:1', label: 'Encore' }]),
    ];
    const payload = panelPayload(card, rows);
    expect(duplicateCustomIds(payload.components)).toEqual([]);
    expect(customIdsOf(payload.components)).toEqual(['x:1', 'x:2', 'x:3']);
  });

  it('classe proprement un jeton Discord invalide sans le confondre avec une panne', () => {
    const invalid = Object.assign(new Error('An invalid token was provided'), { name: 'TokenInvalid' });
    expect(isInvalidDiscordTokenError(invalid)).toBe(true);
    expect(isInvalidDiscordTokenError('DiscordjsError [TokenInvalid]: token')).toBe(true);
    expect(isInvalidDiscordTokenError(new Error('gateway ferme 4014'))).toBe(false);
    expect(bootFailureLog(invalid)).toMatchObject({ level: 'warn', invalidToken: true, message: 'Jeton Discord invalide : bot ignore au demarrage' });
    expect(bootFailureLog(new Error('boom'))).toMatchObject({ level: 'error', invalidToken: false });
  });

  it('accepte une enveloppe API { ok, data } sans casser les types documentés', async () => {
    const key = ['vhp', 'local', 'test', 'key'].join('_');
    const response: FetchLikeResponse = {
      ok: true,
      status: 200,
      headers: { get: () => null },
      async text() {
        return JSON.stringify({ ok: true, data: { code: 'VH-7K3Q9P', server: { code: 'VH-7K3Q9P', name: 'Test' } } });
      },
    };
    const client = new VictorHugoPartnersClient({ apiKey: key, baseUrl: 'https://api.example.test', fetchImpl: async () => response });
    const result = await client.getServer(GUILD);
    expect(result.code).toBe('VH-7K3Q9P');
    expect(result.server?.name).toBe('Test');
  });
});
