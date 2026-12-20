import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { routePrefixMessage } from './prefix-router';
import {
  NEUTRAL_PARTNER_PREVIEW,
  buildPartnersPanel,
  dispatchPartnersPrefixMessage,
  normalizePartnerCodeInput,
  performPartnerRequest,
  type PartnersPanelRuntime,
} from './partners-command';
import { loadExtensions } from './extensions';

afterEach(() => {
  delete process.env.MODULES_DIR;
});

function fakeRuntime(configured = true): PartnersPanelRuntime {
  return {
    configured,
    lookup: vi.fn(async (code: string) => ({
      ok: true,
      server: { code, name: 'Serveur partenaire', members: 120, online: 34, open: true },
    })),
    getServer: vi.fn(async () => ({ ok: true, code: 'VH-ABC123', server: { code: 'VH-ABC123' } })),
    propose: vi.fn(async () => ({ ok: true })),
    listLinks: vi.fn(async () => ({ ok: true, links: [{ id: 1, status: 'active', peer: { name: 'Serveur partenaire', code: 'VH-ABC123' } }] })),
    status: vi.fn(() => ({
      configured,
      running: configured,
      connected: configured,
      keyMasked: configured ? 'vhp_••••••••' : null,
      pendingRequests: 1,
      activeLinks: 2,
      requests: [],
      links: [],
    })),
  };
}

describe('V2-24 — dispatcher préfixe ?partenariat et panneau interactif', () => {
  it('route ?partenariat et ?partenariat VH-8HHWMJ vers le panneau, jamais vers Règlement', async () => {
    expect(routePrefixMessage('?partenariat', '?')).toEqual({ name: 'partenariat', args: [] });
    expect(routePrefixMessage('?partenariat VH-8HHWMJ', '?')).toEqual({ name: 'partenariat', args: ['VH-8HHWMJ'] });
    expect(routePrefixMessage('?PARTENARIAT VH-8HHWMJ', '?')).toEqual({ name: 'partenariat', args: ['VH-8HHWMJ'] });
    expect(routePrefixMessage('?reglement', '?')?.name).toBe('reglement');

    const runtime = fakeRuntime();
    const payload = await dispatchPartnersPrefixMessage(runtime, '?partenariat VH-8HHWMJ', '?', {
      guildId: 'g1',
      guildName: 'Serveur Test',
      memberCanManage: true,
    });
    expect(payload).not.toBeNull();
    expect(runtime.lookup).toHaveBeenCalledWith('VH-8HHWMJ');
    const raw = JSON.stringify(payload!.embeds[0]!.toJSON());
    expect(raw).toContain('Partenariats inter-serveurs');
    expect(raw).toContain('VH-8HHWMJ');
    expect(raw).toContain('Ouvert aux demandes');
    expect(raw).not.toMatch(/Reglement/i);
    expect(raw).not.toContain('Règlement de');
    const rows = payload!.components.map((row) => (row.toJSON() as any).components);
    const ids = rows.flatMap((components) => components.map((c: any) => c.custom_id));
    expect(ids.filter((id: string) => id === 'partenariat:action')).toHaveLength(1);
    expect(ids).not.toContain('partenariat:demander:VH-8HHWMJ');
    expect(ids).not.toContain('partenariat:apercu');
    const actionMenu = rows.flat().find((c: any) => c.custom_id === 'partenariat:action');
    expect(actionMenu.options.every((o: any) => typeof o.description === 'string' && o.description.length > 0)).toBe(true);
    expect(actionMenu.options.some((o: any) => o.value === 'demander:VH-8HHWMJ')).toBe(true);
    expect(await dispatchPartnersPrefixMessage(runtime, '?reglement', '?', { guildId: 'g1', memberCanManage: true })).toBeNull();
  });

  it('affiche un panneau interactif avec code, statut réel, boutons et sans aperçu générique', async () => {
    const payload = await buildPartnersPanel(fakeRuntime(), {
      guildId: 'g1',
      guildName: 'Serveur Test',
      args: [],
      memberCanManage: true,
    });
    const embed = payload.embeds[0]!.toJSON();
    const fields = (embed.fields ?? []).map((f) => f.name);
    expect(fields).toEqual(expect.arrayContaining(['Code', 'Fiche', 'Statut', 'Partenariats actifs', 'Demandes en attente']));
    expect(fields).not.toContain('Aperçu neutre');
    const raw = JSON.stringify(embed);
    expect(raw).not.toContain(NEUTRAL_PARTNER_PREVIEW);
    expect(raw).toContain('VH-ABC123');
    expect(raw).toContain('Publiée');
    expect(raw).not.toMatch(/victor hugo|g\.s\.|reglement/i);
    const rows = payload.components.map((row) => (row.toJSON() as any).components);
    const buttonRow = rows.find((components) => components.some((c: any) => c.custom_id === 'partenariat:refresh'))!;
    expect(buttonRow).toHaveLength(1);
    expect(buttonRow.some((c: any) => c.custom_id === 'partenariat:modifier')).toBe(false);
    const actionMenu = rows.flat().find((c: any) => c.custom_id === 'partenariat:action');
    expect(actionMenu.options.every((o: any) => typeof o.description === 'string' && o.description.length > 0)).toBe(true);
    const editOption = actionMenu.options.find((o: any) => o.value === 'modifier');
    expect(editOption?.label).toBe('Modifier la fiche');
    expect(editOption?.disabled).not.toBe(true);
  });

  it('gère un service non configuré et un code invalide de façon neutre', async () => {
    expect(normalizePartnerCodeInput(' vh-8hhwmj ')).toBe('VH-8HHWMJ');
    expect(normalizePartnerCodeInput('VH-123')).toBeNull();
    const off = await buildPartnersPanel(fakeRuntime(false), { guildId: 'g1', args: [], memberCanManage: false });
    const offRaw = JSON.stringify(off.embeds[0]!.toJSON());
    expect(offRaw).toContain('Service non configuré');
    expect(offRaw).not.toMatch(/Reglement/i);
    const bad = await buildPartnersPanel(fakeRuntime(), { guildId: 'g1', args: ['pas-un-code'], memberCanManage: true });
    expect(JSON.stringify(bad.embeds[0]!.toJSON())).toContain('Code invalide');
    const refused = await performPartnerRequest(fakeRuntime(false), 'g1', 'VH-8HHWMJ');
    expect(refused.ok).toBe(false);
    expect(refused.message).toContain('VH_PARTNER_KEY');
  });

  it('charge bien le manifeste partenariat quand MODULES_DIR pointe sur ./modules', async () => {
    const modulesDir = join(process.cwd(), 'modules');
    const legacy = JSON.parse(readFileSync(join(modulesDir, 'reglement', 'manifest.json'), 'utf8')) as {
      commands: Array<{ name: string; title?: string; response?: string }>;
    };
    const legacyPartenariat = legacy.commands.find((c) => c.name === 'partenariat');
    expect(legacyPartenariat?.title).toBe('Partenariat');
    expect(legacyPartenariat?.response).not.toMatch(/Règlement de/i);

    process.env.MODULES_DIR = modulesDir;
    const loaded = loadExtensions({ warn: vi.fn() });
    expect(loaded.extensions.filter((e) => e.id === 'reglement')).toHaveLength(1);
    const partenariat = loaded.commands.find((c) => c.name === 'partenariat');
    const out = await partenariat!.run({ guild: { name: 'Serveur Test' }, member: null } as never, undefined as never);
    expect(out.title).toBe('Partenariat');
    expect(String(out.description)).toContain('partenariat');
    expect(String(out.title)).not.toMatch(/v1\.0\.0/);
  });
});
