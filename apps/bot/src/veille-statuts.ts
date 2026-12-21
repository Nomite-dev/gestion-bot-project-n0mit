/** Extension interne « veille-statuts » : synthèse locale et déterministe des états de services. */

export const VEILLE_STATUTS_EXTENSION_ID = 'veille-statuts';

export type VeilleStatutLevel = 'ok' | 'degraded' | 'down' | 'unknown';

export interface VeilleStatutsCheck {
  service: string;
  label: string;
  raw: string;
  level: VeilleStatutLevel;
}

export interface VeilleStatutsAnswer {
  overall: VeilleStatutLevel;
  label: string;
  summary: string;
  checks: VeilleStatutsCheck[];
  issues: string[];
  watched: string[];
}

/** Services connus proposés en exemple ; tout autre nom reste accepté. */
export const VEILLE_STATUTS_SERVICES: ReadonlyArray<{ id: string; label: string }> = Object.freeze([
  { id: 'bot', label: 'Bot Discord' },
  { id: 'render', label: 'Hébergement Render' },
  { id: 'db', label: 'Base de données' },
  { id: 'discord', label: 'API Discord' },
  { id: 'partenariats', label: 'Partenariats' },
]);

const LEVEL_LABELS: Record<VeilleStatutLevel, string> = Object.freeze({
  ok: 'Opérationnel',
  degraded: 'Dégradé',
  down: 'Hors ligne',
  unknown: 'Inconnu',
});

function normalizeStatusText(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

function parseLevel(raw: string): VeilleStatutLevel {
  const value = normalizeStatusText(raw).replace(/[^a-z0-9?_-]/g, '');
  if (['ok', 'up', 'online', 'enligne', 'vert', 'healthy', 'sain', 'actif'].includes(value)) return 'ok';
  if (['degraded', 'degrade', 'warning', 'lent', 'partiel', 'partial', 'jaune', 'instable'].includes(value)) return 'degraded';
  if (['down', 'ko', 'offline', 'horsligne', 'rouge', 'hs', 'outage', 'panne', 'indisponible'].includes(value)) return 'down';
  return 'unknown';
}

function serviceLabel(service: string): string {
  const key = normalizeStatusText(service).replace(/_/g, '-');
  const known = VEILLE_STATUTS_SERVICES.find((item) => item.id === key);
  return known ? known.label : service.slice(0, 40);
}

/**
 * Évalue une liste de contrôles au format « service=statut » (virgules, points-virgules
 * ou espaces acceptés). Aucune entrée réseau : le handler reste local et testable.
 */
export function answerVeilleStatuts(input: string): VeilleStatutsAnswer {
  const text = String(input ?? '').trim();
  const watched = VEILLE_STATUTS_SERVICES.map((item) => item.id);
  if (!text) {
    return {
      overall: 'unknown',
      label: LEVEL_LABELS.unknown,
      summary: 'Indique l’état des services à surveiller, par exemple : bot=ok, render=ok, db=degraded.',
      checks: [],
      issues: [],
      watched,
    };
  }

  const prepared = text.replace(/\s*([=:])\s*/g, '=').replace(/[;,]/g, ' ');
  const tokens = prepared.split(/\s+/).filter(Boolean);
  const byService = new Map<string, VeilleStatutsCheck>();
  for (const token of tokens) {
    const separator = token.indexOf('=');
    const rawService = separator >= 0 ? token.slice(0, separator) : token;
    const rawStatus = separator >= 0 ? token.slice(separator + 1) : 'inconnu';
    const service = normalizeStatusText(rawService).replace(/_/g, '-');
    if (!service) continue;
    const level = parseLevel(rawStatus);
    byService.set(service, {
      service,
      label: serviceLabel(service),
      raw: rawStatus || 'inconnu',
      level,
    });
  }

  const checks = [...byService.values()];
  const down = checks.filter((check) => check.level === 'down').length;
  const degraded = checks.filter((check) => check.level === 'degraded').length;
  const unknown = checks.filter((check) => check.level === 'unknown').length;

  let overall: VeilleStatutLevel = 'unknown';
  if (checks.length > 0) {
    if (down > 0) overall = 'down';
    else if (degraded > 0) overall = 'degraded';
    else if (unknown === 0) overall = 'ok';
  }

  const summary = overall === 'ok'
    ? 'Tous les services surveillés sont opérationnels (' + checks.length + ' contrôle(s)).'
    : overall === 'degraded'
      ? 'Attention : ' + degraded + ' service(s) dégradé(s) sur ' + checks.length + ' contrôle(s).'
      : overall === 'down'
        ? 'Incident : ' + down + ' service(s) hors ligne sur ' + checks.length + ' contrôle(s).'
        : 'État inconnu : aucun contrôle exploitable. Format attendu : bot=ok, render=degraded.';

  const issues = checks
    .filter((check) => check.level !== 'ok')
    .map((check) => check.label + ' : ' + LEVEL_LABELS[check.level] + ' (' + check.raw + ')');

  return { overall, label: LEVEL_LABELS[overall], summary, checks, issues, watched };
}
