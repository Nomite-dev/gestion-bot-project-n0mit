/**
 * Politique de sante /health : etat de demarrage et modules integrates visibles.
 * Module pur, sans acces base ni Discord, pour rester testable.
 */

/** Modules charges par un bot managed : doit rester aligne sur MODULES dans bots.ts. */
export const RUNTIME_MODULES = ['accueil', 'journal', 'niveaux', 'tickets'] as const;

/** Doublons legacy remplaces par un module plus recent (masques quand le remplacant est charge). */
export const MODULE_SUPERSEDED_BY: Record<string, string> = { niveaux: 'niveau' };

/** Modules integrates a afficher dans /health : un module legacy est masque si son remplacant est charge. */
export function visibleRuntimeModules(loadedIds: Iterable<string>): string[] {
  const loaded = new Set(loadedIds);
  return RUNTIME_MODULES.filter((id) => {
    const replacement = MODULE_SUPERSEDED_BY[id];
    return !(replacement && loaded.has(replacement));
  });
}

export interface HealthStateInput {
  /** true tant que la reprise initiale des bots n'est pas terminee. */
  starting: boolean;
  /** Bots attendus en ligne (geres + bot legacy eventuel). */
  expectedBots: number;
  /** Bots reellement prets. */
  readyBots: number;
}

export type HealthStatus = 'starting' | 'ok' | 'degraded';

export interface HealthState {
  ok: boolean;
  starting: boolean;
  status: HealthStatus;
}

/** Etat sante : jamais ok:true tant que le demarrage n'est pas termine ; degraded si aucun bot n'est pret. */
export function computeHealthState(input: HealthStateInput): HealthState {
  if (input.starting) return { ok: false, starting: true, status: 'starting' };
  if (input.expectedBots > 0 && input.readyBots === 0) return { ok: false, starting: false, status: 'degraded' };
  return { ok: true, starting: false, status: 'ok' };
}

/** Code HTTP de /health : 503 pendant le demarrage ou en erreur, 200 seulement quand l'etat est sain. */
export function healthHttpStatus(state: { ok: boolean; starting?: boolean }): 200 | 503 {
  if (state.starting || !state.ok) return 503;
  return 200;
}
