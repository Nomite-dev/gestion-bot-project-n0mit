/**
 * Règles pures de licence : masquage, plans/durées et quota d'extensions RP.
 * Aucun import Node ici : ce module est partagé par le bot, le panneau et les tests.
 */
export type LicencePlan = 'free' | 'monthly' | 'lifetime';
export type StoredPlan = LicencePlan | 'premium' | string;

export const FREE_RP_EXTENSION_LIMIT = 1;
export const RP_EXTENSION_IDS = ['school-rp'] as const;
export const MONTHLY_DEFAULT_DAYS = 30;
export const MONTHLY_GRACE_DAYS = 7;

const KEY_PATTERN = /^NT-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/i;
const DAY_MS = 24 * 3600 * 1000;

function toMillis(value: Date | string | null | undefined): number | null {
  if (!value) return null;
  const time = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

/** Normalise une clé de licence collée par l'utilisateur, ou null si le format est invalide. */
export function normaliseLicenceKey(raw: unknown): string | null {
  const key = String(raw ?? '').trim().toUpperCase();
  return KEY_PATTERN.test(key) ? key : null;
}

/** Masque toujours une clé complète : préfixe + 4 derniers caractères seulement. */
export function maskLicenceKey(raw: unknown): string {
  const key = String(raw ?? '').trim();
  if (!key) return 'non liee';
  if (key.includes('•')) return key;
  if (key.length <= 4) return '••••';
  const prefix = /^NT-/i.test(key) ? 'NT-' : key.slice(0, 2) + '-';
  return prefix + '••••-••••-••••-' + key.slice(-4);
}

export function normaliseLicencePlan(raw: unknown): LicencePlan | null {
  const value = String(raw ?? '').trim().toLowerCase();
  if (!value || value === 'free' || value === 'gratuit') return 'free';
  if (value === 'monthly' || value === 'mensuel' || value === 'mois' || value === '30j') return 'monthly';
  if (value === 'lifetime' || value === 'a vie' || value === 'à vie' || value === 'vie' || value === 'premium') return 'lifetime';
  return null;
}

export function isPremiumPlan(plan: StoredPlan | null | undefined): boolean {
  const value = String(plan ?? '').trim().toLowerCase();
  return Boolean(value) && value !== 'free' && value !== 'gratuit';
}

export function planLabel(plan: StoredPlan | null | undefined): string {
  const value = String(plan ?? '').trim().toLowerCase();
  if (value === 'monthly' || value === 'mensuel') return 'mensuel';
  if (value === 'lifetime' || value === 'premium' || value === 'a vie' || value === 'à vie') return 'a vie';
  return 'gratuit';
}

export interface PlanUpdateInput {
  plan: unknown;
  currentPlan?: StoredPlan | null;
  validUntil?: Date | string | null;
  graceUntil?: Date | string | null;
  durationDays?: number | null;
  extend?: boolean;
  now?: Date;
}

export interface PlanUpdateResult {
  plan: LicencePlan;
  planLabel: string;
  premium: boolean;
  licenceStatus: 'ACTIVE';
  licenceValidUntil: Date | null;
  licenceGraceUntil: Date | null;
  licenceReason: string;
  licenceRevokedAt: null;
  summary: string;
}

/** Calcule les dates et le statut d'un changement de plan (mensuel, prolongation, à vie, gratuit). */
export function computePlanUpdate(input: PlanUpdateInput): PlanUpdateResult | null {
  const plan = normaliseLicencePlan(input.plan);
  if (!plan) return null;
  const now = (input.now ?? new Date()).getTime();
  if (plan === 'free') {
    return {
      plan, planLabel: planLabel(plan), premium: false, licenceStatus: 'ACTIVE',
      licenceValidUntil: null, licenceGraceUntil: null, licenceReason: 'plan gratuit', licenceRevokedAt: null,
      summary: 'Plan gratuit actif, sans expiration.',
    };
  }
  if (plan === 'lifetime') {
    return {
      plan, planLabel: planLabel(plan), premium: true, licenceStatus: 'ACTIVE',
      licenceValidUntil: null, licenceGraceUntil: null, licenceReason: 'licence a vie', licenceRevokedAt: null,
      summary: 'Licence a vie active, sans expiration.',
    };
  }
  const rawDays = Number(input.durationDays ?? MONTHLY_DEFAULT_DAYS);
  const days = Number.isFinite(rawDays) && rawDays >= 1 && rawDays <= 3650 ? Math.floor(rawDays) : MONTHLY_DEFAULT_DAYS;
  const currentUntil = toMillis(input.validUntil);
  const base = input.extend === false ? now : Math.max(now, currentUntil ?? now);
  const untilMs = base + days * DAY_MS;
  const victim = planLabel(typeof input.currentPlan === 'string' ? input.currentPlan : plan);
  return {
    plan, planLabel: planLabel(plan), premium: true, licenceStatus: 'ACTIVE',
    licenceValidUntil: new Date(untilMs),
    licenceGraceUntil: new Date(untilMs + MONTHLY_GRACE_DAYS * DAY_MS),
    licenceReason: 'licence mensuelle (' + days + ' jours)',
    licenceRevokedAt: null,
    summary: 'Licence mensuelle active jusqu au ' + new Date(untilMs).toISOString() + ' (' + days + ' jours' + (victim === 'mensuel' ? ', prolongee' : '') + ').',
  };
}

export function isRpExtension(id: string): boolean {
  const value = String(id ?? '').trim().toLowerCase();
  if (!value) return false;
  if ((RP_EXTENSION_IDS as readonly string[]).includes(value)) return true;
  return /(^|[-_])rp($|[-_])/i.test(value) || value.startsWith('school-');
}

export interface RpQuotaSummary {
  premium: boolean;
  limit: number | null;
  used: number;
  remaining: number | null;
  enforced: boolean;
}

/** Quota d'extensions RP actives : 1 sans Premium, illimité avec Premium. */
export function rpQuota(plan: StoredPlan | null | undefined, activeExtensions: readonly string[] | null | undefined): RpQuotaSummary {
  const premium = isPremiumPlan(plan);
  const unique = Array.from(new Set((activeExtensions ?? []).filter(isRpExtension)));
  const used = unique.length;
  const limit = premium ? null : FREE_RP_EXTENSION_LIMIT;
  return {
    premium, limit, used,
    remaining: limit === null ? null : Math.max(0, limit - used),
    enforced: !premium,
  };
}

export function canActivateRpExtension(plan: StoredPlan | null | undefined, activeExtensions: readonly string[] | null | undefined, extensionId: string): boolean {
  if (!isRpExtension(extensionId)) return true;
  if (isPremiumPlan(plan)) return true;
  const unique = new Set((activeExtensions ?? []).filter(isRpExtension));
  if (unique.has(extensionId.toLowerCase())) return true;
  return unique.size < FREE_RP_EXTENSION_LIMIT;
}
