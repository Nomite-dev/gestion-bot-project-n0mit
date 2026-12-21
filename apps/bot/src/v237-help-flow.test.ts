import { describe, expect, it } from 'vitest';
import { REGISTRY } from './commands';
import { buildHelp, helpCategories, searchHelp } from './help';
import { routeHelpInteraction, type HelpRouterDeps } from './help-router';

const member = { permissions: { has: () => true } } as any;
const commands = REGISTRY.all();
const ctx = {
  prefix: '?',
  plan: 'premium',
  licence: 'ACTIVE',
  member,
  enabledCategories: new Set(commands.map((command) => command.category)),
};

function componentIds(payload: any): string[] {
  return payload.components.flatMap((row: any) => (row.toJSON().components as any[]).map((c) => String(c.custom_id)));
}

function componentLabels(payload: any): Array<{ id: string; label: string; disabled?: boolean }> {
  return payload.components.flatMap((row: any) =>
    (row.toJSON().components as any[]).map((c) => ({ id: String(c.custom_id ?? ''), label: String(c.label ?? ''), disabled: Boolean(c.disabled) })),
  );
}

function fakeInteraction(customId: string, over: Record<string, unknown> = {}) {
  const calls = {
    update: [] as any[],
    editReply: [] as any[],
    deferUpdate: 0,
    deferReply: [] as any[],
    reply: [] as any[],
    followUp: [] as any[],
    showModal: [] as any[],
    deleted: 0,
  };
  const interaction: any = {
    customId,
    guild: { id: 'g1' },
    values: [] as string[],
    member,
    isStringSelectMenu: () => false,
    isButton: () => false,
    isModalSubmit: () => false,
    update: async (payload: any) => { calls.update.push(payload); },
    deferUpdate: async () => { calls.deferUpdate++; },
    editReply: async (payload: any) => { calls.editReply.push(payload); },
    deferReply: async (options: any) => { calls.deferReply.push(options); },
    reply: async (payload: any) => { calls.reply.push(payload); },
    followUp: async (payload: any) => { calls.followUp.push(payload); },
    showModal: async (modal: any) => { calls.showModal.push(modal); },
    message: { delete: async () => { calls.deleted++; } },
    ...over,
  };
  return { interaction, calls };
}

function realDeps(errors: string[] = []): HelpRouterDeps {
  return {
    buildFor: async (_inter, category?: string, page?: number) => buildHelp(ctx, category, page ?? 0) as any,
    searchFor: async (_inter, query: string) => searchHelp(ctx, query) as any,
    onError: (step, error) => { errors.push(step + ':' + String(error)); },
  };
}

