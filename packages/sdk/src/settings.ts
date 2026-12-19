import type { ModuleManifest } from './module';
import { ModuleContractError } from './module';

export interface SettingsIssue {
  path: string;
  message: string;
}

export type SettingsValidation<T = Record<string, unknown>> =
  | { ok: true; data: T; issues: [] }
  | { ok: false; data: null; issues: SettingsIssue[] };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function issuesOf(error: { issues: Array<{ path: Array<string | number>; message: string }> }): SettingsIssue[] {
  return error.issues.map((issue) => ({ path: issue.path.join('.') || '(racine)', message: issue.message }));
}

/**
 * Valide des réglages bruts contre le schéma du module, sans exception.
 * Sans schéma, un objet (ou une valeur absente → {}) est accepté tel quel.
 */
export function validateModuleSettings<T = Record<string, unknown>>(
  manifest: Pick<ModuleManifest, 'id' | 'settingsSchema'>,
  raw: unknown,
): SettingsValidation<T> {
  if (!manifest.settingsSchema) {
    if (raw === undefined || raw === null) return { ok: true, data: {} as T, issues: [] };
    if (!isRecord(raw)) {
      return { ok: false, data: null, issues: [{ path: '(racine)', message: 'objet de réglages attendu' }] };
    }
    return { ok: true, data: raw as T, issues: [] };
  }
  const parsed = manifest.settingsSchema.safeParse(raw ?? {});
  if (parsed.success) return { ok: true, data: parsed.data as T, issues: [] };
  return { ok: false, data: null, issues: issuesOf(parsed.error) };
}

/** Valide des réglages et lève une erreur explicite en cas d'invalidité. */
export function parseModuleSettings<T = Record<string, unknown>>(
  manifest: Pick<ModuleManifest, 'id' | 'settingsSchema'>,
  raw: unknown,
): T {
  const result = validateModuleSettings<T>(manifest, raw);
  if (!result.ok) {
    throw new ModuleContractError(manifest.id, 'réglages', result.issues.map((i) => `${i.path} : ${i.message}`));
  }
  return result.data;
}

/** Lecture tolérante : réglages valides, sinon valeurs par défaut du schéma, sinon {}. */
export function moduleSettingsOrDefaults<T = Record<string, unknown>>(
  manifest: Pick<ModuleManifest, 'id' | 'settingsSchema'>,
  raw: unknown,
): T {
  const result = validateModuleSettings<T>(manifest, raw);
  if (result.ok) return result.data;
  if (!manifest.settingsSchema) return {} as T;
  try {
    const defaults = manifest.settingsSchema.safeParse({});
    if (defaults.success) return defaults.data as T;
  } catch {
    // schéma qui lève à la lecture des valeurs par défaut : on retombe sur un objet vide
  }
  return {} as T;
}

/** Fusionne un patch puis revalide l'ensemble avant persistance. */
export function mergeModuleSettings<T = Record<string, unknown>>(
  manifest: Pick<ModuleManifest, 'id' | 'settingsSchema'>,
  current: unknown,
  patch: Record<string, unknown>,
): T {
  const base = moduleSettingsOrDefaults<Record<string, unknown>>(manifest, current);
  return parseModuleSettings<T>(manifest, { ...base, ...patch });
}
