/** Détecte un jeton Discord révoqué/invalide sans dépendre du nom de classe interne. */
export function isInvalidDiscordTokenError(error: unknown): boolean {
  const raw = error as { name?: unknown; code?: unknown; message?: unknown } | null;
  const name = String(raw?.name ?? '');
  const code = String(raw?.code ?? '');
  const message = String(raw?.message ?? error ?? '');
  if (name === 'TokenInvalid' || code === 'TokenInvalid' || code === 'TOKEN_INVALID') return true;
  return /tokeninvalid|an invalid token was provided|invalid token/i.test(message);
}

export function bootFailureLog(error: unknown): { level: 'warn' | 'error'; message: string; invalidToken: boolean } {
  if (isInvalidDiscordTokenError(error)) {
    return { level: 'warn', message: 'Jeton Discord invalide : bot ignore au demarrage', invalidToken: true };
  }
  return { level: 'error', message: 'Reprise impossible', invalidToken: false };
}

/** Un bot dont le jeton est marque invalide reste desactive jusqu'au remplacement du jeton. */
export function isBotDisabledForInvalidToken(row: { status?: string | null }): boolean {
  return String(row.status ?? '').trim().toLowerCase() === 'invalid_token';
}

export interface ResumeCandidate {
  tokenEncrypted?: string | null;
  status?: string | null;
}

/** Filtre les bots a reprendre au demarrage, sans laisser un jeton mort bloquer les autres. */
export function selectBotsToResume<T extends ResumeCandidate>(rows: readonly T[]): T[] {
  return rows.filter((row) => Boolean(row.tokenEncrypted) && !isBotDisabledForInvalidToken(row));
}

/** Statut persiste apres un echec de connexion : jeton invalide ou erreur generique. */
export function statusForStartFailure(error: unknown): 'invalid_token' | 'error' {
  return isInvalidDiscordTokenError(error) ? 'invalid_token' : 'error';
}
