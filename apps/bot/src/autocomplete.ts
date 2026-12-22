import { prisma } from '@nomite/database';
import { resolveGroupedSlashCommand } from './slash-groups';

/** Limite Discord pour les choix d'autocompletion. */
export const AUTOCOMPLETE_LIMIT = 25;
/** Delai de repli pour ne jamais laisser Discord sans reponse. */
export const AUTOCOMPLETE_TIMEOUT_MS = 800;

export type AutocompleteSourceId = 'roles' | 'tags' | 'sanctions' | 'tickets' | 'modules' | 'suggestions' | 'polls';

export interface AutocompleteChoice {
  name: string;
  value: string;
}

export interface AutocompleteTarget {
  command: string;
  option: string;
  source: AutocompleteSourceId;
  subcommand?: string;
}

export const AUTOCOMPLETE_TARGETS: readonly AutocompleteTarget[] = [
  { command: 'tag', option: 'nom', source: 'tags' },
  { command: 'delrole', option: 'role', source: 'roles' },
  { command: 'renamerole', option: 'role', source: 'roles' },
  { command: 'rolecolor', option: 'role', source: 'roles' },
  { command: 'rolehoist', option: 'role', source: 'roles' },
  { command: 'rolemention', option: 'role', source: 'roles' },
  { command: 'supprimer-role', option: 'role', source: 'roles' },
  { command: 'renommer-role', option: 'role', source: 'roles' },
  { command: 'couleur-role', option: 'role', source: 'roles' },
  { command: 'couper-module', option: 'module', source: 'modules' },
  { command: 'close', option: 'identifiant', source: 'tickets' },
  { command: 'ticket-fermer2', option: 'identifiant', source: 'tickets' },
  { command: 'dossiers', subcommand: 'retirer', option: 'identifiant', source: 'sanctions' },
  { command: 'suggestions', subcommand: 'traiter', option: 'identifiant', source: 'suggestions' },
  { command: 'suggestions', subcommand: 'commenter', option: 'identifiant', source: 'suggestions' },
  { command: 'sondage-resultats', option: 'identifiant', source: 'polls' },
];

export const DEFAULT_MODULE_IDS: readonly string[] = [
  'accueil', 'antiraid', 'automod', 'embed-studio', 'giveaways', 'journal', 'logs', 'niveau',
  'ping', 'rappels', 'reglement', 'roles', 'sanctions', 'school-rp', 'sondages', 'starboard',
  'suggestions', 'support-tickets', 'tickets', 'verification', 'vocal-temp', 'welcome',
];

export interface AutocompleteStore {
  listTags(botId: string, guildId: string): Promise<Array<{ name: string; uses?: number }>>;
  listSanctions(botId: string, guildId: string): Promise<Array<{ id: string; caseNumber: number; type: string; userId: string }>>;
  listTickets(botId: string, guildId: string): Promise<Array<{ id: string; channelId: string; subject: string; status: string }>>;
  listSuggestions(botId: string, guildId: string): Promise<Array<{ id: string; status: string; content: string }>>;
  listPolls(botId: string, guildId: string): Promise<Array<{ id: string; question: string; status: string }>>;
  listModules(botId: string): Promise<Array<{ name: string; enabled: boolean }>>;
}

type DbLike = {
  tag: { findMany: (args: unknown) => Promise<unknown> };
  sanction: { findMany: (args: unknown) => Promise<unknown> };
  ticket: { findMany: (args: unknown) => Promise<unknown> };
  suggestion: { findMany: (args: unknown) => Promise<unknown> };
  pollRecord: { findMany: (args: unknown) => Promise<unknown> };
  botModule: { findMany: (args: unknown) => Promise<unknown> };
};

const db = prisma as unknown as DbLike;

export const PRISMA_AUTOCOMPLETE_STORE: AutocompleteStore = {
  async listTags(botId, guildId) {
    const rows = await db.tag.findMany({ where: { botId, guildId }, orderBy: { uses: 'desc' }, take: 100, select: { name: true, uses: true } }).catch(() => []);
    return Array.isArray(rows) ? rows as Array<{ name: string; uses?: number }> : [];
  },
  async listSanctions(botId, guildId) {
    const rows = await db.sanction.findMany({ where: { botId, guildId }, orderBy: { createdAt: 'desc' }, take: 80, select: { id: true, caseNumber: true, type: true, userId: true } }).catch(() => []);
    return Array.isArray(rows) ? rows as Array<{ id: string; caseNumber: number; type: string; userId: string }> : [];
  },
  async listTickets(botId, guildId) {
    const rows = await db.ticket.findMany({ where: { botId, guildId, status: 'open' }, orderBy: { createdAt: 'desc' }, take: 80, select: { id: true, channelId: true, subject: true, status: true } }).catch(() => []);
    return Array.isArray(rows) ? rows as Array<{ id: string; channelId: string; subject: string; status: string }> : [];
  },
  async listSuggestions(botId, guildId) {
    const rows = await db.suggestion.findMany({ where: { botId, guildId }, orderBy: { createdAt: 'desc' }, take: 80, select: { id: true, status: true, content: true } }).catch(() => []);
    return Array.isArray(rows) ? rows as Array<{ id: string; status: string; content: string }> : [];
  },
  async listPolls(botId, guildId) {
    const rows = await db.pollRecord.findMany({ where: { botId, guildId }, orderBy: { createdAt: 'desc' }, take: 50, select: { id: true, question: true, status: true } }).catch(() => []);
    return Array.isArray(rows) ? rows as Array<{ id: string; question: string; status: string }> : [];
  },
  async listModules(botId) {
    const rows = await db.botModule.findMany({ where: { botId }, orderBy: { name: 'asc' }, take: 80, select: { name: true, enabled: true } }).catch(() => []);
    return Array.isArray(rows) ? rows as Array<{ name: string; enabled: boolean }> : [];
  },
};

