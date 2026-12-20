/** Machine a etats de licence : etats explicites et motif visible cote commandes. */
export type LicenceState = 'ACTIVE' | 'SUSPENDED' | 'EXPIRED' | 'GRACE_PERIOD' | 'VALIDATION_UNAVAILABLE' | 'REVOKED';

export interface LicenceEvaluationInput {
  status?: string | null;
  validUntil?: string | Date | null;
  graceUntil?: string | Date | null;
  revokedAt?: string | Date | null;
  reason?: string | null;
  validationAvailable?: boolean;
}

export interface LicenceSnapshot {
  state: LicenceState;
  allowed: boolean;
  reason: string;
  message: string;
  until: string | null;
}

export const LICENCE_STATES: readonly LicenceState[] = ['ACTIVE', 'SUSPENDED', 'EXPIRED', 'GRACE_PERIOD', 'VALIDATION_UNAVAILABLE', 'REVOKED'];

function toMillis(value: string | Date | null | undefined): number | null {
  if (!value) return null;
  const time = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

function explain(state: LicenceState, reason: string): string {
  switch (state) {
    case 'ACTIVE': return 'Licence active.';
    case 'GRACE_PERIOD': return 'Licence en période de grâce : ' + reason + '. Renouvelle-la rapidement.';
    case 'SUSPENDED': return 'Licence SUSPENDUE : ' + reason + '. Les commandes sont bloquées jusqu’à réactivation par le propriétaire.';
    case 'EXPIRED': return 'Licence EXPIRÉE : ' + reason + '. Renouvelle la licence pour réactiver le bot.';
    case 'REVOKED': return 'Licence RÉVOQUÉE : ' + reason + '. Le bot ne peut plus exécuter de commandes.';
    case 'VALIDATION_UNAVAILABLE': return 'Validation de licence INDISPONIBLE : ' + reason + '. Réessaie quand le service de licences répond.';
  }
}

/** Evalue dans l'ordre : revocation, suspension, validation indisponible, expiration, grace, active. */
export function evaluateLicence(input: LicenceEvaluationInput, now: number = Date.now()): LicenceSnapshot {
  const rawStatus = (input.status ?? '').trim().toUpperCase();
  const reason = (input.reason ?? '').trim();
  const revokedAt = toMillis(input.revokedAt);
  const until = toMillis(input.validUntil);
  const grace = toMillis(input.graceUntil);
  const make = (state: LicenceState, why: string, end: string | null = null): LicenceSnapshot => ({
    state,
    allowed: state === 'ACTIVE' || state === 'GRACE_PERIOD',
    reason: why,
    message: explain(state, why),
    until: end,
  });

  if (revokedAt !== null || rawStatus === 'REVOKED' || rawStatus === 'REVOKEE' || rawStatus === 'RÉVOQUÉE') {
    return make('REVOKED', reason || 'licence révoquée', input.validUntil ? new Date(input.validUntil).toISOString() : null);
  }
  if (rawStatus === 'SUSPENDED' || rawStatus === 'SUSPENDUE') {
    return make('SUSPENDED', reason || 'suspension administrateur');
  }
  if (input.validationAvailable === false) {
    return make('VALIDATION_UNAVAILABLE', reason || 'service de validation injoignable');
  }
  if (rawStatus === 'EXPIRED' || rawStatus === 'EXPIREE' || rawStatus === 'EXPIRÉE') {
    return make('EXPIRED', reason || 'licence expirée', input.validUntil ? new Date(input.validUntil).toISOString() : null);
  }
  if (until !== null && now > until) {
    if (grace !== null && now <= grace) return make('GRACE_PERIOD', reason || 'échéance dépassée, grâce active', new Date(grace).toISOString());
    return make('EXPIRED', reason || 'date de validité dépassée', new Date(until).toISOString());
  }
  return make('ACTIVE', reason || 'licence active');
}

export function licenceAllows(snapshot: LicenceSnapshot | null | undefined): boolean {
  return snapshot ? snapshot.allowed : true;
}

/** Etats qui doivent être annoncés explicitement dans les réponses aux commandes. */
export function licenceNotice(snapshot: LicenceSnapshot | null | undefined): string | null {
  if (!snapshot) return null;
  return snapshot.state === 'ACTIVE' ? null : snapshot.message;
}
