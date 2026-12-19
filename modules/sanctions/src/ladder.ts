/** Paliers de sanctions automatiques : fonctions pures, testables sans Discord ni base de données. */

export type StepAction = 'timeout' | 'kick' | 'ban';

export interface Step {
  /** Nombre d'avertissements qui déclenche ce palier. */
  warns: number;
  action: StepAction;
  /** Durée de l'exclusion temporaire, en minutes (palier « timeout » seulement). */
  minutes?: number;
}

export const DEFAULT_LADDER: Step[] = [
  { warns: 3, action: 'timeout', minutes: 60 },
  { warns: 5, action: 'kick' },
  { warns: 7, action: 'ban' },
];

const MAX_TIMEOUT_MIN = 40_320; // 28 jours : limite de Discord
const ACTIONS: readonly StepAction[] = ['timeout', 'kick', 'ban'];

export function isStepAction(value: unknown): value is StepAction {
  return typeof value === 'string' && (ACTIONS as readonly string[]).includes(value);
}

/** Trie par seuil, garde un palier par seuil (le dernier gagne) et ramène les valeurs dans des bornes sûres. */
export function normalizeLadder(steps: Step[]): Step[] {
  const byWarns = new Map<number, Step>();
  for (const s of steps) {
    if (!s || typeof s !== 'object' || !isStepAction((s as { action?: unknown }).action)) continue;
    const action = s.action;
    const warns = Math.floor(s.warns);
    if (!Number.isFinite(warns) || warns < 1 || warns > 100) continue;
    if (action === 'timeout') {
      const raw = Math.floor(s.minutes ?? 60);
      const minutes = Number.isFinite(raw) ? Math.min(Math.max(raw, 1), MAX_TIMEOUT_MIN) : 60;
      byWarns.set(warns, { warns, action: 'timeout', minutes });
    } else {
      byWarns.set(warns, { warns, action });
    }
  }
  return [...byWarns.values()].sort((a, b) => a.warns - b.warns);
}

/**
 * Palier à appliquer quand un membre atteint `count` avertissements.
 * Seul un seuil EXACT déclenche : 3 avertissements, puis 4, puis 5... chaque palier ne part qu'une fois.
 */
export function stepFor(ladder: Step[], count: number): Step | null {
  if (!Number.isInteger(count) || count < 1) return null;
  return ladder.find((s) => s.warns === count) ?? null;
}

export function upsertStep(ladder: Step[], step: Step): Step[] {
  return normalizeLadder([...ladder.filter((s) => s.warns !== step.warns), step]);
}

export function removeStep(ladder: Step[], warns: number): Step[] {
  return ladder.filter((s) => s.warns !== warns);
}

const ACTION_LABEL: Record<StepAction, string> = { timeout: 'exclusion temporaire', kick: 'expulsion', ban: 'bannissement' };

export function describeStep(step: Step): string {
  const extra = step.action === 'timeout' ? ` de ${formatMinutes(step.minutes ?? 60)}` : '';
  return `${step.warns} avertissements → ${ACTION_LABEL[step.action]}${extra}`;
}

export function formatMinutes(min: number): string {
  if (min % 1440 === 0) return `${min / 1440} j`;
  if (min % 60 === 0) return `${min / 60} h`;
  return `${min} min`;
}

/** Identifiant court d'une sanction, à donner à `/sanctions retirer`. */
export const shortId = (id: string): string => id.slice(-6);

/** Retrouve une sanction par son identifiant court : une seule correspondance, sinon null. */
export function findByShortId<T extends { id: string }>(rows: T[], short: string): T | null {
  const wanted = short.trim().toLowerCase().replace(/^`|`$/g, '');
  if (wanted.length < 4) return null;
  const hits = rows.filter((r) => r.id.toLowerCase().endsWith(wanted));
  return hits.length === 1 ? hits[0]! : null;
}