describe('V2-37 — routeur réel ?help : catégories, pagination, recherche, fermeture', () => {
  it('aucune vue d’aide ne contient de custom_id dupliqué (COMPONENT_CUSTOM_ID_DUPLICATED)', () => {
    for (const category of [...helpCategories(ctx), 'secondaire']) {
      const payload = buildHelp(ctx, category, 0) as any;
      const ids = componentIds(payload);
      expect(new Set(ids).size, category).toBe(ids.length);
    }
    const homeIds = componentIds(buildHelp(ctx) as any);
    expect(new Set(homeIds).size).toBe(homeIds.length);
  });

  it('le sélecteur de catégorie transmet la valeur choisie et remplace titre + liste de commandes', async () => {
    const home = buildHelp(ctx) as any;
    const homeTitle = String(home.embeds[0].toJSON().title);
    const homeDescription = String(home.embeds[0].toJSON().description);
    const catMenu = (buildHelp(ctx) as any).components[0].toJSON().components[0];
    expect(catMenu.custom_id).toBe('aide:cat');
    expect(catMenu.options.map((o: any) => o.value)).toContain('Moderation');

    const { interaction, calls } = fakeInteraction('aide:cat', {
      isStringSelectMenu: () => true,
      values: ['Moderation'],
    });
    const errors: string[] = [];
    const handled = await routeHelpInteraction(realDeps(errors), interaction);
    expect(handled).toBe(true);
    expect(errors).toEqual([]);
    expect(calls.deferUpdate).toBe(0);
    expect(calls.update).toHaveLength(1);
    const payload = calls.update[0];
    const embed = payload.embeds[0].toJSON();
    expect(String(embed.title)).toContain('Modération');
    expect(String(embed.title)).not.toBe(homeTitle);
    expect(String(embed.title)).not.toContain("Centre d'aide");
    expect(String(embed.description)).toContain('?ban');
    expect(String(embed.description)).not.toBe(homeDescription);
    const option = payload.components[0].toJSON().components[0].options.find((o: any) => o.value === 'Moderation');
    expect(option.default).toBe(true);
    const ids = componentIds(payload);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('pagination < puis > : change de page et revient à la page précédente', async () => {
    const first = buildHelp(ctx, 'Moderation', 0) as any;
    expect(String(first.embeds[0].toJSON().title)).toContain('page 1/');
    const firstPageButtons = componentLabels(first);
    const next = firstPageButtons.find((b) => b.label === 'Suivant' && !b.disabled);
    expect(next).toBeTruthy();
    expect(next!.id.endsWith(':next')).toBe(true);

    const p2 = fakeInteraction(next!.id, { isButton: () => true });
    expect(await routeHelpInteraction(realDeps(), p2.interaction)).toBe(true);
    const payload2 = p2.calls.update[0];
    expect(String(payload2.embeds[0].toJSON().title)).toContain('page 2/');
    expect(String(payload2.embeds[0].toJSON().description)).not.toBe(String(first.embeds[0].toJSON().description));
    const ids2 = componentIds(payload2);
    expect(new Set(ids2).size).toBe(ids2.length);

    const prev = componentLabels(payload2).find((b) => b.label === 'Précédent' && !b.disabled);
    expect(prev).toBeTruthy();
    expect(prev!.id.endsWith(':prev')).toBe(true);
    const back = fakeInteraction(prev!.id, { isButton: () => true });
    expect(await routeHelpInteraction(realDeps(), back.interaction)).toBe(true);
    expect(String(back.calls.update[0].embeds[0].toJSON().title)).toContain('page 1/');
    expect(String(back.calls.update[0].embeds[0].toJSON().description)).toBe(String(first.embeds[0].toJSON().description));
  });

  it('bouton Rechercher : ouvre le modal puis affiche les résultats', async () => {
    const search = fakeInteraction('aide:search', { isButton: () => true });
    expect(await routeHelpInteraction(realDeps(), search.interaction)).toBe(true);
    expect(search.calls.showModal).toHaveLength(1);
    const modal = search.calls.showModal[0].toJSON();
    expect(modal.custom_id).toBe('aide:search_modal');
    expect(modal.components[0].components[0].custom_id).toBe('q');

    const submit = fakeInteraction('aide:search_modal', {
      isModalSubmit: () => true,
      fields: { getTextInputValue: (id: string) => (id === 'q' ? 'ban' : '') },
    });
    const errors: string[] = [];
    expect(await routeHelpInteraction(realDeps(errors), submit.interaction)).toBe(true);
    expect(errors).toEqual([]);
    expect(submit.calls.deferReply[0]).toMatchObject({ ephemeral: true });
    const result = submit.calls.editReply[0];
    expect(String(result.embeds[0].toJSON().title)).toContain('Recherche : ban');
    expect(String(result.embeds[0].toJSON().description)).toContain('?ban');
  });

  it('bouton Fermer : supprime le message du panneau', async () => {
    const close = fakeInteraction('aide:close', { isButton: () => true });
    const errors: string[] = [];
    expect(await routeHelpInteraction(realDeps(errors), close.interaction)).toBe(true);
    expect(close.calls.deleted).toBe(1);
    expect(errors).toEqual([]);
  });

  it('journalise un refus Discord au lieu de l’avaler et bascule sur deferUpdate + editReply', async () => {
    const errors: string[] = [];
    const { interaction, calls } = fakeInteraction('aide:cat', {
      isStringSelectMenu: () => true,
      values: ['Moderation'],
      update: async () => { throw new Error('DiscordAPIError[50035]'); },
      editReply: async (payload: any) => { calls.editReply.push(payload); },
    });
    expect(await routeHelpInteraction(realDeps(errors), interaction)).toBe(true);
    expect(errors.some((e) => e.startsWith('select:update'))).toBe(true);
    expect(calls.deferUpdate).toBe(1);
    expect(calls.editReply).toHaveLength(1);
    expect(String(calls.editReply[0].embeds[0].toJSON().title)).toContain('Modération');
  });
});
