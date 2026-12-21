export type CommandStatus = 'implemented' | 'preview' | 'planned';
/** Commandes principales mises en avant dans l'aide et le catalogue ; les gadgets sont secondaires. */
export type CommandVisibility = 'primary' | 'secondary';
export type CommandPermissionLevel = 'member' | 'moderator' | 'admin' | 'owner' | 'custom';

export interface CatalogOption {
  name: string;
  description?: string;
  type?: string;
  required?: boolean;
}

export interface CatalogCommandInput {
  name: string;
  visibility?: CommandVisibility;
  category: string;
  description: string;
  alias?: string[];
  permission?: bigint | string | null;
  owner?: boolean;
  options?: CatalogOption[];
  module?: string;
  status?: CommandStatus;
}

export interface CommandCatalogEntry {
  name: string;
  category: string;
  description: string;
  aliases: string[];
  usage: string;
  permissionLevel: CommandPermissionLevel;
  permissionLabel: string;
  permissionBits: string | null;
  status: CommandStatus;
  module: string;
  options: CatalogOption[];
  slash: boolean;
  visibility?: CommandVisibility;
}

/** Catégories dont seuls les services indispensables restent visibles au premier niveau. */
export const SECONDARY_CATEGORIES: readonly string[] = ['Outils', 'Jeux'];
/** Services utiles à un serveur qui restent en tête malgré leur catégorie Outils. */
export const PRIMARY_UTILITY_COMMANDS: readonly string[] = ['aide', 'help', 'ping', 'infos', 'uptime', 'invite', 'horloge'];

/** Commandes purement informatives, guides ou procédures : repliées hors de la vue principale de l’aide. */
export const INFORMATIVE_COMMANDS: readonly string[] = ['commandes-utiles', 'comment-ticket', 'comment-signaler', 'bonnes-pratiques', 'securite-compte', 'regles-automod', 'regles-antiraid', 'guide-roles', 'guide-salons', 'guide-logs', 'guide-bienvenue', 'guide-tickets', 'invitation-bot', 'permissions-recommandees', 'premium', 'changelog', 'statut'];

/** Motifs de commandes d’aide/guide reléguées hors vue principale sans casser leur accès. */
export const INFORMATIVE_COMMAND_RE = /^(?:aide-|guide-|procedure-|comment-|regles-)/;

export function isInformativeCommand(name: string): boolean {
  return INFORMATIVE_COMMANDS.includes(name) || INFORMATIVE_COMMAND_RE.test(name);
}

/** Classe une commande : gadgets, conversions et guides sont repliés hors vue principale. */
export function commandVisibility(input: { name: string; category: string; visibility?: CommandVisibility }): CommandVisibility {
  if (input.visibility) return input.visibility;
  if (isInformativeCommand(input.name)) return 'secondary';
  if (!SECONDARY_CATEGORIES.includes(input.category)) return 'primary';
  return PRIMARY_UTILITY_COMMANDS.includes(input.name) ? 'primary' : 'secondary';
}

export interface CommandCatalogOptions {
  prefix?: string;
  module?: string;
  moduleOverrides?: Record<string, string>;
  statusOverrides?: Record<string, CommandStatus>;
  usageOverrides?: Record<string, string>;
}

export interface CommandCatalogAudit {
  total: number;
  duplicateNames: string[];
  duplicateAliases: Array<{ alias: string; first: string; second: string }>;
  deadAliases: Array<{ command: string; alias: string; owner: string }>;
  unknownPermission: Array<{ command: string; bits: string }>;
  missingFields: string[];
}

export interface CommandCatalogSummary {
  total: number;
  slash: number;
  byStatus: Record<CommandStatus, number>;
  byPermission: Record<CommandPermissionLevel, number>;
  byCategory: Array<{ name: string; count: number }>;
}

