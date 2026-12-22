/** Compte des événements sur une fenêtre glissante, par clé (serveur, ou serveur + membre). */
export class SlidingCounter {
  private hits = new Map<string, number[]>();
  private readonly maxKeys: number;

  constructor(private windowMs: number, maxKeys = 5000) {
    const max = Math.floor(Number(maxKeys));
    this.maxKeys = Number.isFinite(max) && max > 0 ? max : 1;
  }

  /** Enregistre un événement et renvoie combien il y en a dans la fenêtre (celui-ci inclus). */
  hit(key: string, now = Date.now()): number {
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    recent.push(now);
    if (!this.hits.has(key) && this.hits.size >= this.maxKeys) {
      const oldest = this.hits.keys().next().value;
      if (oldest !== undefined) this.hits.delete(oldest);
    }
    this.hits.set(key, recent.slice(-2000));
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
  private readonly maxEntries: number;

  constructor(maxEntries = 5000) {
    const max = Math.floor(Number(maxEntries));
    this.maxEntries = Number.isFinite(max) && max > 0 ? max : 1;
  }

  start(key: string, durationMs: number, now = Date.now()) {
    if (!this.until.has(key) && this.until.size >= this.maxEntries) {
      const oldest = this.until.keys().next().value;
      if (oldest !== undefined) this.until.delete(oldest);
    }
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

  /** Temps restant en millisecondes (0 si le mode raid est inactif). */
  remaining(key: string, now = Date.now()): number {
    const end = this.until.get(key);
    if (end === undefined) return 0;
    if (end <= now) {
      this.until.delete(key);
      return 0;
    }
    return end - now;
  }

  end(key: string) {
    this.until.delete(key);
  }
}

export type RuleKind = 'joins' | 'channels' | 'roles' | 'webhooks';
export type RaidAction = 'alert' | 'quarantine' | 'timeout' | 'kick';
export type Urgency = 'calme' | 'vigilance' | 'alerte' | 'critique';

export const ACTION_LABELS: Record<RaidAction, string> = {
  alert: 'alerte seule',
  quarantine: 'quarantaine',
  timeout: 'exclusion temporaire',
  kick: 'expulsion',
};

export const RULE_LABELS: Record<RuleKind, string> = {
  joins: 'arrivées massives',
  channels: 'suppressions de salons',
  roles: 'suppressions de rôles',
  webhooks: 'suppressions de webhooks',
};

export interface Assessment {
  hit: boolean;
  urgency: Urgency;
  count: number;
  limit: number;
  ratio: number;
}

/**
 * Évalue une rafale par rapport à son seuil.
 * - en dessous de 75 % du seuil : calme (aucun faux positif possible) ;
 * - de 75 % à 99 % : vigilance (simple signal, aucune sanction) ;
 * - au seuil : alerte (règle déclenchée) ;
 * - à deux fois le seuil : critique (urgence, mesure graduée renforcée).
 */
export function assess(count: number, limit: number): Assessment {
  const safeLimit = Math.max(1, Math.floor(limit));
  const safeCount = Math.max(0, Math.floor(count));
  const ratio = safeCount / safeLimit;
  let urgency: Urgency = 'calme';
  if (ratio >= 2) urgency = 'critique';
  else if (ratio >= 1) urgency = 'alerte';
  else if (ratio >= 0.75) urgency = 'vigilance';
  return { hit: safeCount >= safeLimit, urgency, count: safeCount, limit: safeLimit, ratio };
}

/** Action graduée : en urgence critique, la sanction configurée monte d'un cran. */
export function escalate(action: RaidAction, urgency: Urgency): RaidAction {
  if (urgency !== 'critique') return action;
  if (action === 'quarantine') return 'timeout';
  if (action === 'timeout') return 'kick';
  return action;
}

/**
 * Action réellement appliquée. Sans rôle de quarantaine configuré, la quarantaine
 * retombe sur une simple alerte : jamais de sanction automatique incomplète.
 */
export function effectiveAction(configured: RaidAction, urgency: Urgency, opts: { hasQuarantineRole: boolean }): RaidAction {
  const action = escalate(configured, urgency);
  if (action === 'quarantine' && !opts.hasQuarantineRole) return 'alert';
  return action;
}

/** Indique si une cible doit être épargnée (bot, propriétaire, membre de confiance). */
export function isExempt(target: { id: string; isBot?: boolean }, opts: { ownerId?: string; botId?: string; whitelist: string[] }): boolean {
  if (target.isBot) return true;
  if (opts.botId && target.id === opts.botId) return true;
  if (opts.ownerId && target.id === opts.ownerId) return true;
  return opts.whitelist.includes(target.id);
}
