import { describe, expect, it, vi } from 'vitest';
import { buildPartnersPanel, type PartnersPanelRuntime } from './partners-command';

const GUILD = '111111111111111111';
const ANNONCES = '222222222222222222';
const STAFF = '333333333333333333';
const CODE = 'VH-PARTNR';

function runtimeOf(): PartnersPanelRuntime {
  return {
    configured: true,
    lookup: vi.fn(async (code: string) => ({
      ok: true,
      server: {
        code,
        name: 'Serveur partenaire',
        pub: 'Venez @everyone',
        invite: 'https://discord.gg/partenaire',
        open: true,
        min_members: 150,
      },
    })),
    getServer: vi.fn(async () => ({
      ok: true,
      code: 'VH-OWN123',
      server: { code: 'VH-OWN123', name: 'Mon serveur', pub: 'Bienvenue @everyone', open: true, min_members: 50 },
    })),
    propose: vi.fn(async () => ({ ok: true })),
    listLinks: vi.fn(async () => ({ ok: true, links: [] })),
    status: vi.fn(() => ({
      configured: true,
      running: true,
      connected: true,
      keyMasked: 'vhp_••••••••',
      pendingRequests: 0,
      activeLinks: 2,
      requests: [],
      links: [],
    })),
  };
}

function componentsOf(payload: any): any[] {
  return payload.components.flatMap((row: any) => (row.toJSON() as any).components ?? []);
}

function fieldsOf(payload: any): Array<{ name?: string; value?: string }> {
  return (payload.embeds[0]!.toJSON().fields ?? []) as Array<{ name?: string; value?: string }>;
}

describe('V2-34 — Partenariats : panneau unique et actions dédupliquées', () => {
  it('ne présente chaque action qu’une seule fois : menu action + bouton Actualiser seulement', async () => {
    const payload = await buildPartnersPanel(runtimeOf(), { guildId: GUILD, args: [], memberCanManage: true, settings: null });
    const components = componentsOf(payload);
    const ids = components.map((component) => component.custom_id);
    expect(ids.filter((id) => id === 'partenariat:action')).toHaveLength(1);
    expect(ids.filter((id) => id === 'partenariat:refresh')).toHaveLength(1);
    for (const duplicate of ['partenariat:proposer', 'partenariat:modifier', 'partenariat:liste', 'partenariat:apercu', 'partenariat:demander']) {
      expect(ids).not.toContain(duplicate);
    }
    const buttons = components.filter((component) => component.custom_id === 'partenariat:refresh');
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.label).toBe('Actualiser');
    expect(payload.components.length).toBeLessThanOrEqual(5);
  });

  it('garde Aucune mention par défaut, sans jamais présélectionner @everyone', async () => {
    for (const settings of [null, { salon_annonces: ANNONCES, salon_staff: STAFF, mention: 'inconnue' as any, published: {} }]) {
      const payload = await buildPartnersPanel(runtimeOf(), { guildId: GUILD, args: [], memberCanManage: true, settings });
      const fields = fieldsOf(payload);
      expect(fields.find((field) => field.name === 'Mention annonce')?.value).toBe('Aucune');
      const mention = componentsOf(payload).find((component) => component.custom_id === 'partenariat:mention');
      expect(mention.options.find((option: any) => option.value === 'none')?.default).toBe(true);
      expect(mention.options.find((option: any) => option.value === 'everyone')?.default).not.toBe(true);
      expect(JSON.stringify(fields)).not.toContain('@everyone');
    }
  });

  it('regroupe fiche partenaire, salons et demande dans le même panneau', async () => {
    const runtime = runtimeOf();
    const payload = await buildPartnersPanel(runtime, {
      guildId: GUILD,
      args: ['vh-partnr'],
      memberCanManage: true,
      settings: { salon_annonces: ANNONCES, salon_staff: STAFF, mention: 'none', published: {} },
    });
    expect(runtime.lookup).toHaveBeenCalledWith(CODE);
    const fields = fieldsOf(payload);
    expect(fields.find((field) => field.name === 'Code')?.value).toBe(CODE);
    expect(fields.find((field) => field.name === 'Serveur partenaire')?.value).toBe('Serveur partenaire');
    expect(fields.find((field) => field.name === 'Salon annonces')?.value).toBe('<#' + ANNONCES + '>');
    expect(fields.find((field) => field.name === 'Salon staff')?.value).toBe('<#' + STAFF + '>');
    expect(fields.find((field) => field.name === 'Mention annonce')?.value).toBe('Aucune');
    const publicite = fields.find((field) => field.name === 'Publicité')?.value ?? '';
    expect(publicite).not.toContain('@everyone');
    expect(publicite).toContain('@\u200beveryone');
    const components = componentsOf(payload);
    expect(components.some((component) => component.custom_id === 'partenariat:salon:annonces')).toBe(true);
    expect(components.some((component) => component.custom_id === 'partenariat:salon:staff')).toBe(true);
    const action = components.find((component) => component.custom_id === 'partenariat:action');
    const ask = action.options.find((option: any) => option.value === 'demander:' + CODE);
    expect(ask?.disabled).not.toBe(true);
    expect(components.filter((component) => component.custom_id === 'partenariat:action')).toHaveLength(1);
    expect(components.some((component) => component.custom_id === 'partenariat:demander:' + CODE)).toBe(false);
  });

  it('désactive les réglages et la demande sans permission, sans dupliquer les contrôles', async () => {
    const payload = await buildPartnersPanel(runtimeOf(), {
      guildId: GUILD,
      args: [CODE],
      memberCanManage: false,
      settings: null,
    });
    const components = componentsOf(payload);
    expect(components.find((component) => component.custom_id === 'partenariat:salon:annonces')?.disabled).toBe(true);
    expect(components.find((component) => component.custom_id === 'partenariat:salon:staff')?.disabled).toBe(true);
    expect(components.find((component) => component.custom_id === 'partenariat:mention')?.disabled).toBe(true);
    const action = components.find((component) => component.custom_id === 'partenariat:action');
    expect(action.options.find((option: any) => option.value === 'demander:' + CODE)).toBeUndefined();
    expect(action.options.find((option: any) => option.value === 'modifier')).toBeUndefined();
    expect(action.options.find((option: any) => option.value === 'apercu')).toBeDefined();
    expect(components.find((component) => component.custom_id === 'partenariat:refresh')?.disabled).not.toBe(true);
    expect(components.some((component) => component.custom_id === 'partenariat:modifier')).toBe(false);
  });
});
