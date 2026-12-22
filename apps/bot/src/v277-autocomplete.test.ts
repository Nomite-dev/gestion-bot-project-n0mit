import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHANGELOG, VERSION } from './changelog';
import { SLASH_JSON } from './commands';
import { planSlashSync } from './slash-sync';
import {
  AUTOCOMPLETE_LIMIT,
  AUTOCOMPLETE_TARGETS,
  filterAutocompleteChoices,
  findAutocompleteTarget,
  handleAutocompleteInteraction,
  loadAutocompleteSource,
  runBoundedAutocomplete,
  type AutocompleteChoice,
  type AutocompleteStore,
} from './autocomplete';

const ROOT = process.cwd();
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');
const rappelPayload = {
  name: 'rappel',
  description: 'Créer, lister ou annuler un rappel personnel borné.',
  options: [
    { type: 3, name: 'action', description: 'Action', required: true, choices: [{ name: 'Créer', value: 'creer' }] },
    { type: 3, name: 'duree', description: 'Durée' },
    { type: 3, name: 'texte', description: 'Texte' },
    { type: 3, name: 'identifiant', description: 'Identifiant' },
  ],
};
const autresModules = Array.from({ length: 19 }, (_, i) => ({ name: 'module-neutre-' + String(i + 1).padStart(2, '0'), description: 'Commande de module existante' }));

function makeStore(overrides: Partial<AutocompleteStore> = {}): AutocompleteStore {
  return {
    listTags: vi.fn(async () => []),
    listSanctions: vi.fn(async () => []),
    listTickets: vi.fn(async () => []),
    listSuggestions: vi.fn(async () => []),
    listPolls: vi.fn(async () => []),
    listModules: vi.fn(async () => []),
    ...overrides,
  };
}

