export type ComponentState = 'ok' | 'degraded' | 'down' | 'unknown';
export type OverallState = 'ok' | 'degraded' | 'down';

export interface ComponentHealth {
  name: string;
  status: ComponentState;
  message?: string;
  details?: Record<string, unknown>;
  checkedAt?: string;
}

export interface ObservabilityReport {
  ok: boolean;
  status: OverallState;
  components: ComponentHealth[];
  alerts: Array<{ level: 'info' | 'warning' | 'critical'; component: string; message: string }>;
  checkedAt: string;
  version: string | null;
  revision: string | null;
  errors: Array<{ component: string; message: string; at: string }>;
}

export interface ObservabilityInput {
  components: ComponentHealth[];
  version?: string | null;
  revision?: string | null;
  errors?: Array<{ component: string; message: string; at?: string }>;
  now?: Date;
}

const SECRET_KEY = /(token|secret|password|passwd|pwd|api[_-]?key|authorization|cookie|database_url|dsn|credential|private[_-]?key)/i;
const BEARER = /Bearer\s+[A-Za-z0-9._~+/=-]+/gi;
const URL_CREDENTIALS = /([a-z][a-z0-9+.-]*:\/\/)([^\s:/@]+):([^\s@]+)@/gi;
const LONG_TOKEN = /\b(?:sk|pk|rk|ghp|gho|ghs|glpat|vhp|xox[baprs])_[A-Za-z0-9_-]{8,}\b/g;
const KEY_VALUE = /\b(token|secret|password|passwd|pwd|api[_-]?key|authorization|cookie|database_url|dsn|credential)=([^\s&;,]+)/gi;

export function redactSecrets<T>(value: T): T {
  if (typeof value === 'string') {
    return value.replace(BEARER, 'Bearer [REDACTED]').replace(URL_CREDENTIALS, '$1[REDACTED]@').replace(KEY_VALUE, '$1=[REDACTED]').replace(LONG_TOKEN, '[REDACTED]') as T;
  }
  if (Array.isArray(value)) return value.map((item) => redactSecrets(item)) as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SECRET_KEY.test(key) ? '[REDACTED]' : redactSecrets(item);
    }
    return out as T;
  }
  return value;
}

export function sanitizeErrorText(error: unknown): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : JSON.stringify(error);
  return redactSecrets(String(raw ?? 'Erreur inconnue')).slice(0, 500);
}

export function buildObservabilityReport(input: ObservabilityInput): ObservabilityReport {
  const now = input.now ?? new Date();
  const checkedAt = now.toISOString();
  const components = input.components.map((c) => ({
    ...c,
    message: c.message ? redactSecrets(c.message) : c.message,
    details: c.details ? redactSecrets(c.details) : c.details,
    checkedAt: c.checkedAt ?? checkedAt,
  }));
  const alerts: ObservabilityReport['alerts'] = [];
  for (const component of components) {
    if (component.status === 'down') alerts.push({ level: 'critical', component: component.name, message: redactSecrets(component.message ?? 'Composant indisponible') });
    else if (component.status === 'degraded') alerts.push({ level: 'warning', component: component.name, message: redactSecrets(component.message ?? 'Composant dégradé') });
    else if (component.status === 'unknown') alerts.push({ level: 'info', component: component.name, message: redactSecrets(component.message ?? 'État inconnu') });
  }
  const errors = (input.errors ?? []).map((e) => ({ component: e.component, message: sanitizeErrorText(e.message), at: e.at ?? checkedAt }));
  for (const error of errors) alerts.push({ level: 'warning', component: error.component, message: error.message });
  const hasDown = components.some((c) => c.status === 'down');
  const hasDegraded = components.some((c) => c.status === 'degraded' || c.status === 'unknown') || errors.length > 0;
  const status: OverallState = hasDown ? 'down' : hasDegraded ? 'degraded' : 'ok';
  return {
    ok: status === 'ok',
    status,
    components,
    alerts,
    checkedAt,
    version: input.version ?? null,
    revision: input.revision ?? null,
    errors,
  };
}

export function healthAlertTransitions(previousStatus: OverallState | null, nextStatus: OverallState): Array<{ level: 'info' | 'warning' | 'critical'; message: string }> {
  if (previousStatus === nextStatus) return [];
  if (nextStatus === 'down') return [{ level: 'critical', message: 'Le service est passé en état indisponible.' }];
  if (nextStatus === 'degraded') return [{ level: 'warning', message: 'Le service est passé en état dégradé.' }];
  if (previousStatus === 'down' || previousStatus === 'degraded') return [{ level: 'info', message: 'Le service est revenu à un état sain.' }];
  return [];
}

export function detailedHealthComponents(input: { bot: ComponentState | boolean; web: ComponentState | boolean; database: ComponentState | boolean; migrations: { applied: boolean; count?: number; pending?: number; lastMigration?: string | null } }): ComponentHealth[] {
  const state = (ok: boolean | ComponentState): ComponentState => (typeof ok === 'boolean' ? (ok ? 'ok' : 'down') : ok);
  return [
    { name: 'bot', status: state(input.bot), message: state(input.bot) === 'ok' ? 'Bot connecté' : 'Bot indisponible' },
    { name: 'web', status: state(input.web), message: state(input.web) === 'ok' ? 'Panel web disponible' : 'Panel web indisponible' },
    { name: 'postgresql', status: state(input.database), message: state(input.database) === 'ok' ? 'Base PostgreSQL accessible' : 'Base PostgreSQL inaccessible' },
    { name: 'migrations', status: input.migrations.applied && (input.migrations.pending ?? 0) === 0 ? 'ok' : 'degraded', message: input.migrations.applied ? (input.migrations.pending ? input.migrations.pending + ' migration(s) en attente' : (input.migrations.count ?? 0) + ' migration(s) appliquée(s)') : 'Migrations non vérifiées', details: { count: input.migrations.count ?? null, pending: input.migrations.pending ?? null, lastMigration: input.migrations.lastMigration ?? null } },
  ];
}
