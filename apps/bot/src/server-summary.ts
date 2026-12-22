/**
 * Résumé d'état serveur / santé : module pur, sans base ni Discord.
 * Il transforme le payload /health en synthèse lisible par les commandes et le panel,
 * sans jamais recopier de secret ni de détail brut non maîtrisé.
 */
import { normalizePilotageAuditReport } from '@nomite/core';
import { buildServerDigest } from '../../../packages/experience/src/server-digest';
import { intentAlertText, type PrivilegedIntentId } from './intent-notices';

export type ServerHealthStatus = 'ok' | 'degraded' | 'starting';

export interface ServerHealthModule {
  id: string;
  version: string;
  cut?: boolean;
}

export interface ServerPilotageSummary {
  ok: boolean;
  status: 'ok' | 'degraded';
  modules: number;
  configured: number;
  partial: number;
  unconfigured: number;
  disabled: number;
  unknown: number;
  cut: number;
  cacheOk: boolean;
  caches: number;
  auditTracked: number;
  alerts: string[];
}

export interface ServerHealthSummary {
  ok: boolean;
  status: ServerHealthStatus;
  statusLabel: string;
  guilds: number;
  pingMs: number;
  uptimeSec: number;
  version: string | null;
  revision: string | null;
  modulesTotal: number;
  modulesActive: number;
  modulesCut: string[];
  /** Intents privilegies manquants sur les bots en ligne (V2-72), jamais supposes par defaut. */
  intentsMissing: PrivilegedIntentId[];
  automationsAvailable: boolean;
  automationsEnabled: boolean;
  automationsLoaded: number;
  automationFailures: number;
  lastError: string | null;
  alerts: string[];
  /** Synthese bornee du contrat de pilotage unifie (V2-81), si exposee. */
  pilotage?: ServerPilotageSummary;
  digest: string;
}

export interface ServerHealthSummaryInput {
  ok: boolean;
  starting?: boolean;
  status?: string;
  guilds?: number;
  pingMs?: number;
  uptimeSec?: number;
  version?: string | null;
  revision?: string | null;
  modules?: readonly unknown[];
  moduleHealth?: unknown;
  cacheHealth?: unknown;
  pilotage?: unknown;
  automations?: unknown;
  /** Synthese des intents privilegies exposee par /health (V2-72). */
  intents?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function finiteNumber(value: unknown, fallback: number = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.round(value)) : fallback;
}

function optionalText(value: unknown, max: number = 240): string | null {
  if (typeof value !== 'string') return null;
  const clean = value.trim();
  return clean ? clean.slice(0, max) : null;
}

function redactSummaryText(value: unknown, max: number = 240): string | null {
  const clean = optionalText(value, max);
  if (!clean) return null;
  return clean
    .replace(/(bearer\s+)[A-Za-z0-9._~+\/-]+/gi, '$1[REDACTED]')
    .replace(/((?:token|secret|password|passwd|api[-_]?key)\s*[:=]\s*)[^\s,;]+/gi, '$1[REDACTED]');
}

function safeModules(raw: readonly unknown[] | undefined): ServerHealthModule[] {
  const out: ServerHealthModule[] = [];
  for (const item of raw ?? []) {
    if (!isRecord(item)) continue;
    const id = optionalText(item.id, 80);
    if (!id) continue;
    out.push({
      id,
      version: optionalText(item.version, 40) ?? '0.0.0',
      cut: item.cut === true,
    });
  }
  return out;
}


function safeMissingIntents(raw: unknown): PrivilegedIntentId[] {
  if (!isRecord(raw) || !Array.isArray(raw.missing)) return [];
  const out: PrivilegedIntentId[] = [];
  for (const value of raw.missing) {
    if ((value === 'MessageContent' || value === 'ServerMembers') && !out.includes(value)) out.push(value);
  }
  return out;
}

