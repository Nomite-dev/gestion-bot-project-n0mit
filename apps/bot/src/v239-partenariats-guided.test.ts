import { describe, expect, it, vi } from 'vitest';
import { TextInputStyle } from 'discord.js';
import { VhPartnerApiError } from '../../../packages/victor-hugo-partners/src/index';
import {
  buildCachedPartnerEditModal,
  buildPartnerEditModal,
  buildPartnersLinksPanel,
  buildPartnersPanel,
  performPartnerLinkAction,
  previewPartnerOwnPub,
  type PartnersPanelRuntime,
} from './partners-command';

const GUILD = '666666666666666666';
const KEY = ['vhp','test','v239','key'].join('_');
const PUB = '🎮 **Mon serveur**\n\nViens jouer !\n• Minecraft\n\n👉 https://discord.gg/monserveur\n@everyone';

function runtimeOf(over: Partial<PartnersPanelRuntime> = {}): PartnersPanelRuntime {
  const base: PartnersPanelRuntime = {
    configured: true,
    lookup: vi.fn(async (code: string) => ({ ok: true, server: { code, name: 'Partenaire', open: true } })),
    getServer: vi.fn(async () => ({
      ok: true,
      code: 'VH-OWN123',
      server: { code: 'VH-OWN123', name: 'Mon serveur', pub: PUB, invite: 'https://discord.gg/monserveur', open: true, min_members: 50 },
    })),
    putServer: vi.fn(async () => ({ ok: true, code: 'VH-OWN123' })),
    propose: vi.fn(async () => ({ ok: true })),
    listLinks: vi.fn(async () => ({ ok: true, links: [{ id: 42, status: 'active', peer: { name: 'Allié', code: 'VH-ALLY01' } }] })),
    accept: vi.fn(async () => ({ ok: true })),
    refuse: vi.fn(async () => ({ ok: true })),
    endLink: vi.fn(async () => ({ ok: true })),
    status: vi.fn(() => ({
      configured: true,
      running: true,
      connected: true,
      keyMasked: 'vhp_••••••••',
      pendingRequests: 1,
      activeLinks: 1,
      requests: [{ id: 7, status: 'pending', peer: { name: 'Demandeur', code: 'VH-DEMND1' } }],
      links: [],
    })),
  };
  return { ...base, ...over };
}

function componentsOf(payload: any): any[] {
  return payload.components.flatMap((row: any) => (row.toJSON() as any).components ?? []);
}
function fieldsOf(payload: any): Array<{ name?: string; value?: string }> {
  return (payload.embeds[0]!.toJSON().fields ?? []) as Array<{ name?: string; value?: string }>;
}

