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
