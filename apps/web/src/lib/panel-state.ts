/**
 * Helpers d'état du panel web : messages d'erreur lisibles, parsing des
 * métadonnées d'action et des réponses d'audit. Aucune logique métier du bot.
 */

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
export function parseAuditEntries(data: unknown): unknown[] {
  const record = asRecord(data);
  return record && Array.isArray(record.entries) ? record.entries : [];
}
