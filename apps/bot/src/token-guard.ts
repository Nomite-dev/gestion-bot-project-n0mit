import { createHash } from 'node:crypto';

/** Empreinte courte du jeton : permet de reessayer seulement apres remplacement. */
export function tokenFingerprint(token: string): string {
  return createHash('sha256').update(token).digest('hex').slice(0, 24);
}

/** Garde-fou memoire : un jeton deja refuse n'est pas retente dans la meme instance. */
export class InvalidTokenGuard {
  private readonly blocked = new Map<string, string>();

  isMarkedInvalid(botId: string, token: string): boolean {
    return this.blocked.get(botId) === tokenFingerprint(token);
  }

  markInvalid(botId: string, token: string): void {
    this.blocked.set(botId, tokenFingerprint(token));
  }

  clear(botId: string): void {
    this.blocked.delete(botId);
  }

  size(): number {
    return this.blocked.size;
  }
}
