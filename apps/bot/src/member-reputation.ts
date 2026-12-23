import type { EmbedSpec } from './commands';

/**
 * V2-127 - reputation membre opt-in et recompenses boutique dynamiques (0.7.0-D).
 * Module pur : gain de points avec cooldown, echange de recompenses, roles temporaires
 * qui expirent, masquage des identifiants pour les vues publiques.
 */

export type ReputationEventKind = 'entraide' | 'signalement_valide' | 'participation' | 'suggestion_acceptee' | 'sanction';

export interface ReputationRule {
  event: ReputationEventKind;
  points: number;
  cooldownSec?: number;
  enabled?: boolean;
}

export const DEFAULT_REPUTATION_RULES: readonly ReputationRule[] = [
  { event: 'entraide', points: 3, cooldownSec: 600 },
  { event: 'signalement_valide', points: 5, cooldownSec: 3600 },
  { event: 'participation', points: 1, cooldownSec: 300 },
  { event: 'suggestion_acceptee', points: 10, cooldownSec: 86400 },
  { event: 'sanction', points: -5 },
];

export const REPUTATION_LABELS: Record<ReputationEventKind, string> = {
  entraide: 'entraide',
  signalement_valide: 'signalement valide',
  participation: 'participation',
  suggestion_acceptee: 'suggestion acceptee',
  sanction: 'sanction',
};

export interface ReputationProfile {
  userId: string;
  /** La reputation n'existe que si le membre a donne son accord explicite. */
  optIn: boolean;
  points: number;
  /** Horodatage du dernier evenement credite, pour le cooldown. */
  lastEventAt?: number;
  updatedAt?: number;
}

export type ReputationDenyReason = 'opt_in_absent' | 'regle_absente' | 'regle_desactivee' | 'cooldown';

export interface ReputationOutcome {
  applied: boolean;
  reason?: ReputationDenyReason;
  pointsBefore: number;
  pointsAfter: number;
  cooldownUntil?: number;
}

export interface ReputationEventOptions {
  now: number;
  rules?: readonly ReputationRule[];
}

/** Credite ou retire des points : opt-in obligatoire, regle active, cooldown respecte, plancher a zero. */
export function applyReputationEvent(
  profile: ReputationProfile,
  event: ReputationEventKind,
  options: ReputationEventOptions,
): ReputationOutcome {
  const rules = options.rules ?? DEFAULT_REPUTATION_RULES;
  const pointsBefore = Number.isFinite(profile.points) ? Math.max(0, Math.trunc(profile.points)) : 0;
  const rule = rules.find((candidate) => candidate.event === event);
  if (!rule) return { applied: false, reason: 'regle_absente', pointsBefore, pointsAfter: pointsBefore };
  if (rule.enabled === false) return { applied: false, reason: 'regle_desactivee', pointsBefore, pointsAfter: pointsBefore };
  if (profile.optIn !== true) return { applied: false, reason: 'opt_in_absent', pointsBefore, pointsAfter: pointsBefore };
  const cooldownMs = Math.max(0, rule.cooldownSec ?? 0) * 1000;
  if (cooldownMs > 0 && typeof profile.lastEventAt === 'number' && options.now - profile.lastEventAt < cooldownMs) {
    return {
      applied: false,
      reason: 'cooldown',
      pointsBefore,
      pointsAfter: pointsBefore,
      cooldownUntil: profile.lastEventAt + cooldownMs,
    };
  }
  const delta = Number.isFinite(rule.points) ? Math.trunc(rule.points) : 0;
  return { applied: true, pointsBefore, pointsAfter: Math.max(0, pointsBefore + delta) };
}

export type ReputationRewardKind = 'role_temporaire' | 'role_permanent' | 'avantage';

export interface ReputationReward {
  id: string;
  label: string;
  cost: number;
  kind: ReputationRewardKind;
  roleId?: string;
  /** Duree du role temporaire, en heures. */
  durationHours?: number;
  enabled?: boolean;
}

export interface ReputationGrant {
  rewardId: string;
  roleId?: string;
  grantedAt: number;
  /** Fin du role temporaire ; null pour un role permanent ou un avantage. */
  expiresAt: number | null;
}

export interface ReputationState {
  points: number;
  grants: readonly ReputationGrant[];
  /** Dernier echange par recompense, pour le cooldown d'achat. */
  cooldowns?: Record<string, number>;
}

export type RedeemDenyReason =
  | 'cout_invalide'
  | 'recompense_desactivee'
  | 'cooldown'
  | 'role_manquant'
  | 'duree_manquante'
  | 'role_deja_actif'
  | 'points_insuffisants';

export interface RedeemOutcome {
  ok: boolean;
  reason?: RedeemDenyReason;
  pointsAfter: number;
  grant?: ReputationGrant;
  cooldownUntil?: number;
}

export interface RedeemOptions {
  now: number;
  cooldownSec?: number;
}

function isGrantActive(grant: ReputationGrant, now: number): boolean {
  return grant.expiresAt === null || grant.expiresAt > now;
}

