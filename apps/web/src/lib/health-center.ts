import { maskSecrets } from './dashboard-format';

/** Seuils de latence du bot, en millisecondes. */
export const HEALTH_LATENCY = { goodMs: 250, warnMs: 800 } as const;
/** Au-delà de ce temps de fonctionnement, un demarrage lent n'est plus un cold start. */
export const COLD_START_MAX_UPTIME_SEC = 120;
/** Invariants de commandes slash de la 0.5.0 : toute derive doit etre signalee. */
export const SLASH_INVARIANTS = { available: 435, unique: 223, ignored: 23, groupedSubcommands: 228 } as const;
/** Nombre d'emojis Lucide synchronises attendus. */
export const LUCIDE_EMOJI_TOTAL = 12;

export type HealthLevel = 'ok' | 'warn' | 'critical';
export type IncidentSeverity = 'info' | 'warning' | 'critical';

export interface HealthIncident {
  id: string;
  severity: IncidentSeverity;
  title: string;
  detail: string;
  at: string | null;
}

export interface DeploymentEntry {
  id: string;
  commit: string | null;
  status: string;
  startedAt: string | null;
  finishedAt: string | null;
  durationSec: number | null;
}

export interface HealthCenterInput {
  /** Reponse brute de /health ou du manager. */
  health: unknown;
  /** Historique de deploiements (deja lu ailleurs, jamais ecrit ici). */
  deployments?: unknown[];
  /** Nombre de cartes d'emojis Lucide synchronisees, si connu. */
  emojisSynced?: number | null;
  now?: string;
}