/** Construit une synthèse stable à partir du payload /health, même incomplet ou dégradé. */
export function buildServerHealthSummary(input: ServerHealthSummaryInput): ServerHealthSummary {
  const starting = input.starting === true || input.status === 'starting';
  const status: ServerHealthStatus = starting ? 'starting' : (!input.ok || input.status === 'degraded' ? 'degraded' : 'ok');
  const modules = safeModules(input.modules);
  const modulesCut = modules.filter((module) => module.cut === true).map((module) => module.id);
  const intentsMissing = safeMissingIntents(input.intents);
  const modulesActive = modules.length - modulesCut.length;
  const rawAutomations = input.automations;
  const automations: Record<string, unknown> = isRecord(rawAutomations) ? rawAutomations : {};
  const automationsAvailable = isRecord(rawAutomations);
  const automationStatus = isRecord(automations.status) ? automations.status : {};
  const automationsLoaded = finiteNumber(automations.automationsLoaded);
  const automationFailures = finiteNumber(automationStatus.failed);
  const lastError = redactSummaryText(automationStatus.lastError);
  let pilotage: ServerPilotageSummary | undefined;
  if (input.pilotage !== undefined && input.pilotage !== null) {
    try {
      const report = normalizePilotageAuditReport(input.pilotage);
      pilotage = {
        ok: report.ok,
        status: report.status,
        modules: report.totals.modules,
        configured: report.totals.configured,
        partial: report.totals.partial,
        unconfigured: report.totals.unconfigured,
        disabled: report.totals.disabled,
        unknown: report.totals.unknown,
        cut: report.totals.cut,
        cacheOk: report.cacheHealth.ok,
        caches: report.cacheHealth.caches,
        auditTracked: report.audit.tracked,
        alerts: report.alerts.slice(0, 8),
      };
    } catch {
      pilotage = undefined;
    }
  }
  const guilds = finiteNumber(input.guilds);
  const alerts: string[] = [];
  if (status === 'starting') alerts.push('demarrage en cours');
  if (status === 'degraded') alerts.push('service degrade');
  if (modulesCut.length > 0) alerts.push('module(s) coupe(s) : ' + modulesCut.join(', '));
  if (intentsMissing.length > 0) alerts.push('intents privilegies manquants : ' + intentAlertText(intentsMissing));
  if (automationFailures > 0) alerts.push(automationFailures + ' echec(s) automatisation');
  if (lastError) alerts.push('derniere erreur automatisation presente');
  if (status === 'ok' && guilds === 0) alerts.push('aucun serveur connecte');

  const statusLabel = status === 'starting'
    ? 'Demarrage'
    : status === 'degraded'
      ? (modules.length === 0 && guilds === 0 ? 'Indisponible' : 'Degrade')
      : (alerts.length > 0 ? 'Operationnel avec avertissements' : 'Operationnel');

  const base: Omit<ServerHealthSummary, 'digest'> = {
    ok: status === 'ok',
    status,
    statusLabel,
    guilds,
    pingMs: finiteNumber(input.pingMs),
    uptimeSec: finiteNumber(input.uptimeSec),
    version: optionalText(input.version, 40),
    revision: optionalText(input.revision, 64),
    modulesTotal: modules.length,
    modulesActive,
    modulesCut,
    intentsMissing,
    automationsAvailable,
    automationsEnabled: automations.enabled === true,
    automationsLoaded,
    automationFailures,
    lastError,
    alerts,
    ...(pilotage ? { pilotage } : {}),
  };
  return { ...base, digest: buildServerDigest({ health: base }).text };
}

function clip(value: string, max: number): string {
  return value.length <= max ? value : value.slice(0, Math.max(0, max - 1)) + '…';
}

/** Champs compatibles EmbedSpec / Discord pour les commandes de diagnostic. */
export function healthSummaryFields(summary: ServerHealthSummary): Array<{ name: string; value: string; inline?: boolean }> {
  const modulesValue = summary.modulesTotal === 0
    ? 'aucun module charge'
    : summary.modulesActive + ' / ' + summary.modulesTotal + ' actif(s)' + (summary.modulesCut.length ? ' ; coupes : ' + summary.modulesCut.join(', ') : '');
  const automationValue = !summary.automationsAvailable
    ? 'etat non expose dans cette commande'
    : (summary.automationsEnabled ? 'activees' : 'desactivees')
      + ' ; ' + summary.automationsLoaded + ' chargee(s)'
      + (summary.automationFailures > 0 ? ' ; ' + summary.automationFailures + ' echec(s)' : '');
  const versionValue = (summary.version ?? '-') + (summary.revision ? ' ; ' + summary.revision.slice(0, 12) : '');
  const fields: Array<{ name: string; value: string; inline?: boolean }> = [
    { name: 'Sante', value: summary.statusLabel, inline: true },
    { name: 'Serveurs', value: String(summary.guilds), inline: true },
    { name: 'Latence', value: summary.pingMs + ' ms', inline: true },
    { name: 'Modules', value: clip(modulesValue, 1024), inline: false },
    { name: 'Automatisations', value: clip(automationValue, 1024), inline: false },
    { name: 'Version', value: clip(versionValue, 1024), inline: false },
  ];
  if (summary.pilotage) {
    const p = summary.pilotage;
    fields.push({ name: 'Pilotage', value: clip((p.ok ? 'ok' : 'degrade') + ' ; modules ' + p.configured + '/' + p.modules + ' configures ; caches ' + p.caches + (p.alerts.length ? ' ; ' + p.alerts.join(' ; ') : ''), 1024), inline: false });
  }
  if (summary.alerts.length > 0) fields.push({ name: 'Alertes', value: clip(summary.alerts.join(' ; '), 1024), inline: false });
  if (summary.digest) fields.push({ name: 'Digest', value: clip(summary.digest, 1024), inline: false });
  return fields;
}

export function formatServerHealthForCommand(summary: ServerHealthSummary): {
  title: string;
  description: string;
  fields: Array<{ name: string; value: string; inline?: boolean }>;
  footer: string;
} {
  return {
    title: 'Sante du service',
    description: summary.statusLabel + ' - ' + summary.guilds + ' serveur(s), ' + summary.modulesActive + ' module(s) actif(s).',
    fields: healthSummaryFields(summary),
    footer: 'n0mit GestionBot -Ext',
  };
}

/** Forme compacte et sure pour le panel intégré (aucune donnee sensible). */
export function formatServerHealthForPanel(summary: ServerHealthSummary): Record<string, unknown> {
  return {
    status: summary.status,
    label: summary.statusLabel,
    ok: summary.ok,
    guilds: summary.guilds,
    pingMs: summary.pingMs,
    uptimeSec: summary.uptimeSec,
    modules: { total: summary.modulesTotal, active: summary.modulesActive, cut: [...summary.modulesCut] },
    intents: { missing: [...summary.intentsMissing] },
    automations: { available: summary.automationsAvailable, enabled: summary.automationsEnabled, loaded: summary.automationsLoaded, failures: summary.automationFailures },
    alerts: [...summary.alerts],
    ...(summary.pilotage ? { pilotage: summary.pilotage } : {}),
    version: summary.version,
    revision: summary.revision,
    digest: summary.digest,
  };
}
