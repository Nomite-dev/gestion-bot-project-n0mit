import { describe, expect, it, vi } from 'vitest';
import {
  VhPartnerApiError,
  VictorHugoPartnersClient,
  sanitizePartnerProfile,
  type FetchLikeResponse,
} from '../../../packages/victor-hugo-partners/src/index';
import {
  buildPartnersPanel,
  describePartnerError,
  performPartnerFicheUpdate,
  performPartnerRequest,
  performPartnerResync,
  type PartnersPanelRuntime,
} from './partners-command';

const GUILD = '777777777777777777';
const KEY = ['vhp', 'test', 'v244', 'key'].join('_');
const CONFLICT_MESSAGE = 'Groupe Scolaire Victor Hugo demande au moins 100 membres à ses partenaires ; tu en as 0.';

function runtimeOf(over: Partial<PartnersPanelRuntime> = {}): PartnersPanelRuntime {
  const base: PartnersPanelRuntime = {
    configured: true,
    lookup: vi.fn(async (code: string) => ({ ok: true, server: { code, name: 'Partenaire', open: true } })),
    getServer: vi.fn(async () => ({
      ok: true,
      code: 'VH-OWN123',
      server: { code: 'VH-OWN123', name: 'Gaming FR', pub: 'Pub multiligne', invite: 'https://discord.gg/gamingfr', open: true, min_members: 50, members: 0 },
    })),
    putServer: vi.fn(async () => ({ ok: true, code: 'VH-OWN123' })),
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

function fieldsOf(payload: any): Array<{ name?: string; value?: string }> {
  return (payload.embeds[0]!.toJSON().fields ?? []) as Array<{ name?: string; value?: string }>;
}

function componentsOf(payload: any): any[] {
  return payload.components.flatMap((row: any) => (row.toJSON() as any).components ?? []);
}

describe('V2-44 — effectif Discord dans PUT Partenariats et resynchronisation', () => {
  it('normalise member_count en members dans les réponses et les deux alias dans le corps PUT', async () => {
    const sanitized = sanitizePartnerProfile({ code: 'VH-ABC123', member_count: 134 });
    expect(sanitized?.members).toBe(134);
    expect(sanitized?.member_count).toBe(134);

    const calls: Array<{ method?: string; body?: string }> = [];
    const fetchImpl = async (_url: string, init?: { method?: string; body?: string }): Promise<FetchLikeResponse> => {
      calls.push({ method: init?.method, body: init?.body });
      return { ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify({ ok: true, code: 'VH-ABC123', server: { member_count: 134 } }) };
    };
    const client = new VictorHugoPartnersClient({ apiKey: KEY, baseUrl: 'https://api.example.test', fetchImpl });
    const response = await client.putServer(GUILD, { name: 'Gaming FR', member_count: 134 });
    expect(JSON.parse(String(calls[0]!.body))).toEqual({ name: 'Gaming FR', members: 134, member_count: 134 });
    expect(response.server?.members).toBe(134);
  });

  it('auto-init 404 envoie les 134 membres dans members et member_count', async () => {
    const putServer = vi.fn(async () => ({ ok: true, code: 'VH-NEW123', server: { code: 'VH-NEW123', name: 'Gaming FR', open: true, min_members: 0 } }));
    const runtime = runtimeOf({
      getServer: vi.fn(async () => { throw new VhPartnerApiError('Fiche absente', 404, 'not_found'); }),
      putServer,
    });
    await buildPartnersPanel(runtime, { guildId: GUILD, guildName: 'Gaming FR', guildMemberCount: 134, args: [], memberCanManage: true });
    expect(putServer).toHaveBeenCalledWith(GUILD, { name: 'Gaming FR', open: true, min_members: 0, members: 134, member_count: 134 });
  });

  it('Modifier ma fiche conserve les cinq champs et renvoie 134 membres', async () => {
    const putServer = vi.fn(async () => ({ ok: true, code: 'VH-OWN123' }));
    const result = await performPartnerFicheUpdate(runtimeOf({ putServer }), GUILD, {
      name: 'Gaming FR',
      pub: 'Tournois',
      invite: 'https://discord.gg/gamingfr',
      open: 'oui',
      min_members: '100',
    }, 134);
    expect(result.ok).toBe(true);
    expect(putServer).toHaveBeenCalledWith(GUILD, {
      name: 'Gaming FR',
      pub: 'Tournois',
      invite: 'https://discord.gg/gamingfr',
      open: true,
      min_members: 100,
      members: 134,
      member_count: 134,
    });
  });

  it('ne transmet jamais un effectif nul ou absent lors de la modification', async () => {
    const putServer = vi.fn(async (_guildId: string, _profile: unknown) => ({ ok: true, code: 'VH-OWN123' }));
    await performPartnerFicheUpdate(runtimeOf({ putServer }), GUILD, { name: 'Gaming FR', open: 'oui', pub: '', invite: '', min_members: '' }, 0);
    const sent = putServer.mock.calls[0]![1] as Record<string, unknown>;
    expect(sent['members']).toBeUndefined();
    expect(sent['member_count']).toBeUndefined();
  });

  it('resynchronise une fiche à 0 vers 134 sans perdre pub, invitation, ouverture ni seuil', async () => {
    const putServer = vi.fn(async () => ({ ok: true, code: 'VH-OWN123' }));
    const result = await performPartnerResync(runtimeOf({ putServer }), { guildId: GUILD, guildName: 'Gaming FR', guildMemberCount: 134 });
    expect(result).toMatchObject({ ok: true, changed: true });
    expect(result.message).toContain('134 membres');
    expect(putServer).toHaveBeenCalledWith(GUILD, {
      name: 'Gaming FR',
      pub: 'Pub multiligne',
      invite: 'https://discord.gg/gamingfr',
      open: true,
      min_members: 50,
      members: 134,
      member_count: 134,
    });
  });

  it('Actualiser ne refait aucun PUT quand la fiche API est déjà à 134', async () => {
    const putServer = vi.fn(async () => ({ ok: true }));
    const runtime = runtimeOf({
      getServer: vi.fn(async () => ({ ok: true, code: 'VH-OWN123', server: { code: 'VH-OWN123', name: 'Gaming FR', members: 134 } })),
      putServer,
    });
    const result = await performPartnerResync(runtime, { guildId: GUILD, guildName: 'Gaming FR', guildMemberCount: 134, onlyIfStale: true });
    expect(result).toMatchObject({ ok: true, changed: false });
    expect(putServer).not.toHaveBeenCalled();
  });

  it('resynchronise aussi une fiche absente en la créant avec 134 membres', async () => {
    const putServer = vi.fn(async () => ({ ok: true, code: 'VH-NEW123', server: { code: 'VH-NEW123', name: 'Gaming FR' } }));
    const runtime = runtimeOf({
      getServer: vi.fn(async () => { throw new VhPartnerApiError('Fiche absente', 404, 'not_found'); }),
      putServer,
    });
    const result = await performPartnerResync(runtime, { guildId: GUILD, guildName: 'Gaming FR', guildMemberCount: 134 });
    expect(result.ok).toBe(true);
    expect(putServer).toHaveBeenCalledWith(GUILD, { name: 'Gaming FR', open: true, min_members: 0, members: 134, member_count: 134 });
  });

  it('enrichit le 409 avec le seuil, le détail API, Discord et l’action de resynchronisation', () => {
    const error = new VhPartnerApiError(CONFLICT_MESSAGE, 409, 'conflict', null, { required_members: 100, members: 0 });
    const message = describePartnerError(error, { guildMemberCount: 134 });
    expect(message).toContain('Partenariat refusé (409)');
    expect(message).toContain('seuil requis : 100 membres');
    expect(message).toContain('Détail API : 0 membre / Discord : 134 membres');
    expect(message).toContain('Synchroniser ma fiche');
    expect(message).not.toContain(KEY);
  });

  it('la demande de partenariat en 409 renvoie resync=true avec le détail API', async () => {
    const runtime = runtimeOf({
      propose: vi.fn(async () => { throw new VhPartnerApiError(CONFLICT_MESSAGE, 409, 'conflict'); }),
    });
    const result = await performPartnerRequest(runtime, GUILD, 'VH-ABC123', 'User#0001', 134);
    expect(result.ok).toBe(false);
    expect(result.resync).toBe(true);
    expect(result.message).toContain('Détail API : 0 membre / Discord : 134 membres');
  });

  it('le panneau affiche l’écart 0 / 134 et le bouton court Synchroniser ma fiche', async () => {
    const payload = await buildPartnersPanel(runtimeOf(), { guildId: GUILD, args: [], memberCanManage: true, guildMemberCount: 134 });
    const fields = fieldsOf(payload);
    expect(fields.find((field) => field.name === 'Membres (API)')?.value).toBe('0');
    expect(fields.find((field) => field.name === 'Effectif Discord')?.value).toBe('134');
    expect(fields.find((field) => field.name === 'Resynchronisation')?.value).toContain('Synchroniser ma fiche');
    const components = componentsOf(payload);
    const sync = components.find((component) => component.custom_id === 'partenariat:resync');
    expect(sync?.label).toBe('Synchroniser ma fiche');
    expect(String(sync?.label).length).toBeLessThanOrEqual(22);
    expect(payload.components.length).toBeLessThanOrEqual(5);
  });

  it('le panneau n’affiche pas le bouton quand API et Discord concordent à 134', async () => {
    const runtime = runtimeOf({
      getServer: vi.fn(async () => ({ ok: true, code: 'VH-OWN123', server: { code: 'VH-OWN123', name: 'Gaming FR', members: 134 } })),
    });
    const payload = await buildPartnersPanel(runtime, { guildId: GUILD, args: [], memberCanManage: true, guildMemberCount: 134 });
    const components = componentsOf(payload);
    expect(components.some((component) => component.custom_id === 'partenariat:resync')).toBe(false);
    expect(fieldsOf(payload).find((field) => field.name === 'Resynchronisation')).toBeUndefined();
  });
});
