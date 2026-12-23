/**
 * V2-101 - Documentation bornee des 23 commandes slash ignorees.
 *
 * Discord accepte 100 commandes globales et 100 commandes par serveur.
 * Les commandes au-dela restent accessibles en prefixe et dans l aide ;
 * aucun alias n est retire. Ce module expose un diagnostic strict, sans secret.
 */
import type { SlashSyncPlan } from './slash-sync';

export const SLASH_LIMITS = { global: 100, perGuild: 100, subcommandsPerParent: 25 } as const;

/** Instantane documente le 2026-12-23 (V2-100/V2-101), ordre du plan de demarrage. */
export const SLASH_PREFIX_ONLY_DOCUMENTED: readonly string[] = [
  'annonce-idee',
  'evenement',
  'uuid',
  'outils-nombres',
  'procedure-ban',
  'procedure-unban',
  'procedure-signalement',
  'qui-contacter',
  'ou-est-le-panneau',
  'aide-vocal',
  'aide-giveaway',
  'aide-sondages',
  'aide-annonces',
  'aide-modmail',
  'aide-formulaires',
  'outils-finance',
  'tirage-au-sort',
  'melanger',
  'fibonacci',
  'nombre-premier',
  'ppcm',
  'hexadecimal',
  'romain',
];

export const SLASH_PREFIX_ONLY_COUNTS = {
  available: 435,
  unique: 223,
  global: 100,
  perGuild: 100,
  ignored: 23,
} as const;

const MAX_NAMES = 50;
const FALLBACK = 'prefixe+aide';
const REASON = 'au-dela de la limite Discord : 100 commandes globales + 100 par serveur';

export interface SlashDiagnostic {
  version: 'V2-101';
  source: 'runtime-plan' | 'documented-snapshot';
  documented: boolean;
  limits: { global: number; perGuild: number; subcommandsPerParent: number };
  counts: {
    available: number;
    unique: number;
    global: number;
    perGuild: number;
    ignored: number;
    duplicates: number;
    groupedSubcommands: number;
  };
  ignored: {
    count: number;
    names: string[];
    listTruncated: boolean;
    reason: string;
    fallback: string;
    aliasesPreserved: true;
    note: string;
  };
}

function sameNameSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const left = [...a].sort().join('|');
  const right = [...b].sort().join('|');
  return left === right;
}

/** Transforme un plan de synchronisation reel en diagnostic compact et sur. */
export function summarizeSlashPlan(plan: Pick<SlashSyncPlan, 'counts' | 'skipped'>): SlashDiagnostic {
  const names = plan.skipped.map((entry) => String(entry.name));
  return {
    version: 'V2-101',
    source: 'runtime-plan',
    documented: sameNameSet(names, SLASH_PREFIX_ONLY_DOCUMENTED),
    limits: { ...SLASH_LIMITS },
    counts: {
      available: plan.counts.available,
      unique: plan.counts.unique,
      global: plan.counts.global,
      perGuild: plan.counts.perGuild,
      ignored: plan.counts.skipped,
      duplicates: plan.counts.duplicates,
      groupedSubcommands: plan.counts.groupedSubcommands,
    },
    ignored: {
      count: names.length,
      names: names.slice(0, MAX_NAMES),
      listTruncated: names.length > MAX_NAMES,
      reason: REASON,
      fallback: FALLBACK,
      aliasesPreserved: true,
      note: 'Commandes accessibles en prefixe et dans l aide ; aucun alias ni compteur slash modifie.',
    },
  };
}

/** Documentation stable utilisee si aucun bot en ligne ne fournit de plan courant. */
export function documentedSlashDiagnostic(): SlashDiagnostic {
  return {
    version: 'V2-101',
    source: 'documented-snapshot',
    documented: true,
    limits: { ...SLASH_LIMITS },
    counts: { ...SLASH_PREFIX_ONLY_COUNTS, duplicates: 0, groupedSubcommands: 0 },
    ignored: {
      count: SLASH_PREFIX_ONLY_DOCUMENTED.length,
      names: [...SLASH_PREFIX_ONLY_DOCUMENTED],
      listTruncated: false,
      reason: REASON,
      fallback: FALLBACK,
      aliasesPreserved: true,
      note: 'Instantane documente ; les commandes restent accessibles en prefixe et dans l aide.',
    },
  };
}
