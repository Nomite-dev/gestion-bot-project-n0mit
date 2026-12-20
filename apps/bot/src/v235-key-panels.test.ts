import { describe, expect, it } from 'vitest';
import { buildModPanel, buildRoleMenuPanel } from './admin-panels';
import { embedCharterColor } from './embed-charter';
import { buildModerationOwnerPanel } from './moderation-owner-panels';
import { createPanelCard, normalizePanelFields } from './panel-kit';
import { buildOpsPanel } from './tickets-automod-panels';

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

function componentsOf(payload: PayloadLike): any[] {
  return payload.components.flatMap((row) => (row.toJSON() as any).components ?? []);
}

function labelsOf(payload: PayloadLike): string[] {
  const labels: string[] = [];
  for (const component of componentsOf(payload)) {
    if (typeof component.label === 'string') labels.push(component.label);
    if (typeof component.placeholder === 'string') labels.push(component.placeholder);
    for (const option of component.options ?? []) if (typeof option.label === 'string') labels.push(option.label);
  }
  return labels;
}

function idsOf(payload: PayloadLike): string[] {
  return componentsOf(payload).map((component) => String(component.custom_id ?? '')).filter(Boolean);
}

function expectCommon(payload: PayloadLike, color: number, titlePart: string): void {
  const embed = embedOf(payload);
  expect(String(embed.title)).toContain(titlePart);
  expect(String(embed.title)).not.toBe('Panneau');
  expect(embed.color).toBe(color);
  expect(String(embed.footer?.text ?? '')).toMatch(/^n0mit GestionBot -Ext · /);
  expect(embed.timestamp).toBeTruthy();
  const raw = rawOf(payload);
  expect(raw).not.toMatch(/test\s*:\s*test/i);
  expect(raw).not.toMatch(/Victor Hugo|G\.S\.|Groupe Scolaire|Lycée/i);
  expect(raw).not.toContain('…');
  for (const label of labelsOf(payload)) {
    expect(label.length, label).toBeLessThanOrEqual(22);
    expect(label, label).not.toMatch(/…|\.\.\./);
  }
}

describe('V2-35 — retours clés alignés sur le même gabarit sans données de test', () => {
  it('filtre les champs factices dans le socle commun', () => {
    expect(normalizePanelFields([
      { name: 'Réel', value: 'ok' },
      { name: 'Faux', value: 'test : test' },
      { name: 'Test : test', value: 'x' },
    ])).toEqual([{ name: 'Réel', value: 'ok' }]);
    const card = createPanelCard({
      title: 'Carte',
      domain: 'general',
      description: 'test : test',
      fields: [
        { name: 'Réel', value: 'ok' },
        { name: 'Faux', value: 'test : test' },
      ],
    });
    expect(card.fields.map((field) => field.name)).toEqual(['Réel']);
    expect(card.description).toBe('');
  });

  it('aligne modpanel et rolemenu sur le gabarit commun', () => {
    const mod = buildModPanel();
    expectCommon(mod, embedCharterColor('moderation'), 'Modération rapide');
    expect(idsOf(mod)).toContain('mod:target');

    const roles = buildRoleMenuPanel([
      { id: 'r1', name: 'Membre' },
      { id: 'r2', name: 'test : test' },
      { id: 'r3', name: 'Moniteur' },
    ]);
    expect(roles).not.toBeNull();
    expectCommon(roles!, embedCharterColor('administration'), 'Rôles');
    const menu = componentsOf(roles!).find((component) => component.custom_id === 'rr:pick');
    expect(menu.options.map((option: any) => option.label)).toEqual(['Membre', 'Moniteur']);
  });

  it('aligne ticket et automod-etat avec repli sur les libellés réels', () => {
    const ticket = buildOpsPanel('ticket', {
      title: 'test : test',
      description: 'test : test',
      fields: [
        { name: 'Sujet', value: 'test : test' },
        { name: 'Salon', value: '<#c1>' },
      ],
    }, opts);
    expectCommon(ticket, embedCharterColor('tickets'), 'Ticket');
    expect((embedOf(ticket).fields ?? []).map((field: any) => field.name)).toEqual(['Salon']);
    expect(idsOf(ticket)).not.toContain('admin:refresh:ticket');
    expect(componentsOf(ticket).some((component) => component.url === opts.panelUrl)).toBe(true);

    const automod = buildOpsPanel('automod-etat', {
      title: 'test : test',
      description: 'test : test',
      fields: [
        { name: 'État', value: '🟢 Activé' },
        { name: 'Faux', value: 'test : test' },
      ],
    }, opts);
    expectCommon(automod, embedCharterColor('automod'), 'État de l’automod');
    expect((embedOf(automod).fields ?? []).map((field: any) => field.name)).toEqual(['État']);
    expect(idsOf(automod)).toContain('admin:refresh:automod-etat');
  });

  it('aligne licence-verifier avec masquage strict et sans données de test', () => {
    const full = 'NT-AAAA-BBBB-CCCC-DDDD';
    const licence = buildModerationOwnerPanel('licence-verifier', {
      title: 'test : test',
      description: 'test : test',
      fields: [
        { name: 'Clé masquée', value: full },
        { name: 'Faux', value: 'test : test' },
      ],
    }, opts);
    expectCommon(licence, embedCharterColor('owner'), 'Vérification de licence');
    const embed = embedOf(licence);
    expect((embed.fields ?? []).map((field: any) => field.name)).toEqual(['Clé masquée']);
    const raw = rawOf(licence);
    expect(raw).toContain('NT-••••-••••-••••-DDDD');
    expect(raw).not.toContain(full);
    expect(raw).not.toContain('AAAA');
    expect(idsOf(licence)).toEqual(expect.arrayContaining(['admin:refresh:licence-verifier', 'admin:refresh:licence-info']));
  });
});