export interface HealthCenterView {
  generatedAt: string;
  status: HealthLevel;
  headline: string;
  service: {
    ok: boolean | null;
    state: string | null;
    version: string | null;
    revision: string | null;
    uptimeSec: number | null;
    pingMs: number | null;
    guilds: number | null;
  };
  latency: { pingMs: number | null; level: HealthLevel; coldStart: boolean };
  modules: { total: number; cut: number; errors: string[] };
  slash: {
    available: number | null;
    unique: number | null;
    ignored: number | null;
    groupedSubcommands: number | null;
    duplicates: number | null;
    consistent: boolean;
  };
  emojis: { expected: number; synced: number | null; consistent: boolean | null };
  deployments: DeploymentEntry[];
  incidents: HealthIncident[];
  sources: { health: 'live' | 'absent'; deployments: 'fourni' | 'absent' };
  readOnly: true;
  masking: 'strict';
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function optionalString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function optionalNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function toIso(value: unknown): string | null {
  const raw = optionalString(value);
  if (!raw) return null;
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
}

/** Classe une latence selon les seuils publics. */
export function classifyLatency(pingMs: number | null): HealthLevel {
  if (pingMs === null) return 'warn';
  if (pingMs <= HEALTH_LATENCY.goodMs) return 'ok';
  if (pingMs <= HEALTH_LATENCY.warnMs) return 'warn';
  return 'critical';
}

/** Vrai si le service vient de demarrer et repond lentement. */
export function isColdStart(uptimeSec: number | null, pingMs: number | null): boolean {
  if (uptimeSec === null || pingMs === null) return false;
  return uptimeSec <= COLD_START_MAX_UPTIME_SEC && pingMs > HEALTH_LATENCY.goodMs;
}

/** Normalise une ligne d'historique de deploiement, sans jamais inventer de valeur. */
export function normalizeDeployment(item: unknown, index: number): DeploymentEntry | null {
  const row = record(item);
  if (!row) return null;
  const startedAt = toIso(row.startedAt ?? row.createdAt ?? row.at);
  const finishedAt = toIso(row.finishedAt ?? row.updatedAt ?? row.endedAt);
  const explicit = optionalNumber(row.durationSec);
  const computed =
    explicit !== null || !startedAt || !finishedAt
      ? explicit
      : Math.max(0, Math.round((Date.parse(finishedAt) - Date.parse(startedAt)) / 1000));
  const status = optionalString(row.status) ?? (row.ok === true ? 'live' : row.ok === false ? 'failed' : 'inconnu');
  return {
    id: optionalString(row.id) ?? optionalString(row.deployId) ?? 'deploiement-' + (index + 1),
    commit: optionalString(row.commit) ?? optionalString(row.commitSha) ?? optionalString(row.revision),
    status,
    startedAt,
    finishedAt,
    durationSec: computed,
  };
}

function readModules(raw: Record<string, unknown>): { total: number; cut: number; errors: string[] } {
  const candidates = raw.modules ?? raw.moduleHealth ?? raw.modulesHealth;
  const list = Array.isArray(candidates) ? candidates : [];
  const errors: string[] = [];
  let cut = 0;
  for (const item of list) {
    if (typeof item === 'string') continue;
    const row = record(item);
    if (!row) continue;
    const isCut = row.cut === true || row.enabled === false || row.disabled === true;
    if (isCut) cut += 1;
    const error = optionalString(row.error) ?? optionalString(row.lastError);
    if (error && !errors.includes(error)) errors.push(error);
  }
  if (Array.isArray(raw.errors)) {
    for (const item of raw.errors) {
      const text = optionalString(item);
      if (text && !errors.includes(text)) errors.push(text);
    }
  }
  return { total: list.length, cut, errors };
}

function readSlash(raw: Record<string, unknown>): HealthCenterView['slash'] {
  const slash = record(raw.slash);
  const counts = slash ? record(slash.counts) ?? slash : {};
  const available = optionalNumber(counts.available);
  const unique = optionalNumber(counts.unique);
  const ignored = optionalNumber(counts.ignored);
  const groupedSubcommands = optionalNumber(counts.groupedSubcommands);
  const duplicates = optionalNumber(counts.duplicates);
  const known = available !== null && unique !== null && ignored !== null;
  const consistent =
    known &&
    available === SLASH_INVARIANTS.available &&
    unique === SLASH_INVARIANTS.unique &&
    ignored === SLASH_INVARIANTS.ignored &&
    (duplicates === null || duplicates === 0) &&
    (groupedSubcommands === null || groupedSubcommands === SLASH_INVARIANTS.groupedSubcommands);
  return { available, unique, ignored, groupedSubcommands, duplicates, consistent };
}

/** Construit le modele du centre de sante. Lecture seule, aucun effet de bord. */
export function buildHealthCenter(input: HealthCenterInput): HealthCenterView {
  const raw = record(input.health);
  const generatedAt = input.now ?? new Date().toISOString();
  const incidents: HealthIncident[] = [];

  const ok = raw && typeof raw.ok === 'boolean' ? raw.ok : raw ? null : null;
  const state = raw ? optionalString(raw.state) ?? optionalString(raw.status) ?? null : null;
  const version = raw ? optionalString(raw.version) ?? null : null;
  const revision = raw ? optionalString(raw.revision) ?? null : null;
  const uptimeSec = raw ? optionalNumber(raw.uptimeSec) ?? optionalNumber(raw.uptime) ?? null : null;
  const pingMs = raw ? optionalNumber(raw.pingMs) ?? optionalNumber(raw.ping) ?? null : null;
  const guilds = raw ? optionalNumber(raw.guilds) ?? optionalNumber(record(raw.guilds)?.count) ?? null : null;

  const level = classifyLatency(pingMs);
  const coldStart = isColdStart(uptimeSec, pingMs);
  const modules = raw ? readModules(raw) : { total: 0, cut: 0, errors: [] };
  const slash = raw ? readSlash(raw) : { available: null, unique: null, ignored: null, groupedSubcommands: null, duplicates: null, consistent: false };
  const synced = input.emojisSynced ?? null;
  const emojisConsistent = synced === null ? null : synced === LUCIDE_EMOJI_TOTAL;

  const deployments = (input.deployments ?? [])
    .map((item, index) => normalizeDeployment(item, index))
    .filter((item): item is DeploymentEntry => item !== null)
    .sort((a, b) => Date.parse(b.startedAt ?? '1970-01-01') - Date.parse(a.startedAt ?? '1970-01-01'));

  if (!raw) {
    incidents.push({ id: 'health_indisponible', severity: 'critical', title: 'Sante indisponible', detail: 'Aucune reponse de /health : service injoignable ou panneau non configure.', at: null });
  } else {
    if (ok === false) {
      incidents.push({ id: 'service_degrade', severity: 'critical', title: 'Service degrade', detail: optionalString(raw.error) ?? 'Le service se declare en echec.', at: null });
    }
    if (raw.reconnectRequired === true) {
      incidents.push({ id: 'reconnexion_requise', severity: 'warning', title: 'Reconnexion Discord requise', detail: 'Le bot demande une reconnexion a la passerelle.', at: null });
    }
    if (level === 'critical') {
      incidents.push({ id: 'latence_critique', severity: 'critical', title: 'Latence critique', detail: 'Ping de ' + String(pingMs) + ' ms, au-dela de ' + String(HEALTH_LATENCY.warnMs) + ' ms.', at: null });
    } else if (level === 'warn' && pingMs !== null) {
      incidents.push({ id: 'latence_elevee', severity: 'warning', title: 'Latence elevee', detail: 'Ping de ' + String(pingMs) + ' ms, au-dela de ' + String(HEALTH_LATENCY.goodMs) + ' ms.', at: null });
    }
    if (coldStart) {
      incidents.push({ id: 'cold_start', severity: 'info', title: 'Demarrage a froid', detail: 'Service demarre depuis ' + String(uptimeSec) + ' s et ping de ' + String(pingMs) + ' ms : premier appel apres veille.', at: null });
    }
    if (modules.cut > 0) {
      incidents.push({ id: 'modules_coupes', severity: 'warning', title: 'Modules coupes', detail: String(modules.cut) + ' module(s) desactive(s) sur ' + String(modules.total) + '.', at: null });
    }
    if (modules.errors.length > 0) {
      incidents.push({ id: 'erreurs_modules', severity: 'warning', title: 'Erreurs de modules', detail: modules.errors.slice(0, 3).join(' ; '), at: null });
    }
    if (!slash.consistent && slash.available !== null) {
      incidents.push({ id: 'invariants_slash', severity: 'warning', title: 'Invariants slash derives', detail: 'Attendu 435 / 223 / 23 (228 groupees, 0 doublon) ; lu ' + String(slash.available) + ' / ' + String(slash.unique) + ' / ' + String(slash.ignored) + '.', at: null });
    }
    if (emojisConsistent === false) {
      incidents.push({ id: 'emojis_desynchronises', severity: 'warning', title: 'Emojis Lucide incomplets', detail: String(synced) + ' cartes synchronisees sur ' + String(LUCIDE_EMOJI_TOTAL) + ' attendues.', at: null });
    }
    const latest = deployments[0];
    if (latest && latest.status !== 'live') {
      incidents.push({ id: 'deploiement_non_live', severity: 'warning', title: 'Dernier deploiement non live', detail: 'Deploiement ' + latest.id + ' en etat ' + latest.status + '.', at: latest.startedAt });
    }
  }

  const critical = incidents.some((item) => item.severity === 'critical');
  const warning = incidents.some((item) => item.severity === 'warning');
  const status: HealthLevel = critical ? 'critical' : warning ? 'warn' : 'ok';

  const view: HealthCenterView = {
    generatedAt,
    status,
    headline: status === 'critical' ? 'Incident en cours' : status === 'warn' ? 'Service a surveiller' : 'Service sain',
    service: { ok, state, version, revision, uptimeSec, pingMs, guilds },
    latency: { pingMs, level, coldStart },
    modules,
    slash,
    emojis: { expected: LUCIDE_EMOJI_TOTAL, synced, consistent: emojisConsistent },
    deployments,
    incidents,
    sources: { health: raw ? 'live' : 'absent', deployments: deployments.length > 0 ? 'fourni' : 'absent' },
    readOnly: true,
    masking: 'strict',
  };

  return maskSecrets(view) as HealthCenterView;
}