/** Permission Discord nécessaire pour appliquer un palier. */
export type StepPermission = 'ModerateMembers' | 'KickMembers' | 'BanMembers';
export const STEP_PERMISSION: Record<StepAction, StepPermission> = {
  timeout: 'ModerateMembers',
  kick: 'KickMembers',
  ban: 'BanMembers',
};
export const PERMISSION_LABEL: Record<StepPermission, string> = {
  ModerateMembers: 'Exclure temporairement des membres',
  KickMembers: 'Expulser des membres',
  BanMembers: 'Bannir des membres',
};
export function requiredPermission(action: StepAction): StepPermission {
  return STEP_PERMISSION[action];
}

/** Permissions manquantes pour l'ensemble des paliers configurés, sans doublon. */
export function missingPermissions(ladder: Step[], has: (permission: StepPermission) => boolean): StepPermission[] {
  const missing: StepPermission[] = [];
  for (const step of ladder) {
    if (!isStepAction(step.action)) continue;
    const permission = requiredPermission(step.action);
    if (!has(permission) && !missing.includes(permission)) missing.push(permission);
  }
  return missing;
}

/** Explication lisible d'un échec d'application, pour remplacer un message vague. */
export function actionFailureReason(
  action: StepAction,
  checks: { memberFound?: boolean; botHasPermission?: boolean; hierarchyOk?: boolean },
): string {
  if (checks.memberFound === false) return 'membre absent du serveur';
  if (checks.botHasPermission === false) return `le bot n’a pas la permission « ${PERMISSION_LABEL[requiredPermission(action)]} »`;
  if (checks.hierarchyOk === false) return 'rôle du bot trop bas dans la hiérarchie';
  return 'hiérarchie ou permissions insuffisantes';
}

/** Traduit un refus Discord en raison lisible, sans jamais laisser croire à un succès. */
export function discordFailureReason(action: StepAction, error: unknown): string {
  const rawCode = (error as { code?: unknown } | null)?.code;
  const code = typeof rawCode === 'number' ? rawCode : null;
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  if (code === 10007 || /unknown member|member not found/i.test(message)) return actionFailureReason(action, { memberFound: false });
  if (code === 50001 || code === 50013 || /missing permissions|missing access/i.test(message)) {
    return `refus de Discord : permission « ${PERMISSION_LABEL[requiredPermission(action)]} » insuffisante ou rôle du bot trop bas dans la hiérarchie`;
  }
  return 'refus de Discord : hiérarchie ou permissions insuffisantes';
}

/** Message de retour unique après une tentative d'escalade. */
export function escalationMessage(
  step: Step,
  outcome: { applied: boolean; recorded?: boolean; why?: string },
): string {
  const head = `${describeStep(step)}.`;
  if (!outcome.applied) return `${head} ⚠️ Non appliquée (${outcome.why?.trim() || 'raison inconnue'}).`;
  if (outcome.recorded === false) return `${head} Sanction appliquée, mais non inscrite au dossier (échec journalisé).`;
  return `${head} Sanction appliquée et inscrite au dossier.`;
}

/** Message d'activation qui signale précisément les permissions manquantes (null = non vérifiable). */
export function activationMessage(
  enabled: boolean,
  ladder: Step[],
  botPermissions: ReadonlySet<StepPermission> | null,
): string {
  if (!enabled) return 'Sanctions automatiques désactivées.';
  if (botPermissions === null) return 'Sanctions automatiques activées. Impossible de vérifier les permissions du bot pour le moment.';
  const missing = missingPermissions(ladder, (p) => botPermissions.has(p));
  if (missing.length) {
    return `Sanctions automatiques activées, mais le bot n’a pas les permissions : ${missing.map((p) => `« ${PERMISSION_LABEL[p]} »`).join(', ')}. Les paliers concernés échoueront.`;
  }
  return 'Sanctions automatiques activées. Le bot dispose des permissions nécessaires ; il doit aussi être au-dessus des membres sanctionnés dans la hiérarchie.';
}
