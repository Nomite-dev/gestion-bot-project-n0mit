/** Contrôle de cohérence des parents slash regroupés (outils-finance, outils-dates, outils-nombres). */
import { SLASH_COMMAND_GROUPS, SLASH_SUBCOMMAND_LIMIT } from './slash-groups';
import type { SlashSyncPlan } from './slash-sync';

export const V264_SLASH_PARENTS = ['outils-finance', 'outils-dates', 'outils-nombres'] as const;

export type SlashCoherenceCode =
  | 'parent-inconnu'
  | 'absent'
  | 'doublon'
  | 'enfant-fuite'
  | 'description-vide'
  | 'options-invalides'
  | 'option-doublon'
  | 'option-inconnue'
  | 'limite-depassee';

export interface SlashCoherenceIssue {
  parent: string;
  code: SlashCoherenceCode;
  detail: string;
}

export interface SlashParentCoherence {
  parent: string;
  present: boolean;
  emitted: boolean;
  skipped: boolean;
  childrenExpected: number;
  optionsEmitted: number;
  issues: SlashCoherenceIssue[];
}

export interface SlashCoherenceReport {
  ok: boolean;
  skippedCount: number;
  parents: SlashParentCoherence[];
  issues: SlashCoherenceIssue[];
}

type PlanForCoherence = Pick<SlashSyncPlan, 'global' | 'perGuild' | 'skipped'>;
type JsonObject = Record<string, unknown>;

function asObject(value: unknown): JsonObject | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonObject) : null;
}

function nameOf(value: unknown): string | null {
  const object = asObject(value);
  const name = object?.name;
  return typeof name === 'string' && name.trim() ? name.trim() : null;
}

export function checkSlashParentCoherence(
  plan: PlanForCoherence,
  parents: readonly string[] = V264_SLASH_PARENTS,
): SlashCoherenceReport {
  const emittedPayloads = new Map<string, unknown>();
  const emittedNames: string[] = [];
  for (const payload of [...plan.global, ...plan.perGuild]) {
    const name = nameOf(payload);
    if (!name) continue;
    emittedNames.push(name);
    if (!emittedPayloads.has(name)) emittedPayloads.set(name, payload);
  }
  const skippedNames = plan.skipped.map((item) => item.name);
  const listedNames = [...emittedNames, ...skippedNames];
  const occurrences = new Map<string, number>();
  for (const name of listedNames) occurrences.set(name, (occurrences.get(name) ?? 0) + 1);

  const issues: SlashCoherenceIssue[] = [];
  const parentReports: SlashParentCoherence[] = [];

  for (const parent of parents) {
    const group = SLASH_COMMAND_GROUPS.find((candidate) => candidate.parent === parent);
    const local: SlashCoherenceIssue[] = [];
    const add = (code: SlashCoherenceCode, detail: string) => local.push({ parent, code, detail });
    if (!group) {
      add('parent-inconnu', 'Parent absent de SLASH_COMMAND_GROUPS.');
      continue;
    }
    const occurrence = occurrences.get(parent) ?? 0;
    const emitted = emittedPayloads.has(parent);
    const skipped = skippedNames.includes(parent);
    if (occurrence === 0) add('absent', 'Parent absent du plan global, par serveur et des ignorées.');
    if (occurrence > 1) add('doublon', 'Parent présent ' + occurrence + ' fois dans le plan.');

    for (const child of group.children) {
      if (listedNames.includes(child)) add('enfant-fuite', 'Enfant encore exposé en top-level : ' + child);
    }

    let optionsEmitted = 0;
    if (emitted) {
      const payload = asObject(emittedPayloads.get(parent));
      const description = typeof payload?.description === 'string' ? payload.description.trim() : '';
      if (!description || description.length > 100) add('description-vide', 'Description absente ou de plus de 100 caractères.');
      const options = Array.isArray(payload?.options) ? payload.options : [];
      optionsEmitted = options.length;
      if (options.length > SLASH_SUBCOMMAND_LIMIT) add('limite-depassee', 'Plus de ' + SLASH_SUBCOMMAND_LIMIT + ' sous-commandes.');
      const seen = new Set<string>();
      for (const option of options) {
        const object = asObject(option);
        const name = typeof object?.name === 'string' ? object.name : '';
        const optDescription = typeof object?.description === 'string' ? object.description.trim() : '';
        if (!name || !optDescription || object?.type !== 1) {
          add('options-invalides', 'Sous-commande invalide : ' + (name || 'sans nom'));
          continue;
        }
        if (seen.has(name)) add('option-doublon', 'Sous-commande en double : ' + name);
        seen.add(name);
        if (!group.children.includes(name)) add('option-inconnue', 'Sous-commande hors groupe : ' + name);
      }
      if (options.length === 0) add('options-invalides', 'Parent publié sans aucune sous-commande.');
    }

    parentReports.push({
      parent,
      present: occurrence > 0,
      emitted,
      skipped,
      childrenExpected: group.children.length,
      optionsEmitted,
      issues: local,
    });
    issues.push(...local);
  }

  return { ok: issues.length === 0, skippedCount: plan.skipped.length, parents: parentReports, issues };
}
