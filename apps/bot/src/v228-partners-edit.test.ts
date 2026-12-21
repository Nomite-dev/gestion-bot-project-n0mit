import { describe, expect, it, vi } from 'vitest';
import {
  MemoryPartnerCursorStore,
  VhPartnerApiError,
  VictorHugoPartnersClient,
  type FetchLikeResponse,
} from '../../../packages/victor-hugo-partners/src/index';
import {
  NEUTRAL_PARTNER_PREVIEW,
  buildPartnersPanel,
  describePartnerError,
  parsePartnerFicheForm,
  performPartnerFicheUpdate,
  preparePartnerEditModal,
  type PartnersPanelRuntime,
  type PartnersRuntimeStatusLike,
} from './partners-command';
import { createVictorHugoPartnersRuntime, type PartnersClientLike } from './partners-vh-runtime';

const GUILD = '444444444444444444';
const KEY = ['vhp', 'test', 'v228', 'key'].join('_');

type PanelLike = { embeds: Array<{ toJSON: () => any }> };

function statusOf(over: Partial<PartnersRuntimeStatusLike> = {}): PartnersRuntimeStatusLike {
  return {
    configured: true,
    running: true,
    connected: true,
    keyMasked: 'vhp_••••••••',
    pendingRequests: 1,
    activeLinks: 2,
    requests: [],
    links: [],
    ...over,
  };
}

function runtimeOf(over: Partial<PartnersPanelRuntime> = {}): PartnersPanelRuntime {
  const base: PartnersPanelRuntime = {
    configured: true,
    lookup: vi.fn(async (code: string) => ({ ok: true, server: { code, name: 'Serveur partenaire', members: 120, online: 34, open: true } })),
    getServer: vi.fn(async () => ({ ok: true, code: 'VH-ABC123', server: { code: 'VH-ABC123' } })),
    putServer: vi.fn(async () => ({ ok: true, code: 'VH-ABC123' })),
    propose: vi.fn(async () => ({ ok: true })),
    listLinks: vi.fn(async () => ({ ok: true, links: [] })),
    status: vi.fn(() => statusOf()),
  };
  return { ...base, ...over };
}

function fieldValue(payload: PanelLike, name: string): string | undefined {
  const embed = payload.embeds[0]!.toJSON();
  const fields = (embed.fields ?? []) as Array<{ name?: string; value?: string }>;
  return fields.find((field) => field.name === name)?.value;
}

function fakeClient(overrides: Partial<PartnersClientLike> = {}): PartnersClientLike {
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
    ...overrides,
  };
}