describe('V2-39 — Partenariats : panneau guidé en 3 blocs', () => {
  it('bloc 1 Ma fiche + bloc 2 Salons & Mention + bloc 3 cinq boutons guidés', async () => {
    const payload = await buildPartnersPanel(runtimeOf(), { guildId: GUILD, args: [], memberCanManage: true, settings: null });
    const embed = payload.embeds[0]!.toJSON();
    expect(String(embed.description).startsWith('Code de ce serveur : VH-OWN123')).toBe(true);
    const fields = fieldsOf(payload);
    expect(fields.find((f) => f.name === 'Code')?.value).toBe('VH-OWN123');
    expect(fields.find((f) => f.name === 'Statut')?.value).toContain('API connectée');
    expect(fields.find((f) => f.name === 'Membres minimum')?.value).toBe('50');
    expect(fields.find((f) => f.name === 'Invitation')?.value).toBe('https://discord.gg/monserveur');
    const pub = fields.find((f) => f.name === 'Publicité')?.value ?? '';
    expect(pub).toContain('**Mon serveur**');
    expect(pub).toContain('\n\nViens jouer !\n• Minecraft\n\n');
    expect(pub).toContain('https://discord.gg/monserveur');
    expect(pub).not.toContain('@everyone');
    expect(pub).toContain('@\u200beveryone');
    expect(fields.find((f) => f.name === 'Salon annonces')?.value).toBe('Non configuré');
    expect(fields.find((f) => f.name === 'Salon staff')?.value).toBe('Non configuré');
    expect(fields.find((f) => f.name === 'Mention annonce')?.value).toBe('Aucune');
    const components = componentsOf(payload);
    expect(components.some((c) => c.custom_id === 'partenariat:action')).toBe(false);
    expect(components.find((c) => c.custom_id === 'partenariat:salon:annonces')?.placeholder).toBe('Salon des annonces');
    expect(components.find((c) => c.custom_id === 'partenariat:salon:staff')?.placeholder).toBe('Salon du staff');
    const mention = components.find((c) => c.custom_id === 'partenariat:mention');
    expect(mention.options.find((o: any) => o.value === 'none')?.default).toBe(true);
    expect(mention.options.find((o: any) => o.value === 'everyone')?.default).not.toBe(true);
    const buttons = components.filter((c) => c.custom_id && c.label);
    expect(buttons.map((b) => b.label)).toEqual([
      'Modifier ma fiche',
      'Demander un partenariat',
      'Demandes & partenaires',
      'Aperçu de ma pub',
      'Actualiser',
      'Rappeler le code',
    ]);
    expect(buttons.map((b) => b.custom_id)).toEqual([
      'partenariat:modifier',
      'partenariat:proposer',
      'partenariat:liste',
      'partenariat:apercu',
      'partenariat:refresh',
      'partenariat:code',
    ]);
    expect(buttons.every((b) => b.disabled !== true)).toBe(true);
    expect(payload.components.length).toBeLessThanOrEqual(5);
  });

  it('pré-remplit le modal Modifier ma fiche avec une Pub Paragraph multiligne', async () => {
    await buildPartnersPanel(runtimeOf(), { guildId: GUILD, args: [], memberCanManage: true, settings: null });
    const prepared = buildCachedPartnerEditModal(runtimeOf(), GUILD, 'Mon serveur');
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    expect(prepared.modal.toJSON().title).toBe('Modifier la fiche');
    expect(prepared.modal.toJSON().custom_id).toBe('partenariat:fiche');
    const rows = (prepared.modal.toJSON().components as any[]).map((row) => row.components[0]);
    const name = rows.find((input) => input.custom_id === 'name');
    const pub = rows.find((input) => input.custom_id === 'pub');
    expect(name?.value).toBe('Mon serveur');
    expect(pub?.style).toBe(TextInputStyle.Paragraph);
    expect(String(pub?.value)).toContain('🎮 **Mon serveur**');
    expect(String(pub?.value)).toContain('\n\nViens jouer !\n• Minecraft\n\n');
    expect(String(pub?.value)).toContain('https://discord.gg/monserveur');
    expect(String(pub?.value)).toContain('@\u200beveryone');
    expect(String(pub?.value)).not.toContain('@everyone');
    const direct = buildPartnerEditModal({ name: 'Solo', pub: PUB, invite: 'https://discord.gg/solo', open: true, min_members: 10 });
    const directPub = (direct.toJSON().components as any[]).map((row) => row.components[0]).find((i) => i.custom_id === 'pub');
    expect(directPub?.style).toBe(TextInputStyle.Paragraph);
    expect(String(directPub?.value)).toContain('\n\n');
  });

  it('Demandes & partenaires propose Accepter / Refuser / Rompre avec les bons identifiants', async () => {
    const payload = await buildPartnersLinksPanel(runtimeOf(), GUILD);
    expect(String(payload.embeds[0]!.toJSON().title)).toContain('Demandes & partenaires');
    const fields = fieldsOf(payload);
    expect(fields.find((f) => f.name === 'Partenariats actifs')?.value).toContain('Allié');
    expect(fields.find((f) => f.name === 'Demandes en attente')?.value).toContain('Demandeur');
    const components = componentsOf(payload);
    const ids = components.map((c) => c.custom_id);
    expect(ids).toContain('partenariat:accepter:7');
    expect(ids).toContain('partenariat:refuser:7');
    expect(ids).toContain('partenariat:rompre:42');
    expect(components.find((c) => c.custom_id === 'partenariat:accepter:7')?.label).toBe('Accepter');
    expect(components.find((c) => c.custom_id === 'partenariat:refuser:7')?.label).toBe('Refuser');
    expect(components.find((c) => c.custom_id === 'partenariat:rompre:42')?.label).toBe('Rompre');
    expect(components.find((c) => c.custom_id === 'partenariat:accepter:7')?.style).toBe(3);
    expect(components.find((c) => c.custom_id === 'partenariat:refuser:7')?.style).toBe(4);
    expect(components.find((c) => c.custom_id === 'partenariat:rompre:42')?.style).toBe(4);
    expect(ids).toContain('partenariat:refresh');
    expect(payload.components.length).toBeLessThanOrEqual(5);
  });

  it('exécute Accepter, Refuser et Rompre via le runtime sans exposer la clé', async () => {
    const runtime = runtimeOf();
    const accepted = await performPartnerLinkAction(runtime, GUILD, 'accepter', '7', 'User#0001');
    expect(accepted).toEqual({ ok: true, message: 'Demande acceptée : partenariat actif.' });
    expect(runtime.accept).toHaveBeenCalledWith(7, { guild_id: GUILD, by: 'User#0001' });
    const refused = await performPartnerLinkAction(runtime, GUILD, 'refuser', 7);
    expect(refused).toEqual({ ok: true, message: 'Demande refusée.' });
    expect(runtime.refuse).toHaveBeenCalledWith(7, { guild_id: GUILD });
    const ended = await performPartnerLinkAction(runtime, GUILD, 'rompre', '42', 'User#0001');
    expect(ended).toEqual({ ok: true, message: 'Partenariat rompu.' });
    expect(runtime.endLink).toHaveBeenCalledWith(42, { guild_id: GUILD, by: 'User#0001' });
    const failing = runtimeOf({ accept: vi.fn(async () => { throw new VhPartnerApiError('Trop de requêtes ' + KEY, 429, 'rate_limited', 12); }) });
    const failed = await performPartnerLinkAction(failing, GUILD, 'accepter', 7);
    expect(failed).toEqual({ ok: false, message: 'Cooldown API (429) : réessaie dans 12 s.' });
    expect(failed.message).not.toContain(KEY);
    expect((await performPartnerLinkAction(null, GUILD, 'accepter', 7)).ok).toBe(false);
  });

  it('Aperçu de ma pub rend la pub réelle multiligne neutralisée, ou un message vide sur 404', async () => {
    const preview = await previewPartnerOwnPub(runtimeOf(), GUILD);
    expect(preview.ok).toBe(true);
    expect(preview.message).toContain('🎮 **Mon serveur**');
    expect(preview.message).toContain('\n\nViens jouer !');
    expect(preview.message).toContain('https://discord.gg/monserveur');
    expect(preview.message).toContain('@\u200beveryone');
    expect(preview.message).not.toContain('@everyone');
    const missing = runtimeOf({ getServer: vi.fn(async () => { throw new VhPartnerApiError('Fiche absente', 404, 'not_found'); }) });
    const empty = await previewPartnerOwnPub(missing, GUILD);
    expect(empty.ok).toBe(true);
    expect(empty.message).toContain('Aucune publicité enregistrée');
    const errored = await previewPartnerOwnPub(runtimeOf({ getServer: vi.fn(async () => { throw new VhPartnerApiError('Trop de requêtes', 429, 'rate_limited', 5); }) }), GUILD);
    expect(errored.ok).toBe(false);
    expect(errored.message).toBe('Cooldown API (429) : réessaie dans 5 s.');
  });

  it('en vue code partenaire, le bouton Demander un partenariat cible ce code', async () => {
    const payload = await buildPartnersPanel(runtimeOf(), { guildId: GUILD, args: ['VH-PARTNR'], memberCanManage: true, settings: null });
    const components = componentsOf(payload);
    const buttons = components.filter((c) => c.custom_id && c.label);
    expect(buttons).toHaveLength(5);
    const demander = buttons.find((b) => b.label === 'Demander un partenariat');
    expect(demander?.custom_id).toBe('partenariat:demander:VH-PARTNR');
    expect(demander?.disabled).not.toBe(true);
    expect(components.some((c) => c.custom_id === 'partenariat:action')).toBe(false);
  });
});