describe('V2-77 — autocompletion bornee des commandes cles', () => {
  it('publie 0.3.13, documente le perimetre et laisse les compteurs slash a 435 / 223 / 23', () => {
    expect(VERSION).toBe(CHANGELOG[0]?.version);
    expect(CHANGELOG.some((entry) => entry.version === '0.3.13')).toBe(true);
    expect(read('apps/bot/src/changelog.ts')).toContain("version: '0.3.13'");
    const note = read('docs/v2-77-autocomplete.md');
    expect(note).toContain('V2-77');
    expect(note).toContain('435 / 223 / 23');
    expect(note).toContain('25 migrations');
    const plan = planSlashSync({ moduleCommands: [rappelPayload, ...autresModules], botCommands: SLASH_JSON });
    expect(plan.counts.available).toBe(435);
    expect(plan.counts.unique).toBe(223);
    expect(plan.counts.skipped).toBe(23);
    const raw = (name: string) => (SLASH_JSON as any[]).find((payload) => payload?.name === name);
    expect(raw('tag')?.options?.[0]?.autocomplete).toBe(true);
    expect(raw('delrole')?.options?.[0]?.autocomplete).toBe(true);
    expect(raw('renamerole')?.options?.[0]?.autocomplete).toBe(true);
    expect(raw('couper-module')?.options?.[0]?.autocomplete).toBe(true);
    expect(raw('rolecolor')?.options?.[0]?.autocomplete).toBe(true);
    expect(raw('rolehoist')?.options?.[0]?.autocomplete).toBe(true);
    expect(raw('rolemention')?.options?.[0]?.autocomplete).toBe(true);
    expect(raw('close')?.options?.[0]?.autocomplete).toBe(true);
    const all = [...plan.global, ...plan.perGuild] as any[];
    const tickets = all.find((payload) => payload?.name === 'gestion-tickets');
    const fermer = tickets?.options?.find((option: any) => option?.name === 'close');
    expect(fermer?.options?.[0]?.autocomplete).toBe(true);
    expect(read('modules/sanctions/src/index.ts')).toContain('.setAutocomplete(true)');
    expect(read('modules/suggestions/src/index.ts')).toContain('.setAutocomplete(true)');
    expect(read('modules/sondages/src/index.ts')).toContain('.setAutocomplete(true)');
    expect(AUTOCOMPLETE_TARGETS).toEqual(expect.arrayContaining([
      expect.objectContaining({ command: 'tag', option: 'nom', source: 'tags' }),
      expect.objectContaining({ command: 'supprimer-role', option: 'role', source: 'roles' }),
      expect.objectContaining({ command: 'dossiers', subcommand: 'retirer', option: 'identifiant', source: 'sanctions' }),
      expect.objectContaining({ command: 'couper-module', option: 'module', source: 'modules' }),
      expect.objectContaining({ command: 'close', option: 'identifiant', source: 'tickets' }),
      expect.objectContaining({ command: 'ticket-fermer2', option: 'identifiant', source: 'tickets' }),
    ]));
  });

  it('filtre sans accent ni casse, deduplique et borne a 25 choix', () => {
    const roles: AutocompleteChoice[] = [
      { name: 'Équipe Modération', value: 'equipe-moderation' },
      { name: 'Autre', value: 'autre' },
      { name: 'Doublon', value: 'equipe-moderation' },
    ];
    expect(filterAutocompleteChoices(roles, 'equipe')).toEqual([{ name: 'Équipe Modération', value: 'equipe-moderation' }]);
    const many = Array.from({ length: 80 }, (_, index) => ({ name: 'Rôle ' + String(index).padStart(2, '0'), value: 'role-' + String(index).padStart(2, '0') }));
    expect(filterAutocompleteChoices(many, '', 999)).toHaveLength(AUTOCOMPLETE_LIMIT);
    expect(filterAutocompleteChoices(many, 'role 79')).toEqual([{ name: 'Rôle 79', value: 'role-79' }]);
    expect(filterAutocompleteChoices(many, 'role 79', 0)).toHaveLength(1);
  });

  it('construit les sources roles et modules avec repli statique', async () => {
    const guild = {
      roles: {
        cache: {
          values: () => [
            { name: '@everyone', position: 0 },
            { name: 'Modérateur', position: 3 },
            { name: 'Admin', position: 9 },
            { name: 'Membre', position: 1 },
          ],
        },
      },
    };
    const roles = await loadAutocompleteSource('roles', { botId: 'b1', guildId: 'g1', guild, store: makeStore() });
    expect(roles.map((choice) => choice.name)).toEqual(['Admin', 'Modérateur', 'Membre']);
    const modules = await loadAutocompleteSource('modules', {
      botId: 'b1',
      guildId: 'g1',
      knownModules: ['module-custom'],
      store: makeStore({ listModules: async () => [{ name: 'tickets', enabled: false }] }),
    });
    expect(modules).toEqual(expect.arrayContaining([
      { name: 'tickets · coupe', value: 'tickets' },
      { name: 'antiraid', value: 'antiraid' },
      { name: 'module-custom', value: 'module-custom' },
    ]));
  });

  it('construit les identifiants de sanctions, tickets, suggestions et sondages', async () => {
    const store = makeStore({
      listSanctions: async () => [
        { id: 'abc123456789', caseNumber: 12, type: 'ban', userId: 'u1' },
        { id: 'def987654321', caseNumber: 0, type: 'warn', userId: 'u2' },
      ],
      listTickets: async () => [{ id: 'ticketabcdef123456', channelId: 'c1', subject: 'Aide', status: 'open' }],
      listSuggestions: async () => [{ id: 'suggestionABCD', status: 'open', content: 'Idee utile' }],
      listPolls: async () => [{ id: 'poll123', question: 'Votre avis ?', status: 'active' }],
    });
    const sanctions = await loadAutocompleteSource('sanctions', { botId: 'b1', guildId: 'g1', store });
    expect(sanctions.map((choice) => choice.value)).toEqual(['#12', '654321']);
    const tickets = await loadAutocompleteSource('tickets', { botId: 'b1', guildId: 'g1', store });
    expect(tickets).toEqual([{ name: '#123456 · Aide', value: '123456' }]);
    const suggestions = await loadAutocompleteSource('suggestions', { botId: 'b1', guildId: 'g1', store });
    expect(suggestions[0]).toEqual({ name: '#ABCD · open · Idee utile', value: 'abcd' });
    const polls = await loadAutocompleteSource('polls', { botId: 'b1', guildId: 'g1', store });
    expect(polls).toEqual([{ name: 'Votre avis ? · active', value: 'poll123' }]);
  });

  it('replie proprement sur erreur et timeout sans laisser de promesse non geree', async () => {
    const rejected = await runBoundedAutocomplete(async () => { throw new Error('db down'); }, '', { timeoutMs: 50 });
    expect(rejected).toEqual([]);
    const started = Date.now();
    const timedOut = await runBoundedAutocomplete(() => new Promise<AutocompleteChoice[]>(() => {}), '', { timeoutMs: 10 });
    expect(timedOut).toEqual([]);
    expect(Date.now() - started).toBeLessThan(250);
  });

  it('route les interactions autocomplete et repond toujours proprement', async () => {
    expect(findAutocompleteTarget('gestion-roles', 'supprimer-role', 'role')?.source).toBe('roles');
    expect(findAutocompleteTarget('dossiers', 'retirer', 'identifiant')?.source).toBe('sanctions');
    expect(findAutocompleteTarget('configuration', 'couper-module', 'module')?.source).toBe('modules');
    expect(findAutocompleteTarget('gestion-tickets', 'ticket-fermer2', 'identifiant')?.source).toBe('tickets');

    const respondTag = vi.fn(async () => undefined);
    const handledTag = await handleAutocompleteInteraction({
      isAutocomplete: () => true,
      guildId: 'g1',
      commandName: 'tag',
      options: { getSubcommand: () => null, getFocused: () => ({ name: 'nom', value: 'reg' }) },
      respond: respondTag,
    }, {
      botId: 'b1',
      store: makeStore({ listTags: async () => [{ name: 'regles', uses: 5 }, { name: 'autre', uses: 1 }] }),
    });
    expect(handledTag).toBe(true);
    expect(respondTag).toHaveBeenCalledWith([{ name: '#regles (5)', value: 'regles' }]);

    const respondRoles = vi.fn(async () => undefined);
    const handledRoles = await handleAutocompleteInteraction({
      isAutocomplete: () => true,
      guildId: 'g1',
      guild: { roles: { cache: { values: () => [{ name: 'Modérateur', position: 4 }, { name: 'Membre', position: 1 }] } } },
      commandName: 'gestion-roles',
      options: { getSubcommand: () => 'renommer-role', getFocused: () => ({ name: 'role', value: 'mod' }) },
      respond: respondRoles,
    }, { botId: 'b1', store: makeStore() });
    expect(handledRoles).toBe(true);
    expect(respondRoles).toHaveBeenCalledWith([{ name: 'Modérateur', value: 'Modérateur' }]);

    const respondError = vi.fn(async () => undefined);
    const handledError = await handleAutocompleteInteraction({
      isAutocomplete: () => true,
      guildId: 'g1',
      commandName: 'dossiers',
      options: { getSubcommand: () => 'retirer', getFocused: () => ({ name: 'identifiant', value: '#1' }) },
      respond: respondError,
    }, {
      botId: 'b1',
      timeoutMs: 20,
      store: makeStore({ listSanctions: async () => { throw new Error('boom'); } }),
    });
    expect(handledError).toBe(true);
    expect(respondError).toHaveBeenCalledWith([]);

    const respondUnknown = vi.fn(async () => undefined);
    const handledUnknown = await handleAutocompleteInteraction({
      isAutocomplete: () => true,
      guildId: 'g1',
      commandName: 'inconnue',
      options: { getSubcommand: () => null, getFocused: () => ({ name: 'x', value: '' }) },
      respond: respondUnknown,
    }, { botId: 'b1', store: makeStore() });
    expect(handledUnknown).toBe(true);
    expect(respondUnknown).toHaveBeenCalledWith([]);

    expect(await handleAutocompleteInteraction({ isAutocomplete: () => false }, { botId: 'b1', store: makeStore() })).toBe(false);
  });
});
