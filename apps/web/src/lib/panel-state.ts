/**
 * Helpers d'état du panel web : messages d'erreur lisibles, parsing des
 * métadonnées d'action et des réponses d'audit. Aucune logique métier du bot.
 */

import { maskSecrets } from './dashboard-format';

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

export type AdminMetadataParseResult =
  | { ok: true; metadata: Record<string, unknown> }
  | { ok: false; error: string };

export function parseAdminMetadata(raw: string): AdminMetadataParseResult {
  if (!raw.trim()) return { ok: true, metadata: {} };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, error: 'Métadonnées JSON invalides : objet JSON attendu' };
    return { ok: true, metadata: parsed as Record<string, unknown> };
  } catch (err) {
    return { ok: false, error: 'Métadonnées JSON invalides : ' + (err instanceof Error ? err.message : String(err)) };
  }
}

/** Extrait les détails structurés d'une erreur API (details, configIssues). */
export function extractErrorDetails(data: unknown): string[] {
  const record = asRecord(data);
  if (!record) return [];
  const out: string[] = [];
  for (const field of ['details', 'configIssues']) {
    const value = record[field];
    if (!Array.isArray(value)) continue;
    for (const item of value) {
      if (typeof item === 'string' && item.trim()) out.push(item.trim());
    }
  }
  return [...new Set(out)];
}

/** Message d'erreur lisible : HTTP <statut> — <error> — <reason> — <details joints>. */
export function describeHttpError(status: number, data: unknown): string {
  const record = asRecord(data);
  const error = record && typeof record.error === 'string' && record.error.trim() ? record.error.trim() : '';
  const reason = record && typeof record.reason === 'string' && record.reason.trim() && record.reason.trim() !== error ? record.reason.trim() : '';
  const details = extractErrorDetails(data);
  const parts = [error || 'erreur HTTP ' + status];
  if (reason) parts.push(reason);
  if (details.length) parts.push(details.join(' · '));
  return 'HTTP ' + status + ' — ' + parts.join(' — ');
}

/** Liste des problèmes de configuration exposés par /api/health (vide si le panel est prêt). */
export function extractConfigIssues(data: unknown): string[] {
  const record = asRecord(data);
  if (!record) return [];
  if (record.ready === true) return [];
  const issues = record.configIssues;
  return Array.isArray(issues) ? issues.filter((item): item is string => typeof item === 'string' && item.trim().length > 0) : [];
}

/** Entrées d'audit d'une réponse /api/manager/actions, vide sinon. */
/** Entrées d'audit masquées : aucune valeur sensible ne doit atteindre l'affichage. */
export function parseAuditEntries(data: unknown): unknown[] {
  const record = asRecord(data);
  return record && Array.isArray(record.entries) ? record.entries.map((entry) => maskSecrets(entry)) : [];
}

/** Événements unifiés PlatformEvent renvoyés par l'API admin (déjà masqués côté serveur). */
export function parsePlatformEvents(data: unknown): Array<Record<string, unknown>> {
  const record = asRecord(data);
  if (!record || !Array.isArray(record.events)) return [];
  return record.events
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && !Array.isArray(item))
    .map((item) => maskSecrets(item) as Record<string, unknown>);
}

export interface DeploymentView {
  version: string;
  revision: string | null;
  startedAt: string | null;
  uptimeSec: number | null;
  starting: boolean;
  status: string;
}

/** Résumé réel du déploiement du bot et du panneau, sans inventer de valeur absente. */
export function describeDeployment(manager: unknown, web: unknown): { bot: DeploymentView; panel: DeploymentView } {
  const m = asRecord(manager) ?? {};
  const w = asRecord(web) ?? {};
  const str = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);
  return {
    bot: {
      version: str(m.version) ?? 'inconnue',
      revision: str(m.revision),
      startedAt: str(m.startedAt),
      uptimeSec: typeof m.uptimeSec === 'number' ? m.uptimeSec : null,
      starting: m.starting === true || m.serviceStatus === 'starting',
      status: str(m.status) ?? str(m.serviceStatus) ?? str(m.state) ?? 'inconnu',
    },
    panel: {
      version: str(w.version) ?? 'inconnue',
      revision: str(w.revision),
      startedAt: str(w.startedAt),
      uptimeSec: typeof w.uptimeSec === 'number' ? w.uptimeSec : null,
      starting: w.starting === true,
      status: w.ready === true ? 'ready' : w.ready === false ? 'config incomplète' : 'inconnu',
    },
  };
}