/** Depense des points pour une recompense : controle cout, cooldown, role et duree. */
export function redeemReputationReward(
  state: ReputationState,
  reward: ReputationReward,
  options: RedeemOptions,
): RedeemOutcome {
  const now = options.now;
  const points = Number.isFinite(state.points) ? Math.max(0, Math.trunc(state.points)) : 0;
  const cost = Number.isFinite(reward.cost) ? Math.trunc(reward.cost) : 0;
  if (cost <= 0) return { ok: false, reason: 'cout_invalide', pointsAfter: points };
  if (reward.enabled === false) return { ok: false, reason: 'recompense_desactivee', pointsAfter: points };
  const cooldownMs = Math.max(0, options.cooldownSec ?? 0) * 1000;
  const last = state.cooldowns ? state.cooldowns[reward.id] : undefined;
  if (cooldownMs > 0 && typeof last === 'number' && now - last < cooldownMs) {
    return { ok: false, reason: 'cooldown', pointsAfter: points, cooldownUntil: last + cooldownMs };
  }
  const isRole = reward.kind === 'role_temporaire' || reward.kind === 'role_permanent';
  if (isRole && (typeof reward.roleId !== 'string' || reward.roleId.trim().length === 0)) {
    return { ok: false, reason: 'role_manquant', pointsAfter: points };
  }
  if (reward.kind === 'role_temporaire' && (!Number.isFinite(reward.durationHours ?? 0) || (reward.durationHours ?? 0) <= 0)) {
    return { ok: false, reason: 'duree_manquante', pointsAfter: points };
  }
  if (isRole && state.grants.some((grant) => grant.rewardId === reward.id && isGrantActive(grant, now))) {
    return { ok: false, reason: 'role_deja_actif', pointsAfter: points };
  }
  if (points < cost) return { ok: false, reason: 'points_insuffisants', pointsAfter: points };
  const grant: ReputationGrant = {
    rewardId: reward.id,
    ...(typeof reward.roleId === 'string' ? { roleId: reward.roleId } : {}),
    grantedAt: now,
    expiresAt: reward.kind === 'role_temporaire' ? now + Math.trunc(reward.durationHours ?? 0) * 60 * 60 * 1000 : null,
  };
  return { ok: true, pointsAfter: points - cost, grant };
}

/** Separe les gratifications actives des expirees et liste les roles a retirer. */
export function splitReputationGrants(
  grants: readonly ReputationGrant[],
  now: number,
): { active: ReputationGrant[]; expired: ReputationGrant[]; rolesToRemove: string[] } {
  const active: ReputationGrant[] = [];
  const expired: ReputationGrant[] = [];
  const rolesToRemove: string[] = [];
  for (const grant of grants) {
    if (isGrantActive(grant, now)) {
      active.push(grant);
    } else {
      expired.push(grant);
      if (typeof grant.roleId === 'string' && grant.roleId.length > 0 && !rolesToRemove.includes(grant.roleId)) {
        rolesToRemove.push(grant.roleId);
      }
    }
  }
  return { active, expired, rolesToRemove };
}

/** Identifiant de membre masque pour une vue publique : trois caracteres de chaque cote. */
export function maskReputationUser(userId: string): string {
  const raw = String(userId ?? '').trim();
  if (raw.length <= 6) return '***';
  return raw.slice(0, 3) + '\u2026' + raw.slice(-3);
}

/** Identifiant de role masque : jamais de snowflake complet dans une vue. */
export function maskReputationRole(roleId: string): string {
  const raw = String(roleId ?? '').trim();
  if (raw.length <= 4) return 'role masque';
  return 'role ' + raw.slice(0, 2) + '\u2026' + raw.slice(-2);
}

export const REPUTATION_PREVIEW_MAX = 4000;

function truncateReputation(text: string, max: number = REPUTATION_PREVIEW_MAX): string {
  const limit = Math.max(1, max);
  return text.length <= limit ? text : text.slice(0, limit - 1) + '\u2026';
}

export interface ReputationSpecOptions {
  now: number;
  rewards?: readonly ReputationReward[];
  title?: string;
}

/** Vue de reputation : texte Components V2 borne a 4 000 caracteres et embed de repli masques. */
export function buildReputationSpec(
  profile: ReputationProfile,
  state: ReputationState,
  options: ReputationSpecOptions,
): EmbedSpec {
  const now = options.now;
  const title = typeof options.title === 'string' && options.title.trim().length > 0
    ? options.title.trim().slice(0, 200)
    : 'Reputation membre (opt-in)';
  const points = Number.isFinite(state.points) ? Math.max(0, Math.trunc(state.points)) : 0;
  const split = splitReputationGrants(state.grants, now);
  const lines: string[] = [
    '### ' + title,
    '**Membre** : ' + maskReputationUser(profile.userId) + ' · **Opt-in** : ' + (profile.optIn ? 'oui' : 'non') + ' · **Points** : ' + String(points),
  ];
  if (split.active.length === 0) {
    lines.push('Aucune gratification active.');
  }
  for (const grant of split.active) {
    const role = grant.roleId ? ' · ' + maskReputationRole(grant.roleId) : '';
    const until = grant.expiresAt === null ? 'permanent' : 'jusqu au ' + new Date(grant.expiresAt).toISOString();
    lines.push('- ' + grant.rewardId + role + ' · ' + until);
  }
  const rewards = options.rewards ?? [];
  if (rewards.length > 0) {
    lines.push('');
    lines.push('**Recompenses** : ' + rewards.slice(0, 10).map((reward) => reward.label + ' (' + String(Math.trunc(reward.cost)) + ' pts' + (reward.enabled === false ? ', desactivee' : '') + ')').join(' · '));
  }
  const fields = [
    { name: 'Membre', value: maskReputationUser(profile.userId), inline: true },
    { name: 'Opt-in', value: profile.optIn ? 'oui' : 'non', inline: true },
    { name: 'Points', value: String(points), inline: true },
    { name: 'Gratifications actives', value: String(split.active.length) + ' · ' + String(split.expired.length) + ' expiree(s)' },
  ];
  return {
    title,
    domain: 'niveau',
    description: String(points) + ' point(s) · ' + String(split.active.length) + ' gratification(s) active(s).',
    fields,
    footer: 'Reputation opt-in · identifiants masques',
    v2Text: truncateReputation(lines.join('\n')),
  };
}