export function normalizeAutocompleteText(input: string): string {
  return String(input ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

export function filterAutocompleteChoices(choices: readonly AutocompleteChoice[], query: string, limit = AUTOCOMPLETE_LIMIT): AutocompleteChoice[] {
  const safeLimit = Math.max(1, Math.min(AUTOCOMPLETE_LIMIT, Number.isFinite(limit) ? Math.floor(limit) : AUTOCOMPLETE_LIMIT));
  const needle = normalizeAutocompleteText(query);
  const seen = new Set<string>();
  const ranked: Array<{ choice: AutocompleteChoice; rank: number; index: number }> = [];
  choices.forEach((raw, index) => {
    if (!raw || typeof raw.name !== 'string' || typeof raw.value !== 'string') return;
    const name = raw.name.replace(/\s+/g, ' ').trim().slice(0, 100);
    const value = raw.value.trim().slice(0, 100);
    if (!name || !value) return;
    const haystackName = normalizeAutocompleteText(name);
    const haystackValue = normalizeAutocompleteText(value);
    if (needle && !haystackName.includes(needle) && !haystackValue.includes(needle)) return;
    if (seen.has(value)) return;
    seen.add(value);
    ranked.push({ choice: { name, value }, rank: needle && (haystackName.startsWith(needle) || haystackValue.startsWith(needle)) ? 0 : 1, index });
  });
  ranked.sort((a, b) => a.rank - b.rank || a.index - b.index);
  return ranked.slice(0, safeLimit).map((entry) => entry.choice);
}

export async function runBoundedAutocomplete(
  loader: () => Promise<readonly AutocompleteChoice[]> | readonly AutocompleteChoice[],
  query: string,
  options: { limit?: number; timeoutMs?: number } = {},
): Promise<AutocompleteChoice[]> {
  const limit = Math.max(1, Math.min(AUTOCOMPLETE_LIMIT, Number.isFinite(options.limit ?? AUTOCOMPLETE_LIMIT) ? Math.floor(options.limit ?? AUTOCOMPLETE_LIMIT) : AUTOCOMPLETE_LIMIT));
  const timeoutMs = Math.max(1, Math.min(5000, Number.isFinite(options.timeoutMs ?? AUTOCOMPLETE_TIMEOUT_MS) ? Math.floor(options.timeoutMs ?? AUTOCOMPLETE_TIMEOUT_MS) : AUTOCOMPLETE_TIMEOUT_MS));
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const loaded = Promise.resolve()
      .then(loader)
      .then((rows) => (Array.isArray(rows) ? filterAutocompleteChoices(rows, query, limit) : []))
      .catch(() => []);
    const deadline = new Promise<AutocompleteChoice[]>((resolve) => {
      timer = setTimeout(() => resolve([]), timeoutMs);
    });
    return await Promise.race([loaded, deadline]);
  } catch {
    return [];
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface AutocompleteSourceContext {
  botId: string;
  guildId: string;
  guild?: unknown;
  knownModules?: readonly string[];
  store: AutocompleteStore;
}

export function findAutocompleteTarget(commandName: string, subcommand: string | null | undefined, focusedName: string): AutocompleteTarget | undefined {
  const resolved = subcommand ? resolveGroupedSlashCommand(commandName, subcommand) ?? commandName : commandName;
  return AUTOCOMPLETE_TARGETS.find((target) => target.command === resolved && target.option === focusedName && (!target.subcommand || target.subcommand === subcommand));
}

export async function loadAutocompleteSource(source: AutocompleteSourceId, input: AutocompleteSourceContext): Promise<AutocompleteChoice[]> {
  switch (source) {
    case 'roles': {
      const guild = input.guild as { roles?: { cache?: { values?: () => Iterable<{ name?: unknown; position?: unknown }> } } } | undefined;
      const cache = guild?.roles?.cache;
      const roles = typeof cache?.values === 'function' ? Array.from(cache.values()) : [];
      return roles
        .filter((role) => typeof role.name === 'string' && role.name && role.name !== '@everyone')
        .sort((a, b) => Number(b.position ?? 0) - Number(a.position ?? 0))
        .map((role) => ({ name: String(role.name), value: String(role.name) }));
    }
    case 'tags': {
      const rows = await input.store.listTags(input.botId, input.guildId).catch(() => []);
      return rows.map((row) => ({ name: '#' + String(row.name) + (row.uses ? ' (' + row.uses + ')' : ''), value: String(row.name) }));
    }
    case 'sanctions': {
      const rows = await input.store.listSanctions(input.botId, input.guildId).catch(() => []);
      return rows.map((row) => {
        const short = String(row.id ?? '').slice(-6);
        const value = Number(row.caseNumber) > 0 ? '#' + row.caseNumber : short;
        return { name: (Number(row.caseNumber) > 0 ? '#' + row.caseNumber : '#' + short) + ' · ' + String(row.type) + ' · ' + String(row.userId), value };
      });
    }
    case 'tickets': {
      const rows = await input.store.listTickets(input.botId, input.guildId).catch(() => []);
      return rows.map((row) => {
        const short = String(row.id ?? '').slice(-6).toLowerCase();
        return { name: '#' + short.toUpperCase() + ' · ' + String(row.subject || row.channelId), value: short };
      });
    }
    case 'suggestions': {
      const rows = await input.store.listSuggestions(input.botId, input.guildId).catch(() => []);
      return rows.map((row) => {
        const short = String(row.id ?? '').slice(-4);
        return { name: '#' + short.toUpperCase() + ' · ' + String(row.status) + ' · ' + String(row.content ?? '').replace(/\s+/g, ' ').slice(0, 60), value: short.toLowerCase() };
      });
    }
    case 'polls': {
      const rows = await input.store.listPolls(input.botId, input.guildId).catch(() => []);
      return rows.map((row) => ({ name: String(row.question ?? '').replace(/\s+/g, ' ').slice(0, 70) + ' · ' + String(row.status), value: String(row.id) }));
    }
    case 'modules': {
      const rows = await input.store.listModules(input.botId).catch(() => []);
      const states = new Map(rows.map((row) => [normalizeAutocompleteText(row.name), Boolean(row.enabled)]));
      const names = new Set<string>();
      for (const raw of [...DEFAULT_MODULE_IDS, ...(input.knownModules ?? []), ...rows.map((row) => row.name)]) {
        const name = String(raw ?? '').trim().toLowerCase();
        if (name) names.add(name);
      }
      return [...names].sort().map((name) => {
        const enabled = states.get(normalizeAutocompleteText(name));
        return { name: name + (enabled === undefined ? '' : enabled ? ' · actif' : ' · coupe'), value: name };
      });
    }
  }
}

export interface HandleAutocompleteOptions {
  botId: string;
  knownModules?: readonly string[];
  store?: AutocompleteStore;
  timeoutMs?: number;
}

export async function handleAutocompleteInteraction(interaction: any, options: HandleAutocompleteOptions): Promise<boolean> {
  if (typeof interaction?.isAutocomplete !== 'function' || !interaction.isAutocomplete()) return false;
  const respond = async (choices: AutocompleteChoice[]) => {
    try { await interaction.respond(choices); } catch { /* interaction expiree ou deja repondue */ }
  };
  try {
    const guildId = String(interaction.guildId ?? interaction.guild?.id ?? '').trim();
    if (!guildId) {
      await respond([]);
      return true;
    }
    const commandName = String(interaction.commandName ?? '');
    let subcommand: string | null = null;
    try {
      if (interaction.options && typeof interaction.options.getSubcommand === 'function') {
        subcommand = interaction.options.getSubcommand(false) ?? null;
      }
    } catch { /* pas de sous-commande */ }
    let focusedName = '';
    let query = '';
    try {
      const focused = interaction.options && typeof interaction.options.getFocused === 'function' ? interaction.options.getFocused(true) : null;
      if (focused && typeof focused === 'object') {
        focusedName = String((focused as { name?: unknown }).name ?? '');
        query = String((focused as { value?: unknown }).value ?? '');
      } else if (typeof focused === 'string') {
        query = focused;
      }
    } catch { /* option non focalisee */ }
    if (!focusedName) {
      await respond([]);
      return true;
    }
    const target = findAutocompleteTarget(commandName, subcommand, focusedName);
    if (!target) {
      await respond([]);
      return true;
    }
    const store = options.store ?? PRISMA_AUTOCOMPLETE_STORE;
    const choices = await runBoundedAutocomplete(
      () => loadAutocompleteSource(target.source, { botId: options.botId, guildId, guild: interaction.guild, knownModules: options.knownModules, store }),
      query,
      { timeoutMs: options.timeoutMs },
    );
    await respond(choices);
    return true;
  } catch {
    await respond([]);
    return true;
  }
}