/** Bits Discord utiles aux commandes du bot (aucune dépendance discord.js dans core). */
export const DISCORD_PERMISSION_BITS = {
  CreateInstantInvite: 1n,
  KickMembers: 2n,
  BanMembers: 4n,
  Administrator: 8n,
  ManageChannels: 16n,
  ManageGuild: 32n,
  ViewAuditLog: 128n,
  ManageMessages: 8192n,
  ManageRoles: 268435456n,
  ManageWebhooks: 536870912n,
  ManageNicknames: 134217728n,
  ManageEvents: 8589934592n,
  ManageThreads: 274877906944n,
  ManageEmojisAndStickers: 1073741824n,
  ModerateMembers: 1099511627776n,
} as const;

export type DiscordPermissionName = keyof typeof DISCORD_PERMISSION_BITS;

export const DISCORD_PERMISSION_LABELS: Record<DiscordPermissionName, string> = {
  CreateInstantInvite: 'Créer une invitation',
  KickMembers: 'Expulser des membres',
  BanMembers: 'Bannir des membres',
  Administrator: 'Administrateur',
  ManageChannels: 'Gérer les salons',
  ManageGuild: 'Gérer le serveur',
  ViewAuditLog: 'Voir les journaux d’audit',
  ManageMessages: 'Gérer les messages',
  ManageRoles: 'Gérer les rôles',
  ManageWebhooks: 'Gérer les webhooks',
  ManageNicknames: 'Gérer les pseudonymes',
  ManageEvents: 'Gérer les événements',
  ManageThreads: 'Gérer les fils',
  ManageEmojisAndStickers: 'Gérer les emojis et stickers',
  ModerateMembers: 'Exclure temporairement des membres',
};

const ADMIN_BITS = new Set<DiscordPermissionName>([
  'Administrator', 'ManageGuild', 'ManageRoles', 'ManageChannels', 'ManageNicknames', 'ManageWebhooks', 'ManageEvents', 'ManageEmojisAndStickers',
]);
const MODERATION_BITS = new Set<DiscordPermissionName>([
  'KickMembers', 'BanMembers', 'ManageMessages', 'ModerateMembers', 'ManageThreads', 'ViewAuditLog',
]);

function normalizeBits(permission: bigint | string | number | null | undefined): bigint | null {
  if (permission === null || permission === undefined || permission === '' || permission === 0) return null;
  if (typeof permission === 'number') return permission === 0 ? null : BigInt(permission);
  if (typeof permission === 'bigint') return permission === 0n ? null : permission;
  if (permission === '0') return null;
  try {
    const parsed = BigInt(permission);
    return parsed === 0n ? null : parsed;
  } catch {
    return null;
  }
}

function permissionNames(bits: bigint): DiscordPermissionName[] {
  return (Object.entries(DISCORD_PERMISSION_BITS) as Array<[DiscordPermissionName, bigint]>)
    .filter(([, bit]) => (bits & bit) === bit)
    .map(([name]) => name);
}

export function permissionLabel(permission: bigint | string | null | undefined, owner = false): string {
  if (owner) return 'Propriétaire du bot';
  const bits = normalizeBits(permission);
  if (!bits) return 'Tout membre';
  const names = permissionNames(bits);
  if (!names.length) return 'Permission ' + bits.toString();
  return names.map((name) => DISCORD_PERMISSION_LABELS[name]).join(' + ');
}

export function permissionLevel(permission: bigint | string | null | undefined, owner = false): CommandPermissionLevel {
  if (owner) return 'owner';
  const bits = normalizeBits(permission);
  if (!bits) return 'member';
  const names = permissionNames(bits);
  if (!names.length) return 'custom';
  if (names.some((name) => ADMIN_BITS.has(name))) return 'admin';
  if (names.some((name) => MODERATION_BITS.has(name))) return 'moderator';
  return 'member';
}

export function buildCommandUsage(name: string, options: CatalogOption[] = [], prefix = '/'): string {
  const parts = options.map((option) => option.required ? '<' + option.name + '>' : '[' + option.name + ']');
  return prefix + name + (parts.length ? ' ' + parts.join(' ') : '');
}

