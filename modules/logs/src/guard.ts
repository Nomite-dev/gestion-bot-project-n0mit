/** Mémoire courte des messages de journal envoyés par le bot, pour empêcher toute boucle. */
export class LogLoopGuard {
  private journalMessages = new Map<string, number>();
  private channelOwners = new Map<string, Set<string>>();

  constructor(private ttlMs = 10 * 60_000) {}

  private key(guildId: string, messageId: string): string {
    return guildId + ':' + messageId;
  }

  /** Enregistre un message de journal envoyé par le bot. */
  record(guildId: string, messageId: string, channelId: string, now = Date.now()): void {
    this.journalMessages.set(this.key(guildId, messageId), now);
    const channels = this.channelOwners.get(guildId) ?? new Set<string>();
    channels.add(channelId);
    this.channelOwners.set(guildId, channels);
  }

  isJournalMessage(guildId: string, messageId: string, now = Date.now()): boolean {
    const at = this.journalMessages.get(this.key(guildId, messageId));
    if (at === undefined) return false;
    if (now - at > this.ttlMs) {
      this.journalMessages.delete(this.key(guildId, messageId));
      return false;
    }
    return true;
  }

  isJournalChannel(guildId: string, channelId: string): boolean {
    return Boolean(this.channelOwners.get(guildId)?.has(channelId));
  }

  prune(now = Date.now()): void {
    for (const [key, at] of this.journalMessages) if (now - at > this.ttlMs) this.journalMessages.delete(key);
  }

  clear(): void {
    this.journalMessages.clear();
    this.channelOwners.clear();
  }
}
