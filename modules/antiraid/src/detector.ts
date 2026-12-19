/** Compte des événements sur une fenêtre glissante, par clé (serveur, ou serveur + membre). */
export class SlidingCounter {
  private hits = new Map<string, number[]>();

  constructor(private windowMs: number) {}

  /** Enregistre un événement et renvoie combien il y en a dans la fenêtre (celui-ci inclus). */
  hit(key: string, now = Date.now()): number {
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    recent.push(now);
    this.hits.set(key, recent);
    return recent.length;
  }

  reset(key: string) {
    this.hits.delete(key);
  }

  /** Supprime les clés dont tous les événements sont expirés (évite que la mémoire grossisse). */
  prune(now = Date.now()) {
    for (const [key, times] of this.hits) {
      const recent = times.filter((t) => now - t < this.windowMs);
      if (recent.length) this.hits.set(key, recent);
      else this.hits.delete(key);
    }
  }
}

/** Mode raid : actif jusqu'à une date, par serveur. */
export class RaidState {
  private until = new Map<string, number>();

  start(key: string, durationMs: number, now = Date.now()) {
    this.until.set(key, now + durationMs);
  }

  active(key: string, now = Date.now()): boolean {
    const end = this.until.get(key);
    if (end === undefined) return false;
    if (end <= now) {
      this.until.delete(key);
      return false;
    }
    return true;
  }

  end(key: string) {
    this.until.delete(key);
  }
}
