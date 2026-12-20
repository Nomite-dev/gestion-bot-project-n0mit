import type { ZodType } from 'zod';

export interface ConfigDiffEntry {
  path: string;
  kind: 'added' | 'changed' | 'removed';
  before: unknown;
  after: unknown;
}

export interface ImpactContext {
  memberCount?: number;
  channelCount?: number;
  riskyPaths?: string[];
}

export interface ImpactEstimate {
  changedFields: number;
  affectedMembers: number;
  affectedChannels: number;
  risk: 'low' | 'medium' | 'high';
  notes: string[];
}

export interface ConfigPreview<T> {
  ok: boolean;
  errors: string[];
  before: T | null;
  after: T | null;
  diff: ConfigDiffEntry[];
  impact: ImpactEstimate | null;
  requiresConfirmation: boolean;
  previewId: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  if (isRecord(value)) return '{' + Object.keys(value).sort().map((k) => JSON.stringify(k) + ':' + stableStringify(value[k])).join(',') + '}';
  return JSON.stringify(value ?? null);
}

function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export function previewIdFor(before: unknown, after: unknown): string {
  return 'cfg_' + fnv1a(stableStringify(before) + '|' + stableStringify(after));
}

export function diffConfig(before: unknown, after: unknown, prefix = ''): ConfigDiffEntry[] {
  const out: ConfigDiffEntry[] = [];
  if (isRecord(before) && isRecord(after)) {
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
    for (const key of keys) {
      const path = prefix ? prefix + '.' + key : key;
      if (!(key in before)) out.push({ path, kind: 'added', before: undefined, after: after[key] });
      else if (!(key in after)) out.push({ path, kind: 'removed', before: before[key], after: undefined });
      else out.push(...diffConfig(before[key], after[key], path));
    }
    return out;
  }
  if (stableStringify(before) !== stableStringify(after)) out.push({ path: prefix || '(root)', kind: 'changed', before, after });
  return out;
}

const HIGH_RISK = /(automod|antiraid|permission|sanction|moderation|mod[ée]ration|ticket|role|r[oô]le|public)/i;
const MEDIUM_RISK = /(welcome|log|giveaway|sondage|poll|prefix|pr[ée]fixe)/i;

export function estimateConfigImpact(diff: readonly ConfigDiffEntry[], context: ImpactContext = {}): ImpactEstimate {
  const risky = context.riskyPaths ?? [];
  const changedFields = diff.length;
  const notes: string[] = [];
  let risk: ImpactEstimate['risk'] = 'low';
  if (diff.some((d) => HIGH_RISK.test(d.path) || risky.includes(d.path))) {
    risk = 'high';
    notes.push('Modification d’un réglage sensible : vérifier les permissions et les effets sur les membres.');
  } else if (changedFields > 3 || diff.some((d) => MEDIUM_RISK.test(d.path))) {
    risk = 'medium';
    notes.push('Plusieurs réglages ou un réglage visible par les membres sont concernés.');
  }
  const affectedMembers = Math.max(0, Math.floor(context.memberCount ?? 0));
  const affectedChannels = Math.max(0, Math.floor(context.channelCount ?? 0));
  if (affectedMembers > 0) notes.push(affectedMembers + ' membre(s) potentiellement concerné(s).');
  if (affectedChannels > 0) notes.push(affectedChannels + ' salon(s) potentiellement concerné(s).');
  return { changedFields, affectedMembers, affectedChannels, risk, notes };
}

export function previewConfigChange<T>(options: {
  schema: ZodType<T>;
  before: unknown;
  patch: unknown;
  context?: ImpactContext;
}): ConfigPreview<T> {
  const errors: string[] = [];
  if (!isRecord(options.before)) errors.push('Configuration actuelle invalide : objet attendu.');
  if (!isRecord(options.patch)) errors.push('Modification invalide : objet attendu.');
  if (errors.length) return { ok: false, errors, before: null, after: null, diff: [], impact: null, requiresConfirmation: false, previewId: null };
  const merged = { ...(options.before as Record<string, unknown>), ...(options.patch as Record<string, unknown>) };
  const parsedBefore = options.schema.safeParse(options.before);
  const parsedAfter = options.schema.safeParse(merged);
  if (!parsedAfter.success) {
    for (const issue of parsedAfter.error.issues) errors.push((issue.path.length ? issue.path.join('.') : 'configuration') + ' : ' + issue.message);
    return { ok: false, errors, before: parsedBefore.success ? parsedBefore.data : null, after: null, diff: [], impact: null, requiresConfirmation: false, previewId: null };
  }
  const beforeValue = parsedBefore.success ? parsedBefore.data : null;
  const after = parsedAfter.data;
  const diff = diffConfig(options.before, after);
  const impact = estimateConfigImpact(diff, options.context);
  if (parsedBefore.success) {
    for (const d of diffConfig(beforeValue, after)) {
      if (!diff.some((existing) => existing.path === d.path)) diff.push(d);
    }
  }
  const requiresConfirmation = diff.length > 0;
  const previewId = requiresConfirmation ? previewIdFor(options.before, after) : null;
  return { ok: true, errors: [], before: beforeValue, after, diff, impact, requiresConfirmation, previewId };
}

export async function applyConfigPreview<T>(
  preview: ConfigPreview<T>,
  confirmation: string | null | undefined,
  transaction: (next: T) => Promise<T>,
): Promise<{ applied: boolean; result: T | null; errors: string[] }> {
  if (!preview.ok || preview.after === null) return { applied: false, result: null, errors: preview.errors.length ? preview.errors : ['Prévisualisation invalide.'] };
  if (preview.requiresConfirmation && (!preview.previewId || confirmation !== preview.previewId)) {
    return { applied: false, result: null, errors: ['Confirmation requise : le jeton de prévisualisation ne correspond pas.'] };
  }
  const result = await transaction(preview.after);
  return { applied: true, result, errors: [] };
}
