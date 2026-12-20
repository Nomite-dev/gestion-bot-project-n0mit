import { describe, expect, it, vi } from 'vitest';
import { MemoryPartnerCursorStore, VhPartnerApiError } from '../../../packages/victor-hugo-partners/src/index';
import { buildModPanel, buildRoleMenuPanel } from './admin-panels';
import { REGISTRY } from './commands';
import { buildHelp } from './help';
import {
  buildCachedPartnerEditModal,
  buildPartnersPanel,
  clearPartnerProfileCache,
  type PartnersPanelRuntime,
} from './partners-command';
import {
  ackPartnerPanelUpdate,
  isPartnerSettingsSelectInteraction,
  isPartnerSettingsSelectId,
} from './partners-interactions';
import { buildOpsPanel } from './tickets-automod-panels';
import { createVictorHugoPartnersRuntime, type PartnersClientLike } from './partners-vh-runtime';

const GUILD = '555555555555555555';
const KEY = ['vhp', 'v232', 'secret', 'key'].join('_');

function runtimeOf(over: Partial<PartnersPanelRuntime> = {}): PartnersPanelRuntime {
  const base: PartnersPanelRuntime = {
    configured: true,
    lookup: vi.fn(async (code: string) => ({ ok: true, server: { code, name: 'Serveur partenaire' } })),
    getServer: vi.fn(async () => ({ ok: true, code: 'VH-ABC123', server: { code: 'VH-ABC123' } })),
    putServer: vi.fn(async () => ({ ok: true, code: 'VH-ABC123' })),
    propose: vi.fn(async () => ({ ok: true })),
    listLinks: vi.fn(async () => ({ ok: true, links: [] })),
    status: vi.fn(() => ({
      configured: true,
      running: true,
      connected: true,
      keyMasked: 'vhp_••••••••',
      pendingRequests: 0,
      activeLinks: 0,
      requests: [],
      links: [],
    })),
  };
  return { ...base, ...over };
}

function fakeClient(over: Partial<PartnersClientLike> = {}): PartnersClientLike {
  return {
    putServer: vi.fn(async () => ({ ok: true })),
    getServer: vi.fn(async () => ({ ok: true })),
    deleteServer: vi.fn(async () => ({ ok: true })),
    lookup: vi.fn(async () => ({ ok: true })),
    createRequest: vi.fn(async () => ({ ok: true })),
    acceptRequest: vi.fn(async () => ({ ok: true })),
    refuseRequest: vi.fn(async () => ({ ok: true })),
    cancelRequest: vi.fn(async () => ({ ok: true })),
    endLink: vi.fn(async () => ({ ok: true })),
    listLinks: vi.fn(async () => ({ ok: true, links: [] })),
    getLink: vi.fn(async () => ({ ok: true })),
    getEvents: vi.fn(async () => ({ ok: true, last_id: 0, events: [] })),
    ...over,
  };
}