describe('V2-28 — édition de fiche partenariat, statut réel et cooldown', () => {
  it('normalise les cinq champs de la fiche et neutralise les mentions de la pub', () => {
    const parsed = parsePartnerFicheForm({
      name: '  Gaming   FR  ',
      pub: 'Venez @everyone et @here',
      invite: 'https://discord.gg/gamingfr',
      open: 'Non',
      min_members: '250',
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value).toEqual({
      name: 'Gaming FR',
      pub: 'Venez @\u200beveryone et @\u200bhere',
      invite: 'https://discord.gg/gamingfr',
      open: false,
      min_members: 250,
    });
    const empty = parsePartnerFicheForm({ name: 'Gaming FR', pub: '', invite: '', open: 'oui', min_members: '' });
    expect(empty).toEqual({ ok: true, value: { name: 'Gaming FR', pub: null, invite: null, open: true, min_members: 0 } });
  });

  it('refuse les champs invalides avec un message clair', () => {
    expect(parsePartnerFicheForm({ name: '', open: 'oui' })).toEqual({ ok: false, message: 'Nom du serveur obligatoire.' });
    const invite = parsePartnerFicheForm({ name: 'Gaming FR', invite: 'https://example.com/x', open: 'oui' });
    expect(invite.ok).toBe(false);
    if (!invite.ok) expect(invite.message).toContain('Invitation Discord invalide');
    const open = parsePartnerFicheForm({ name: 'Gaming FR', open: 'peut-être' });
    expect(open.ok).toBe(false);
    if (!open.ok) expect(open.message).toContain('oui ou non');
    const min = parsePartnerFicheForm({ name: 'Gaming FR', open: 'oui', min_members: '12a' });
    expect(min.ok).toBe(false);
    if (!min.ok) expect(min.message).toContain('Membres minimum');
  });

  it('envoie exactement nom, pub, invitation, ouverture et seuil via putServer', async () => {
    const putServer = vi.fn(async (_guildId: string, _profile: unknown) => ({ ok: true, code: 'VH-ABC123' }));
    const runtime = runtimeOf({ putServer });
    const result = await performPartnerFicheUpdate(runtime, GUILD, {
      name: 'Gaming FR',
      pub: 'Tournois @everyone',
      invite: 'https://discord.gg/gamingfr',
      open: 'oui',
      min_members: '500',
    });
    expect(putServer).toHaveBeenCalledTimes(1);
    expect(putServer).toHaveBeenCalledWith(GUILD, {
      name: 'Gaming FR',
      pub: 'Tournois @\u200beveryone',
      invite: 'https://discord.gg/gamingfr',
      open: true,
      min_members: 500,
    });
    expect(result).toMatchObject({ ok: true, code: 'VH-ABC123' });
    expect(result.message).toBe('Fiche mise à jour · VH-ABC123.');
    const sent = putServer.mock.calls[0]![1] as Record<string, unknown>;
    expect(Object.keys(sent).sort()).toEqual(['invite', 'min_members', 'name', 'open', 'pub']);
    expect(JSON.stringify(sent)).not.toContain(KEY);
  });

  it('refuse proprement sans clé ou sans opération putServer', async () => {
    const off = runtimeOf({ configured: false });
    const refused = await performPartnerFicheUpdate(off, GUILD, { name: 'Gaming FR', open: 'oui' });
    expect(refused.ok).toBe(false);
    expect(refused.message).toContain('VH_PARTNER_KEY');
    const noPut = runtimeOf({ putServer: undefined });
    const missing = await performPartnerFicheUpdate(noPut, GUILD, { name: 'Gaming FR', open: 'oui' });
    expect(missing).toEqual({ ok: false, message: 'Mise à jour de la fiche indisponible.' });
  });

  it('formate un 429 en cooldown clair et masque les secrets des autres erreurs', () => {
    expect(describePartnerError(new VhPartnerApiError('Trop de requêtes', 429, 'rate_limited', 42))).toBe('Cooldown API (429) : réessaie dans 42 s.');
    expect(describePartnerError(new VhPartnerApiError('Trop de requêtes', 429, 'rate_limited', 125))).toBe('Cooldown API (429) : réessaie dans 2 min 5 s.');
    expect(describePartnerError(new VhPartnerApiError('Trop de requêtes', 429, 'rate_limited', null))).toBe('Cooldown API (429) : réessaie dans quelques instants.');
    const leaked = describePartnerError(new VhPartnerApiError('Erreur serveur pour ' + KEY + ' Authorization: Bearer ' + KEY, 500, 'server_error'));
    expect(leaked).toContain('Erreur API (500)');
    expect(leaked).not.toContain(KEY);
    expect(leaked).toContain('vhp_••••••••');
  });

  it('affiche la fiche publiée et le statut API réels sans aperçu générique', async () => {
    const runtime = runtimeOf({
      getServer: vi.fn(async () => ({
        ok: true,
        code: 'VH-ABC123',
        server: {
          code: 'VH-ABC123',
          name: 'Gaming FR',
          pub: 'Tournois @everyone',
          invite: 'https://discord.gg/gamingfr',
          open: false,
          min_members: 250,
        },
      })),
    });
    const payload = await buildPartnersPanel(runtime, { guildId: GUILD, args: [], memberCanManage: true });
    const raw = JSON.stringify(payload.embeds[0]!.toJSON());
    expect(fieldValue(payload, 'Code')).toBe('VH-ABC123');
    expect(fieldValue(payload, 'Fiche')).toBe('Publiée');
    expect(fieldValue(payload, 'Statut')).toContain('API connectée');
    expect(fieldValue(payload, 'Statut')).toContain('vhp_••••••••');
    expect(fieldValue(payload, 'Nom')).toBe('Gaming FR');
    const pub = fieldValue(payload, 'Publicité') ?? '';
    expect(pub).not.toContain('@everyone');
    expect(pub).toContain('@\u200beveryone');
    expect(fieldValue(payload, 'Invitation')).toBe('https://discord.gg/gamingfr');
    expect(fieldValue(payload, 'Ouvert aux demandes')).toBe('Non');
    expect(fieldValue(payload, 'Membres minimum')).toBe('250');
    expect(raw).not.toContain(NEUTRAL_PARTNER_PREVIEW);
    expect(raw).not.toContain('Aperçu neutre');
    const components = payload.components.map((row) => (row.toJSON() as any).components);
    const menu = components.flat().find((component: any) => component.custom_id === 'partenariat:action');
    const editOption = menu.options.find((option: any) => option.value === 'modifier');
    expect(editOption?.label).toBe('Modifier la fiche');
    expect(editOption?.disabled).not.toBe(true);
  });

  it('affiche un cooldown clair sur 429 sans annoncer une fiche non inscrite', async () => {
    const runtime = runtimeOf({
      getServer: vi.fn(async () => {
        throw new VhPartnerApiError('Trop de requêtes pour ' + KEY, 429, 'rate_limited', 42);
      }),
      status: vi.fn(() => statusOf({ connected: false, keyMasked: 'vhp_••••••••' })),
    });
    const payload = await buildPartnersPanel(runtime, { guildId: GUILD, args: [], memberCanManage: true });
    const raw = JSON.stringify(payload.embeds[0]!.toJSON());
    expect(fieldValue(payload, 'Statut')).toBe('Cooldown API (429) : réessaie dans 42 s.');
    expect(fieldValue(payload, 'Code')).toBe('Indisponible');
    expect(fieldValue(payload, 'Fiche')).toBe('Statut réel indisponible.');
    expect(raw).not.toContain('Non inscrit');
    expect(raw).not.toContain('Non publiée');
    expect(raw).not.toContain(KEY);
    expect(raw).not.toContain(NEUTRAL_PARTNER_PREVIEW);
  });

  it('crée automatiquement la fiche sur 404 et affiche le code serveur en tête du panneau', async () => {
    const putServer = vi.fn(async () => ({ ok: true, code: 'VH-NEW123', server: { code: 'VH-NEW123', name: 'Mon serveur', open: true, min_members: 0 } }));
    const runtime = runtimeOf({
      getServer: vi.fn(async () => {
        throw new VhPartnerApiError('Fiche absente', 404, 'not_found');
      }),
      putServer,
    });
    const payload = await buildPartnersPanel(runtime, { guildId: GUILD, guildName: 'Mon serveur', guildMemberCount: 1234, args: [], memberCanManage: true });
    expect(putServer).toHaveBeenCalledTimes(1);
    expect(putServer).toHaveBeenCalledWith(GUILD, { name: 'Mon serveur', members: 1234, open: true, min_members: 0 });
    const embed = payload.embeds[0]!.toJSON();
    expect(String(embed.description)).toContain('Code de ce serveur : VH-NEW123');
    expect(String(embed.description).startsWith('Code de ce serveur : VH-NEW123')).toBe(true);
    expect(fieldValue(payload, 'Code')).toBe('VH-NEW123');
    expect(fieldValue(payload, 'Fiche')).toBe('Créée automatiquement');
    expect(fieldValue(payload, 'Statut')).toContain('API connectée');
    expect(JSON.stringify(embed)).not.toContain('Cooldown API');
    const ids = payload.components.flatMap((row) => ((row.toJSON() as any).components ?? []).map((c: any) => c.custom_id));
    expect(ids).not.toContain('partenariat:activer');
  });

  it('prépare un modal d édition prérempli avec la fiche réelle, sans exposer de clé', async () => {
    const runtime = runtimeOf({
      getServer: vi.fn(async () => ({
        ok: true,
        code: 'VH-ABC123',
        server: {
          code: 'VH-ABC123',
          name: 'Gaming FR',
          pub: 'Viens @everyone',
          invite: 'https://discord.gg/gamingfr',
          open: false,
          min_members: 250,
          apiKey: KEY,
        } as any,
      })),
    });
    const prepared = await preparePartnerEditModal(runtime, GUILD, 'Guild');
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    const json = prepared.modal.toJSON();
    expect(json.custom_id).toBe('partenariat:fiche');
    expect(json.title).toBe('Modifier la fiche');
    const rows = (json.components ?? []) as any[];
    expect(rows).toHaveLength(5);
    const inputs = rows.map((row) => row.components[0]);
    expect(inputs.map((input) => input.custom_id)).toEqual(['name', 'pub', 'invite', 'open', 'min_members']);
    expect(inputs.map((input) => input.value)).toEqual(['Gaming FR', 'Viens @\u200beveryone', 'https://discord.gg/gamingfr', 'non', '250']);
    for (const input of inputs) {
      expect(String(input.label).length).toBeLessThanOrEqual(45);
      expect(String(input.label)).not.toMatch(/…|\.\.\./);
    }
    const raw = JSON.stringify(json);
    expect(raw).not.toContain(KEY);
    expect(raw).not.toContain('vhp_');
  });

  it('retourne le cooldown au lieu d ouvrir le modal sur 429', async () => {
    const runtime = runtimeOf({
      getServer: vi.fn(async () => {
        throw new VhPartnerApiError('Trop de requêtes pour ' + KEY, 429, 'rate_limited', 12);
      }),
    });
    const prepared = await preparePartnerEditModal(runtime, GUILD, 'Guild');
    expect(prepared).toEqual({ ok: false, message: 'Cooldown API (429) : réessaie dans 12 s.' });
  });

  it('remonte le cooldown sur 429 pendant le PUT sans fuite de clé', async () => {
    const putServer = vi.fn(async () => {
      throw new VhPartnerApiError('Trop de requêtes pour ' + KEY, 429, 'rate_limited', 7);
    });
    const runtime = runtimeOf({ putServer });
    const result = await performPartnerFicheUpdate(runtime, GUILD, { name: 'Gaming FR', open: 'oui', pub: '', invite: '', min_members: '' });
    expect(result).toEqual({ ok: false, message: 'Cooldown API (429) : réessaie dans 7 s.' });
    expect(JSON.stringify(result)).not.toContain(KEY);
  });

  it('assainit la publicité des réponses GET et PUT de la fiche', async () => {
    const queue = [
      { ok: true, code: 'VH-ABC123', server: { code: 'VH-ABC123', pub: 'Viens @everyone' } },
      { ok: true, code: 'VH-ABC123', server: { code: 'VH-ABC123', pub: 'Rejoins @here' } },
    ];
    const fetchImpl = async (): Promise<FetchLikeResponse> => {
      const body = queue.shift()!;
      return { ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify(body) };
    };
    const client = new VictorHugoPartnersClient({ apiKey: KEY, baseUrl: 'https://api.example.test', fetchImpl });
    const got = await client.getServer(GUILD);
    expect(got.server?.pub).toContain('@\u200beveryone');
    expect(got.server?.pub).not.toContain('@everyone');
    const put = await client.putServer(GUILD, { name: 'Gaming FR' });
    expect(put.server?.pub).toContain('@\u200bhere');
    expect(put.server?.pub).not.toContain('@here');
  });

  it('garde l API connectée quand la fiche est simplement absente 404', async () => {
    const client = fakeClient({
      getServer: vi.fn(async () => {
        throw new VhPartnerApiError('Fiche absente', 404, 'not_found');
      }),
    });
    const runtime = createVictorHugoPartnersRuntime({ client, keyMasked: 'vhp_••••••••', store: new MemoryPartnerCursorStore() });
    await expect(runtime.getServer(GUILD)).rejects.toMatchObject({ status: 404 });
    const status = runtime.status();
    expect(status.connected).toBe(true);
    expect(status.lastError).toBeNull();
    expect(status.lastSuccessAt).not.toBeNull();
  });

  it('marque l API déconnectée sur une vraie limite 429', async () => {
    const client = fakeClient({
      getServer: vi.fn(async () => {
        throw new VhPartnerApiError('Trop de requetes', 429, 'rate_limited', 5);
      }),
    });
    const runtime = createVictorHugoPartnersRuntime({ client, keyMasked: 'vhp_••••••••', store: new MemoryPartnerCursorStore() });
    await expect(runtime.getServer(GUILD)).rejects.toMatchObject({ status: 429 });
    const status = runtime.status();
    expect(status.connected).toBe(false);
    expect(status.lastError).toContain('Trop de requetes');
  });
});
