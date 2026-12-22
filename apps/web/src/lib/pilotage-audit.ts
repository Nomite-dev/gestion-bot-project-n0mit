/**
 * V2-81 - Vue panneau du contrat de pilotage unifie et d'audit.
 * Verifie les roles/permissions puis normalise le payload /health sans secret.
 */
import {
  authorizePilotageAction,
  buildPilotageAuditReport,
  normalizePilotageAuditReport,
  resolvePilotageActor,
  type PilotageAccessDecision,
  type PilotageActorFacts,
  type PilotageAuditReport,
} from '@nomite/core';

export interface PilotageAuditView {
  available: boolean;
  error: string | null;
  access: PilotageAccessDecision;
  report: PilotageAuditReport | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Construit une vue de pilotage sure pour le panneau, avec repli si le payload est incomplet. */
export function buildPilotageAuditView(rawHealth: unknown, actorFacts: PilotageActorFacts = {}): PilotageAuditView {
  const actor = resolvePilotageActor(actorFacts);
  const access = authorizePilotageAction(actor, 'pilotage.read');
  if (!access.ok) return { available: false, error: access.reason, access, report: null };
  if (!isRecord(rawHealth)) return { available: false, error: 'etat /health indisponible', access, report: null };
  try {
    const report = rawHealth.pilotage !== undefined && rawHealth.pilotage !== null
      ? normalizePilotageAuditReport(rawHealth.pilotage)
      : buildPilotageAuditReport({
        moduleHealth: rawHealth.moduleHealth,
        cacheHealth: rawHealth.cacheHealth,
        modules: rawHealth.modules,
        version: rawHealth.version,
        revision: rawHealth.revision,
        generatedAt: rawHealth.generatedAt ?? new Date().toISOString(),
      });
    return { available: true, error: null, access, report };
  } catch {
    return { available: false, error: 'contrat pilotage indisponible', access, report: null };
  }
}