describe('V2-32 — acquittement Partenariats et clôture', () => {
  it('reconnaît les ChannelSelectMenu et StringSelectMenu du panneau, pas le menu action', () => {
    const channel = {
      customId: 'partenariat:salon:annonces',
      isChannelSelectMenu: () => true,
      isStringSelectMenu: () => false,
    };
    const mention = {
      customId: 'partenariat:mention',
      isChannelSelectMenu: () => false,
      isStringSelectMenu: () => true,
    };
    const action = {
      customId: 'partenariat:action',
      isChannelSelectMenu: () => false,
      isStringSelectMenu: () => true,
    };
    expect(isPartnerSettingsSelectId('partenariat:salon:staff')).toBe(true);
    expect(isPartnerSettingsSelectId('partenariat:action')).toBe(false);
    expect(isPartnerSettingsSelectInteraction(channel)).toBe(true);
    expect(isPartnerSettingsSelectInteraction(mention)).toBe(true);
    expect(isPartnerSettingsSelectInteraction(action)).toBe(false);
  });

  it('diff immédiatement avant le traitement puis met à jour le panneau', async () => {
    const calls: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const interaction = {
      deferUpdate: async () => { calls.push('deferUpdate'); await gate; },
      editReply: async (payload: any) => { calls.push('editReply'); return payload; },
      followUp: async () => { calls.push('followUp'); },
    };
    const pending = ackPartnerPanelUpdate(interaction, async () => {
      calls.push('build');
      return { embeds: [] };
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toEqual(['deferUpdate']);
    release();
    const result = await pending;
    expect(result).toEqual({ embeds: [] });
    expect(calls).toEqual(['deferUpdate', 'build', 'editReply']);
  });

  it('gère une erreur sans exposer de rouge ni rejeter la promesse', async () => {
    const followUps: any[] = [];
    const errors: unknown[] = [];
    const interaction = {
      deferUpdate: async () => undefined,
      editReply: async () => undefined,
      followUp: async (payload: any) => { followUps.push(payload); },
    };
    const result = await ackPartnerPanelUpdate(
      interaction,
      async () => { throw new Error('boom'); },
      { errorNotice: 'Réglages non enregistrés.', onError: (error) => errors.push(error) },
    );
    expect(result).toBeNull();
    expect(errors).toHaveLength(1);
    expect(followUps).toEqual([{ content: 'Réglages non enregistrés.', ephemeral: true }]);
  });

  it('ouvre le modal avec la fiche en cache sans second appel API', async () => {
    clearPartnerProfileCache();
    const getServer = vi.fn(async () => ({
      ok: true,
      code: 'VH-ABC123',
      server: {
        code: 'VH-ABC123',
        name: 'Gaming FR',
        pub: 'Viens @everyone',
        invite: 'https://discord.gg/gamingfr',
        open: false,
        min_members: 42,
        apiKey: KEY,
      } as any,
    }));
    const runtime = runtimeOf({ getServer });
    await buildPartnersPanel(runtime, { guildId: GUILD, guildName: 'Fallback', args: [], memberCanManage: true });
    expect(getServer).toHaveBeenCalledTimes(1);
    const prepared = buildCachedPartnerEditModal(runtime, GUILD, 'Fallback');
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    expect(getServer).toHaveBeenCalledTimes(1);
    const json = prepared.modal.toJSON();
    const inputs = ((json.components ?? []) as any[]).map((row) => row.components[0]);
    expect(inputs.map((input) => input.value)).toEqual(['Gaming FR', 'Viens @\u200beveryone', 'https://discord.gg/gamingfr', 'non', '42']);
    expect(JSON.stringify(json)).not.toContain(KEY);
  });

  it('ouvre le modal immédiatement avec le nom du serveur si aucune fiche n est en cache', () => {
    clearPartnerProfileCache();
    const prepared = buildCachedPartnerEditModal(runtimeOf(), GUILD, 'Mon Serveur');
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    const json = prepared.modal.toJSON();
    const inputs = ((json.components ?? []) as any[]).map((row) => row.components[0]);
    expect(inputs[0].value).toBe('Mon Serveur');
  });

  it('masque VH_PARTNER_KEY dans les erreurs du runtime', async () => {
    const client = fakeClient({
      getServer: vi.fn(async () => {
        throw new VhPartnerApiError('Erreur ' + KEY + ' Authorization: Bearer ' + KEY, 500, 'server_error');
      }),
    });
    const runtime = createVictorHugoPartnersRuntime({ client, store: new MemoryPartnerCursorStore() });
    await expect(runtime.getServer(GUILD)).rejects.toThrow();
    const status = runtime.status();
    expect(status.lastError).toContain('vhp_••••••••');
    expect(status.lastError).toContain('Bearer [masqué]');
    expect(status.lastError).not.toContain(KEY);
  });

  it('garde les commandes clés coexistantes dans le registre et des panneaux cohérents', () => {
    const commands = REGISTRY.all();
    const names = commands.map((command) => command.name);
    for (const key of ['aide', 'modpanel', 'rolemenu', 'ticket', 'automod-etat']) {
      expect(names).toContain(key);
    }
    const help = buildHelp({
      prefix: '?',
      plan: 'premium',
      licence: 'ACTIVE',
      member: null,
      enabledCategories: new Set(commands.map((command) => command.category)),
    });
    expect(JSON.stringify(help.embeds[0]!.toJSON())).toContain("Centre d'aide");

    const mod = buildModPanel();
    const modJson = JSON.stringify(mod.embeds[0]!.toJSON()) + JSON.stringify(mod.components);
    expect(modJson).toContain('Modération rapide');
    expect(modJson).toContain('Choisir un membre');

    const roles = buildRoleMenuPanel([{ id: '123456789012345678', name: 'Membre' }]);
    expect(roles).not.toBeNull();
    expect(JSON.stringify(roles!.embeds[0]!.toJSON()) + JSON.stringify(roles!.components)).toContain('Choisir un rôle');

    const ticket = buildOpsPanel('ticket', { title: 'Ticket', description: 'Demande d’assistance du serveur.' });
    const ticketJson = JSON.stringify(ticket.embeds[0]!.toJSON());
    expect(ticketJson).toContain('Ticket');
    expect(ticketJson).toContain('n0mit GestionBot -Ext');

    const automod = buildOpsPanel('automod-etat', {
      title: 'État de l’automod',
      description: 'Règles de modération automatique appliquées au serveur.',
    });
    const automodJson = JSON.stringify(automod.embeds[0]!.toJSON()) + JSON.stringify(automod.components);
    expect(automodJson).toContain('État de l’automod');
    expect(automodJson).toContain('Actualiser');
  });
});
