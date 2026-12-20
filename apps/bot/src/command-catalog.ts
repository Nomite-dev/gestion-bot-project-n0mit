import { auditCommandCatalog, buildCommandCatalog, summarizeCommandCatalog, type CommandCatalogAudit, type CommandCatalogEntry, type CommandCatalogSummary } from '@nomite/core';
import { REGISTRY } from './commands';
import { SUBGROUPS, type SubGroup } from './help';

/** Statuts vérifiés : rolemenu est désormais implémenté (préfixe, slash et menu à sélection), plus aucune commande n'est en aperçu. */
export const COMMAND_STATUS_OVERRIDES = {} as const;

/**
 * Ancien registre de niveaux (module historique « niveaux ») vs nouveau module autonome « niveau » :
 * le nom de commande reste réservé au bot historique, le module expose « /progression ».
 */
export const LEGACY_MODULE_ALIASES: Record<string, string> = { niveau: 'bot:niveaux', topniveau: 'bot:niveaux', stats: 'bot:niveaux', 'stats-messages': 'bot:niveaux' };

export function botCommandCatalog(): CommandCatalogEntry[] {
  return buildCommandCatalog(REGISTRY.all(), {
    module: 'bot',
    statusOverrides: COMMAND_STATUS_OVERRIDES,
    moduleOverrides: LEGACY_MODULE_ALIASES,
  });
}

export function botCommandAudit(): CommandCatalogAudit {
  return auditCommandCatalog(botCommandCatalog());
}

export function botCommandSummary(): CommandCatalogSummary {
  return summarizeCommandCatalog(botCommandCatalog());
}

export interface HelpCoverageAudit {
  unknownInHelp: string[];
  missingFromSubgroups: string[];
  coveredBySubgroups: number;
}

/** Compare les sous-familles d'aide au référentiel réel. */
export function auditHelpCoverage(entries: CommandCatalogEntry[], subgroups: Record<string, SubGroup[]> = SUBGROUPS): HelpCoverageAudit {
  const names = new Set(entries.map((entry) => entry.name));
  const referenced = new Set<string>();
  const unknown = new Set<string>();
  for (const groups of Object.values(subgroups)) {
    for (const group of groups) {
      for (const name of group.names) {
        referenced.add(name);
        if (!names.has(name)) unknown.add(name);
      }
    }
  }
  return {
    unknownInHelp: [...unknown].sort(),
    missingFromSubgroups: entries.map((entry) => entry.name).filter((name) => !referenced.has(name)).sort(),
    coveredBySubgroups: entries.filter((entry) => referenced.has(entry.name)).length,
  };
}
