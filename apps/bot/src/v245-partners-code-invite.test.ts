import { describe, expect, it, vi } from 'vitest';
import { PermissionFlagsBits } from 'discord.js';
import { VhPartnerApiError } from '../../../packages/victor-hugo-partners/src/index';
import {
  buildPartnersPanel,
  performPartnerActivation,
  performPartnerFicheUpdate,
  performPartnerResync,
  recallPartnerCode,
  type PartnersPanelRuntime,
} from './partners-command';
import {
  createPartnerInvite,
  createPartnerInviteProvider,
  isValidPartnerInviteUrl,
  type PartnerInviteChannelLike,
  type PartnerInviteGuildLike,
} from './partners-invite';

const GUILD = '888888888888888888';
const KEY = ['vhp', 'test', 'v245', 'key'].join('_');
const AUTO_INVITE = 'https://discord.gg/auto123';

type FakeChannel = PartnerInviteChannelLike & { createInvite: ReturnType<typeof vi.fn> };

function runtimeOf(over: Partial<PartnersPanelRuntime> = {}): PartnersPanelRuntime {
  const base: PartnersPanelRuntime = {
    configured: true,
    lookup: vi.fn(async (code: string) => ({ ok: true, server: { code, name: 'Partenaire', open: true } })),
    getServer: vi.fn(async () => ({
      ok: true,
      code: 'VH-OWN123',
      server: { code: 'VH-OWN123', name: 'Gaming FR', pub: 'Pub multiligne', invite: 'https://discord.gg/gamingfr', open: true, min_members: 50, members: 134, member_count: 134 },
    })),
    putServer: vi.fn(async () => ({ ok: true, code: 'VH-OWN123', server: { code: 'VH-OWN123', name: 'Gaming FR' } })),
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

function channelOf(id: string, name: string, opts: { allow?: boolean | 'omit'; fail?: unknown; code?: string } = {}): FakeChannel {
  const createInvite = vi.fn(async () => {
    if (opts.fail !== undefined) throw opts.fail;
    return { code: opts.code ?? 'auto123' };
  });
  const channel: FakeChannel = {
    id,
    name,
    isTextBased: () => true,
    createInvite,
  };
  if (opts.allow !== 'omit') {
    channel.permissionsFor = () => ({
      has: (permission: bigint) => opts.allow !== false && permission === PermissionFlagsBits.CreateInstantInvite,
    });
  }
  return channel;
}

function guildOf(channels: FakeChannel[], opts: { guildAllowed?: boolean; systemChannel?: FakeChannel | null } = {}): PartnerInviteGuildLike {
  const map = new Map<string, FakeChannel>(channels.map((channel) => [channel.id!, channel] as [string, FakeChannel]));
  const guildAllowed = opts.guildAllowed !== false;
  return {
    members: {
      me: {
        permissions: {
          has: (permission: bigint) => guildAllowed && permission === PermissionFlagsBits.CreateInstantInvite,
        },
      },
    },
    channels: {
      cache: {
        values: () => map.values(),
        get: (id: string) => map.get(id) ?? null,
      },
    },
    systemChannel: opts.systemChannel ?? null,
  };
}

function fieldsOf(payload: any): Array<{ name?: string; value?: string }> {
  return (payload.embeds[0]!.toJSON().fields ?? []) as Array<{ name?: string; value?: string }>;
}

function componentsOf(payload: any): any[] {
  return payload.components.flatMap((row: any) => (row.toJSON() as any).components ?? []);
}

describe('V2-45 — code serveur bien visible et invitations Discord automatiques', () => {
  it('crée une invitation permanente dans le salon préféré avec la permission CreateInstantInvite', async () => {
    const preferred = channelOf('222222222222222222', 'annonces');
    const general = channelOf('333333333333333333', 'general');
    const guild = guildOf([general, preferred], { systemChannel: general });
    const result = await createPartnerInvite(guild, { preferredChannelIds: ['222222222222222222'] });
    expect(result).toMatchObject({ ok: true, invite: AUTO_INVITE, channelId: '222222222222222222', channelName: 'annonces' });
    expect(preferred.createInvite).toHaveBeenCalledWith(expect.objectContaining({ maxAge: 0, maxUses: 0, unique: true }));
    expect(general.createInvite).not.toHaveBeenCalled();
    expect(isValidPartnerInviteUrl(AUTO_INVITE)).toBe(true);
  });

  it('refuse proprement sans CreateInstantInvite avec un repli clair', async () => {
    const denied = channelOf('222222222222222222', 'general', { allow: false });
    const result = await createPartnerInvite(guildOf([denied]));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('missing_permission');
    expect(result.message).toContain('Créer une invitation');
    expect(result.message).toContain('Modifier ma fiche');
    expect(denied.createInvite).not.toHaveBeenCalled();
  });

  it('vérifie aussi la permission quand le salon n’expose pas permissionsFor', async () => {
    const channel = channelOf('222222222222222222', 'general', { allow: 'omit' });
    const result = await createPartnerInvite(guildOf([channel], { guildAllowed: false }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('missing_permission');
    expect(channel.createInvite).not.toHaveBeenCalled();
  });

  it('retourne un fallback sans salon texte disponible', async () => {
    const result = await createPartnerInvite(guildOf([]));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('no_channel');
      expect(result.message).toContain('aucun salon texte');
      expect(result.message).toContain('Modifier ma fiche');
    }
  });

  it('masque les secrets et explique un refus Discord lors de la création', async () => {
    const error = Object.assign(new Error('Missing Permissions ' + KEY + ' Bot super-secret-token'), { code: 50013 });
    const failing = channelOf('222222222222222222', 'general', { fail: error });
    const result = await createPartnerInvite(guildOf([failing]));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('discord_error');
    expect(result.message).toContain('refusée par Discord');
    expect(result.message).toContain('Créer une invitation');
    expect(result.message).not.toContain(KEY);
    expect(result.message).not.toContain('super-secret-token');
    expect(result.message).toContain('vhp_••••••••');
  });

  it('auto-init 404 envoie l’invitation générée dans le PUT et l’affiche dans la fiche', async () => {
    const putServer = vi.fn(async (_guildId: string, _profile: unknown) => ({
      ok: true,
      code: 'VH-NEW123',
      server: { code: 'VH-NEW123', name: 'Mon serveur', open: true, min_members: 0 },
    }));
    const runtime = runtimeOf({
      getServer: vi.fn(async () => { throw new VhPartnerApiError('Fiche absente', 404, 'not_found'); }),
      putServer,
    });
    const provider = vi.fn(async () => ({ ok: true as const, invite: AUTO_INVITE, channelId: '222222222222222222', channelName: 'general' }));
    const payload = await buildPartnersPanel(runtime, {
      guildId: GUILD,
      guildName: 'Mon serveur',
      guildMemberCount: 134,
      args: [],
      memberCanManage: true,
      inviteProvider: provider,
    });
    expect(provider).toHaveBeenCalledTimes(1);
    expect(putServer).toHaveBeenCalledWith(GUILD, {
      name: 'Mon serveur',
      open: true,
      min_members: 0,
      invite: AUTO_INVITE,
      members: 134,
      member_count: 134,
    });
    expect(fieldsOf(payload).find((field) => field.name === 'Invitation')?.value).toBe(AUTO_INVITE);
    expect(JSON.stringify(payload.embeds[0]!.toJSON())).not.toContain(KEY);
  });

  it('auto-init 404 reste possible si Discord refuse l’invitation, avec fallback visible', async () => {
    const putServer = vi.fn(async (_guildId: string, _profile: unknown) => ({
      ok: true,
      code: 'VH-NEW123',
      server: { code: 'VH-NEW123', name: 'Mon serveur', open: true, min_members: 0 },
    }));
    const runtime = runtimeOf({
      getServer: vi.fn(async () => { throw new VhPartnerApiError('Fiche absente', 404, 'not_found'); }),
      putServer,
    });
    const provider = vi.fn(async () => ({
      ok: false as const,
      code: 'missing_permission' as const,
      message: 'Invitation automatique impossible : le bot n’a pas la permission « Créer une invitation » (CreateInstantInvite). Ajoute-la dans les paramètres du serveur ou renseigne une invitation dans « Modifier ma fiche ».',
    }));
    const payload = await buildPartnersPanel(runtime, {
      guildId: GUILD,
      guildName: 'Mon serveur',
      guildMemberCount: 134,
      args: [],
      memberCanManage: true,
      inviteProvider: provider,
    });
    const sent = putServer.mock.calls[0]![1] as Record<string, unknown>;
    expect(sent['invite']).toBeUndefined();
    expect(sent['members']).toBe(134);
    const description = String(payload.embeds[0]!.toJSON().description);
    expect(description).toContain('Invitation automatique indisponible');
    expect(description).toContain('CreateInstantInvite');
    expect(JSON.stringify(payload.embeds[0]!.toJSON())).not.toContain(KEY);
  });

  it('Activer ma fiche génère une invitation si elle est vide puis la transmet au PUT', async () => {
    const putServer = vi.fn(async (_guildId: string, _profile: unknown) => ({ ok: true, code: 'VH-NEW123' }));
    const provider = createPartnerInviteProvider(guildOf([channelOf('222222222222222222', 'general')]));
    const result = await performPartnerActivation(runtimeOf({ putServer }), {
      guildId: GUILD,
      guildName: 'Mon serveur',
      guildMemberCount: 134,
      inviteProvider: provider,
    });
    expect(putServer).toHaveBeenCalledWith(GUILD, {
      name: 'Mon serveur',
      open: true,
      min_members: 0,
      invite: AUTO_INVITE,
      members: 134,
      member_count: 134,
    });
    expect(result).toMatchObject({ ok: true, code: 'VH-NEW123', invite: AUTO_INVITE, inviteGenerated: true });
    expect(result.message).toContain('invitation créée automatiquement');
    expect(result.message).not.toContain(KEY);
  });

  it('Activer ma fiche reste clair si l’invitation automatique est refusée', async () => {
    const putServer = vi.fn(async (_guildId: string, _profile: unknown) => ({ ok: true, code: 'VH-NEW123' }));
    const result = await performPartnerActivation(runtimeOf({ putServer }), {
      guildId: GUILD,
      guildName: 'Mon serveur',
      guildMemberCount: 134,
      inviteProvider: async () => ({ ok: false as const, code: 'missing_permission' as const, message: 'Invitation automatique impossible : permission « Créer une invitation » absente.' }),
    });
    expect(result.ok).toBe(true);
    expect(result.message).toContain('Fiche activée');
    expect(result.message).toContain('Créer une invitation');
    const sent = putServer.mock.calls[0]![1] as Record<string, unknown>;
    expect(sent['invite']).toBeUndefined();
    expect(sent['members']).toBe(134);
    expect(result.inviteGenerated).not.toBe(true);
  });

  it('Modifier ma fiche génère l’invitation uniquement quand le champ est vide', async () => {
    const putServer = vi.fn(async (_guildId: string, _profile: unknown) => ({ ok: true, code: 'VH-OWN123' }));
    const generated = vi.fn(async () => ({ ok: true as const, invite: AUTO_INVITE, channelId: '222', channelName: 'general' }));
    const emptyResult = await performPartnerFicheUpdate(runtimeOf({ putServer }), GUILD, {
      name: 'Gaming FR', pub: '', invite: '', open: 'oui', min_members: '',
    }, 134, generated);
    expect(generated).toHaveBeenCalledTimes(1);
    expect(putServer).toHaveBeenLastCalledWith(GUILD, {
      name: 'Gaming FR', pub: null, invite: AUTO_INVITE, open: true, min_members: 0, members: 134, member_count: 134,
    });
    expect(emptyResult).toMatchObject({ ok: true, invite: AUTO_INVITE, inviteGenerated: true });
    expect(emptyResult.message).toContain('invitation créée automatiquement');

    const keptProvider = vi.fn(async () => ({ ok: true as const, invite: AUTO_INVITE, channelId: '222', channelName: 'general' }));
    const existingResult = await performPartnerFicheUpdate(runtimeOf({ putServer }), GUILD, {
      name: 'Gaming FR', pub: 'Tournois', invite: 'https://discord.gg/existing', open: 'oui', min_members: '10',
    }, 134, keptProvider);
    expect(keptProvider).not.toHaveBeenCalled();
    expect(putServer).toHaveBeenLastCalledWith(GUILD, expect.objectContaining({ invite: 'https://discord.gg/existing' }));
    expect(existingResult.inviteGenerated).not.toBe(true);
  });

  it('Resynchroniser une fiche sans invitation en génère une et conserve les autres champs', async () => {
    const putServer = vi.fn(async (_guildId: string, _profile: unknown) => ({ ok: true, code: 'VH-OWN123' }));
    const runtime = runtimeOf({
      getServer: vi.fn(async () => ({
        ok: true,
        code: 'VH-OWN123',
        server: { code: 'VH-OWN123', name: 'Gaming FR', pub: 'Pub multiligne', invite: null, open: true, min_members: 50, members: 0 },
      })),
      putServer,
    });
    const provider = vi.fn(async () => ({ ok: true as const, invite: AUTO_INVITE, channelId: '222', channelName: 'general' }));
    const result = await performPartnerResync(runtime, {
      guildId: GUILD,
      guildName: 'Gaming FR',
      guildMemberCount: 134,
      inviteProvider: provider,
    });
    expect(provider).toHaveBeenCalledTimes(1);
    expect(putServer).toHaveBeenCalledWith(GUILD, {
      name: 'Gaming FR', pub: 'Pub multiligne', invite: AUTO_INVITE, open: true, min_members: 50, members: 134, member_count: 134,
    });
    expect(result).toMatchObject({ ok: true, changed: true, invite: AUTO_INVITE, inviteGenerated: true });
    expect(result.message).toContain('134 membres');
    expect(result.message).toContain('invitation créée automatiquement');
  });

  it('le panneau met le code serveur en évidence et ajoute un bouton court Rappeler le code pour le staff', async () => {
    const payload = await buildPartnersPanel(runtimeOf(), { guildId: GUILD, args: [], memberCanManage: true, guildMemberCount: 134 });
    const embed = payload.embeds[0]!.toJSON();
    const description = String(embed.description);
    expect(description.startsWith('Code de ce serveur : VH-OWN123')).toBe(true);
    expect(description).toContain('Code serveur à partager');
    expect(description).toContain('\x60\x60\x60\nVH-OWN123\n\x60\x60\x60');
    const codeField = fieldsOf(payload).find((field) => field.name === 'Code serveur (à copier)');
    expect(codeField?.value).toContain('\x60VH-OWN123\x60');
    const components = componentsOf(payload);
    const recall = components.find((component) => component.custom_id === 'partenariat:code');
    expect(recall?.label).toBe('Rappeler le code');
    expect(String(recall?.label).length).toBeLessThanOrEqual(22);
    expect(recall?.disabled).not.toBe(true);
    expect(payload.components.length).toBeLessThanOrEqual(5);

    const memberPayload = await buildPartnersPanel(runtimeOf(), { guildId: GUILD, args: [], memberCanManage: false, guildMemberCount: 134 });
    expect(componentsOf(memberPayload).some((component) => component.custom_id === 'partenariat:code')).toBe(false);
  });

  it('Rappeler le code renvoie le code en bloc copiable sans exposer la clé', async () => {
    const recalled = await recallPartnerCode(runtimeOf(), GUILD);
    expect(recalled.ok).toBe(true);
    expect(recalled.code).toBe('VH-OWN123');
    expect(recalled.message).toContain('\x60\x60\x60\nVH-OWN123\n\x60\x60\x60');
    expect(recalled.message).toContain('Appui long');
    expect(recalled.message).not.toContain(KEY);
    const missing = await recallPartnerCode(runtimeOf({
      getServer: vi.fn(async () => { throw new VhPartnerApiError('Fiche absente', 404, 'not_found'); }),
    }), GUILD);
    expect(missing.ok).toBe(false);
    expect(missing.message).toContain('Aucune fiche active');
  });
});
