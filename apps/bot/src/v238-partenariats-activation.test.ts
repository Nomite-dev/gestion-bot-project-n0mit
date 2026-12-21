import { describe, expect, it, vi } from 'vitest';
import {
  VhPartnerApiError,
  VictorHugoPartnersClient,
  neutralizeMassMentions,
  type FetchLikeResponse,
} from '../../../packages/victor-hugo-partners/src/index';
import {
  buildPartnersPanel,
  dispatchPartnersCommand,
  formatPartnerPub,
  performPartnerActivation,
  type PartnersPanelRuntime,
} from './partners-command';
import { buildPartnerAnnouncement, defaultPartnerChannelSettings } from './partners-channels';
import type { PartnerEvent } from '../../../packages/victor-hugo-partners/src/index';

const GUILD = '555555555555555555';
const KEY = ['vhp','test','v238','key'].join('_');

const MULTILINE_PUB = [
  '🔥 **Gaming FR** — serveur communautaire',
  '',
  'Viens jouer avec nous :',
  '• Minecraft',
  '• Valorant',
  '',
  '👉 https://discord.gg/gamingfr',
  '@everyone @here',
].join('\n');

function runtimeOf(over: Partial<PartnersPanelRuntime> = {}): PartnersPanelRuntime {
  const base: PartnersPanelRuntime = {
    configured: true,
    lookup: vi.fn(async (code: string) => ({ ok: true, server: { code, name: 'Partenaire', pub: MULTILINE_PUB, open: true } })),
    getServer: vi.fn(async () => ({ ok: true, code: 'VH-ABC123', server: { code: 'VH-ABC123', name: 'Gaming FR', pub: MULTILINE_PUB, open: true, min_members: 0 } })),
    putServer: vi.fn(async () => ({ ok: true, code: 'VH-NEW123' })),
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

describe('V2-38 — Partenariats : 404 → création, code permanent, pubs multilignes', () => {
  it('neutralizeMassMentions neutralise @everyone/@here via U+200B seulement', () => {
    const input = 'Salut @everyone et @here ! @user contact@everyone.fr @everyone2 https://discord.gg/x';
    const out = neutralizeMassMentions(input);
    expect(out).toBe('Salut @\u200beveryone et @\u200bhere ! @user contact@\u200beveryone.fr @everyone2 https://discord.gg/x');
    expect(out).not.toMatch(/@everyone(?!2)/);
    expect(out).not.toContain('@here');
    expect(out).toContain('@user');
    expect(out).toContain('https://discord.gg/x');
    expect(out).toContain('@everyone2');
    expect(out).toContain('@\u200beveryone');
    expect(out).toContain('@\u200bhere');
  });

  it('conserve les paragraphes, le Markdown, les emojis et les liens dans la pub du panneau', async () => {
    const payload = await buildPartnersPanel(runtimeOf(), { guildId: GUILD, args: [], memberCanManage: true });
    const pub = fieldsOf(payload).find((field) => field.name === 'Publicité')?.value ?? '';
    expect(pub).toContain('🔥 **Gaming FR** — serveur communautaire');
    expect(pub).toContain('\n\nViens jouer avec nous :\n• Minecraft\n• Valorant\n\n');
    expect(pub).toContain('👉 https://discord.gg/gamingfr');
    expect(pub).toContain('@\u200beveryone');
    expect(pub).toContain('@\u200bhere');
    expect(pub).not.toContain('@everyone');
    expect(pub.split('\n').length).toBeGreaterThanOrEqual(8);
  });

  it('conserve la pub multiligne dans la fiche partenaire consultée et dans l’aperçu formaté', async () => {
    const payload = await buildPartnersPanel(runtimeOf(), { guildId: GUILD, args: ['VH-PARTNR'], memberCanManage: true });
    const pub = fieldsOf(payload).find((field) => field.name === 'Publicité')?.value ?? '';
    expect(pub).toContain('**Gaming FR**');
    expect(pub).toContain('\n\n');
    expect(pub).toContain('• Valorant');
    expect(pub).toContain('https://discord.gg/gamingfr');
    expect(formatPartnerPub('A\n\nB @everyone')).toBe('A\n\nB @\u200beveryone');
  });

  it('publie la pub multiligne intacte dans le salon des annonces', () => {
    const event: PartnerEvent = {
      id: 7,
      type: 'accepted',
      guild_id: GUILD,
      link: { id: 99, status: 'active', code: 'VH-ABC123', peer: { code: 'VH-ABC123', name: 'Gaming FR', pub: MULTILINE_PUB, invite: 'https://discord.gg/gamingfr' } },
    };
    const message = buildPartnerAnnouncement(event, defaultPartnerChannelSettings());
    const description = message.embeds[0]!.description;
    expect(description).toContain('🔥 **Gaming FR** — serveur communautaire');
    expect(description).toContain('\n\nViens jouer avec nous :');
    expect(description).toContain('• Minecraft');
    expect(description).toContain('https://discord.gg/gamingfr');
    expect(description).toContain('@\u200beveryone');
    expect(description).not.toContain('@everyone');
    expect(message.allowedMentions.parse).toEqual([]);
  });

  it('sur GET 404, crée la fiche via PUT (nom, memberCount, open:true, min_members:0) et affiche le code en tête', async () => {
    const putServer = vi.fn(async () => ({ ok: true, code: 'VH-NEW123', server: { code: 'VH-NEW123', name: 'Mon Serveur', pub: MULTILINE_PUB, open: true, min_members: 0 } }));
    const runtime = runtimeOf({
      getServer: vi.fn(async () => { throw new VhPartnerApiError('Fiche absente', 404, 'not_found'); }),
      putServer,
    });
    const payload = await dispatchPartnersCommand(runtime, {
      guildId: GUILD,
      guildName: 'Mon Serveur',
      guildMemberCount: 4321,
      args: [],
      memberCanManage: true,
    });
    expect(putServer).toHaveBeenCalledTimes(1);
    expect(putServer).toHaveBeenCalledWith(GUILD, { name: 'Mon Serveur', members: 4321, member_count: 4321, open: true, min_members: 0 });
    const embed = payload.embeds[0]!.toJSON();
    expect(String(embed.description).startsWith('Code de ce serveur : VH-NEW123')).toBe(true);
    expect(fieldsOf(payload).find((f) => f.name === 'Code')?.value).toBe('VH-NEW123');
    const pub = fieldsOf(payload).find((f) => f.name === 'Publicité')?.value ?? '';
    expect(pub).toContain('\n\n');
    expect(pub).not.toContain('@everyone');
    expect(JSON.stringify(embed)).not.toContain(KEY);
  });

  it('si la création automatique échoue, propose le bouton 1 clic Activer ma fiche et masque les secrets', async () => {
    const putServer = vi.fn(async () => { throw new VhPartnerApiError('Trop de requêtes ' + KEY, 429, 'rate_limited', 9); });
    const runtime = runtimeOf({
      getServer: vi.fn(async () => { throw new VhPartnerApiError('Fiche absente', 404, 'not_found'); }),
      putServer,
    });
    const payload = await buildPartnersPanel(runtime, { guildId: GUILD, guildName: 'Mon Serveur', guildMemberCount: 10, args: [], memberCanManage: true });
    const ids = componentsOf(payload).map((c) => c.custom_id);
    expect(ids).toContain('partenariat:activer');
    const button = componentsOf(payload).find((c) => c.custom_id === 'partenariat:activer');
    expect(button.label).toBe('Activer ma fiche');
    const raw = JSON.stringify(payload.embeds[0]!.toJSON());
    expect(raw).toContain('Cooldown API (429)');
    expect(raw).not.toContain(KEY);
    expect(raw).not.toContain('vhp_');
    expect(raw).not.toContain('Code de ce serveur');
  });

  it('performPartnerActivation envoie le PUT minimal attendu et rend le code', async () => {
    const putServer = vi.fn(async () => ({ ok: true, code: 'VH-NEW123' }));
    const result = await performPartnerActivation(runtimeOf({ putServer }), { guildId: GUILD, guildName: 'Mon Serveur', guildMemberCount: 88 });
    expect(putServer).toHaveBeenCalledWith(GUILD, { name: 'Mon Serveur', members: 88, member_count: 88, open: true, min_members: 0 });
    expect(result).toEqual({ ok: true, message: 'Fiche activée · VH-NEW123.', code: 'VH-NEW123' });
  });

  it('vérifie le contrat JSON réel GET/PUT /v1/partners/servers/{guild_id} sans exposer la clé', async () => {
    const calls: Array<{ url: string; method?: string; headers: Record<string, string>; body?: string }> = [];
    const responses: Array<{ status: number; ok: boolean; body: unknown }> = [
      { status: 404, ok: false, body: { ok: false, error: 'server_not_found' } },
      { status: 200, ok: true, body: { ok: true, code: 'VH-NEW123', server: { code: 'VH-NEW123', name: 'Mon Serveur', pub: MULTILINE_PUB, open: true, min_members: 0 } } },
    ];
    const fetchImpl = async (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }): Promise<FetchLikeResponse> => {
      calls.push({ url, method: init?.method, headers: init?.headers ?? {}, body: init?.body });
      const next = responses.shift()!;
      return { ok: next.ok, status: next.status, headers: { get: () => null }, text: async () => JSON.stringify(next.body) };
    };
    const client = new VictorHugoPartnersClient({ apiKey: KEY, baseUrl: 'https://api.example.test', fetchImpl });
    expect(client.apiKeyMasked).toBe('vhp_••••••••');
    await expect(client.getServer(GUILD)).rejects.toMatchObject({ status: 404 });
    const put = await client.putServer(GUILD, { name: 'Mon Serveur', members: 4321, open: true, min_members: 0 });
    expect(put.code).toBe('VH-NEW123');
    expect(calls).toHaveLength(2);
    expect(calls[0]!.url).toBe('https://api.example.test/v1/partners/servers/' + GUILD);
    expect(calls[0]!.method).toBe('GET');
    expect(calls[1]!.url).toBe('https://api.example.test/v1/partners/servers/' + GUILD);
    expect(calls[1]!.method).toBe('PUT');
    expect(calls[1]!.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(String(calls[1]!.body))).toEqual({ name: 'Mon Serveur', members: 4321, member_count: 4321, open: true, min_members: 0 });
    expect(put.server?.pub).toContain('\n\n');
    expect(put.server?.pub).not.toContain('@everyone');
    expect(JSON.stringify(put).includes(KEY)).toBe(false);
  });
});