export function buildCommandCatalog(commands: CatalogCommandInput[], options: CommandCatalogOptions = {}): CommandCatalogEntry[] {
  const prefix = options.prefix ?? '/';
  return commands.map((command) => {
    const opts = command.options ?? [];
    const bits = normalizeBits(command.permission);
    const status = command.status ?? options.statusOverrides?.[command.name] ?? 'implemented';
    return {
      name: command.name,
      category: command.category,
      description: command.description,
      aliases: [...(command.alias ?? [])],
      usage: options.usageOverrides?.[command.name] ?? buildCommandUsage(command.name, opts, prefix),
      permissionLevel: permissionLevel(command.permission, Boolean(command.owner)),
      permissionLabel: permissionLabel(command.permission, Boolean(command.owner)),
      permissionBits: bits ? bits.toString() : null,
      status,
      module: command.module ?? options.moduleOverrides?.[command.name] ?? options.module ?? 'bot',
      options: opts.map((option) => ({ ...option })),
      slash: true,
      visibility: commandVisibility(command),
    };
  });
}

/** Détecte doublons, alias morts (masqués par une commande réelle) et permissions inconnues. */
export function auditCommandCatalog(entries: CommandCatalogEntry[]): CommandCatalogAudit {
  const names = new Set<string>();
  const aliases = new Map<string, string>();
  const duplicateNames: string[] = [];
  const duplicateAliases: Array<{ alias: string; first: string; second: string }> = [];
  const deadAliases: Array<{ command: string; alias: string; owner: string }> = [];
  const unknownPermission: Array<{ command: string; bits: string }> = [];
  const missingFields: string[] = [];

  for (const entry of entries) {
    if (!entry.name.trim() || !entry.category.trim() || !entry.description.trim()) missingFields.push(entry.name || '(sans nom)');
    if (names.has(entry.name)) duplicateNames.push(entry.name);
    names.add(entry.name);
    if (entry.permissionLevel === 'custom' && entry.permissionBits) unknownPermission.push({ command: entry.name, bits: entry.permissionBits });
  }

  for (const entry of entries) {
    for (const alias of entry.aliases) {
      if (alias === entry.name) continue;
      const realOwner = names.has(alias) ? alias : undefined;
      if (realOwner) {
        deadAliases.push({ command: entry.name, alias, owner: realOwner });
        continue;
      }
      const first = aliases.get(alias);
      if (first && first !== entry.name) {
        duplicateAliases.push({ alias, first, second: entry.name });
        continue;
      }
      aliases.set(alias, entry.name);
    }
  }

  return { total: entries.length, duplicateNames, duplicateAliases, deadAliases, unknownPermission, missingFields };
}

export function summarizeCommandCatalog(entries: CommandCatalogEntry[]): CommandCatalogSummary {
  const byStatus: Record<CommandStatus, number> = { implemented: 0, preview: 0, planned: 0 };
  const byPermission: Record<CommandPermissionLevel, number> = { member: 0, moderator: 0, admin: 0, owner: 0, custom: 0 };
  const categories = new Map<string, number>();
  let slash = 0;
  for (const entry of entries) {
    byStatus[entry.status] += 1;
    byPermission[entry.permissionLevel] += 1;
    categories.set(entry.category, (categories.get(entry.category) ?? 0) + 1);
    if (entry.slash) slash += 1;
  }
  return {
    total: entries.length,
    slash,
    byStatus,
    byPermission,
    byCategory: [...categories.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
  };
}

/** Recherche multi-critères partagée par le bot et le panneau. */
export function searchCommandCatalog(entries: CommandCatalogEntry[], query: { text?: string; category?: string; permission?: CommandPermissionLevel; status?: CommandStatus; module?: string; visibility?: CommandVisibility | 'all' }): CommandCatalogEntry[] {
  const needle = (query.text ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return entries.filter((entry) => {
    if (query.category && entry.category !== query.category) return false;
    if (query.permission && entry.permissionLevel !== query.permission) return false;
    if (query.status && entry.status !== query.status) return false;
    if (query.module && entry.module !== query.module) return false;
    if (query.visibility && query.visibility !== 'all' && commandVisibility(entry) !== query.visibility) return false;
    if (!needle) return true;
    const haystack = [entry.name, entry.description, entry.usage, ...entry.aliases].join(' ').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return haystack.includes(needle);
  });
}
