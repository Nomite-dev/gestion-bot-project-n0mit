import {
  commandVisibility,
  searchCommandCatalog,
  summarizeCommandCatalog,
  type CommandCatalogEntry,
  type CommandPermissionLevel,
  type CommandStatus,
  type CommandVisibility,
} from '../../../../packages/core/src/command-catalog';

export interface CommandExplorerFilter {
  text?: string;
  category?: string;
  permission?: CommandPermissionLevel | '';
  status?: CommandStatus | '';
  module?: string;
  visibility?: CommandVisibility | 'all';
}

export interface ModuleBreakdown {
  id: string;
  commands: number;
  implemented: number;
  preview: number;
  planned: number;
  categories: string[];
}

/** Filtre multi-critères du panel, adossé au référentiel unique du core. */
export function filterCommands(entries: CommandCatalogEntry[], filter: CommandExplorerFilter): CommandCatalogEntry[] {
  return searchCommandCatalog(entries, {
    text: filter.text,
    category: filter.category || undefined,
    permission: filter.permission || undefined,
    status: filter.status || undefined,
    module: filter.module || undefined,
    visibility: filter.visibility,
  });
}

export function listCategories(entries: CommandCatalogEntry[]): string[] {
  return [...new Set(entries.map((entry) => entry.category))].sort((a, b) => a.localeCompare(b));
}

export function countByVisibility(entries: CommandCatalogEntry[]): { primary: number; secondary: number } {
  let primary = 0;
  let secondary = 0;
  for (const entry of entries) {
    if (commandVisibility(entry) === 'primary') primary += 1;
    else secondary += 1;
  }
  return { primary, secondary };
}

export function listModules(entries: CommandCatalogEntry[]): string[] {
  return [...new Set(entries.map((entry) => entry.module))].sort((a, b) => a.localeCompare(b));
}

export function moduleBreakdown(entries: CommandCatalogEntry[]): ModuleBreakdown[] {
  const modules = new Map<string, ModuleBreakdown>();
  for (const entry of entries) {
    const current = modules.get(entry.module) ?? { id: entry.module, commands: 0, implemented: 0, preview: 0, planned: 0, categories: [] };
    current.commands += 1;
    current[entry.status] += 1;
    if (!current.categories.includes(entry.category)) current.categories.push(entry.category);
    modules.set(entry.module, current);
  }
  return [...modules.values()]
    .map((item) => ({ ...item, categories: item.categories.sort((a, b) => a.localeCompare(b)) }))
    .sort((a, b) => b.commands - a.commands || a.id.localeCompare(b.id));
}

export interface DashboardAlignment {
  total: number;
  slash: number;
  labels: string[];
  aligned: boolean;
}

/** Vérifie que les compteurs affichés par le tableau de bord collent au résumé du référentiel. */
export function checkCounterAlignment(entries: CommandCatalogEntry[]): DashboardAlignment {
  const summary = summarizeCommandCatalog(entries);
  const labels = [
    summary.total + ' commandes',
    summary.slash + ' slash',
    summary.byStatus.implemented + ' implémentées',
    summary.byStatus.preview + ' aperçu',
    summary.byStatus.planned + ' à venir',
  ];
  const aligned = summary.total === entries.length && summary.slash <= summary.total && summary.byStatus.implemented + summary.byStatus.preview + summary.byStatus.planned === summary.total;
  return { total: summary.total, slash: summary.slash, labels, aligned };
}
