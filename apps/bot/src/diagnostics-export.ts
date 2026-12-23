/** V2-102 - export borne JSON/Markdown des diagnostics de passation, sans secret. */
import { redactSecrets } from '@nomite/core';
import { documentedSlashDiagnostic } from './slash-report';
import type { ServerHandoverReport } from './server-handover';

export type HandoverExportFormat = 'txt' | 'json' | 'markdown';
export const HANDOVER_EXPORT_JSON_MAX = 16000;
export const HANDOVER_EXPORT_MARKDOWN_MAX = 12000;
export const HANDOVER_EXPORT_ITEMS_MAX = 50;
const CLEAN_MAX = 240;

export interface HandoverDiagnosticsSources {
  slash?: unknown;
  modules?: unknown;
  apiKeys?: unknown;
  extensions?: unknown;
  generatedAt?: string;
}

export interface HandoverDiagnosticsProviders {
  slash?: () => unknown | Promise<unknown>;
  modules?: () => unknown | Promise<unknown>;
  apiKeys?: (scope: { botId: string; guildId: string }) => unknown | Promise<unknown>;
  extensions?: (scope: { botId: string; guildId: string }) => unknown | Promise<unknown>;
}

export interface HandoverDiagnosticsExport {
  version: 1;
  kind: 'passation-diagnostics';
  generatedAt: string;
  ok: boolean;
  partial: boolean;
  unavailable: string[];
  sources: Record<string, string>;
  report: Record<string, unknown>;
  slash: Record<string, unknown>;
  modules: Record<string, unknown>;
  apiKeys: Record<string, unknown>;
  extensions: Record<string, unknown>;
}

interface SectionResult {
  available: boolean;
  value: Record<string, unknown>;
}

function asRecord(value: unknown): Record<string, any> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : null;
}

function clean(value: unknown, max: number = CLEAN_MAX): string {
  const raw = value == null ? '' : String(value);
  return redactSecrets(raw.replace(/[\r\n\t]+/g, ' ').trim()).slice(0, max);
}

function cleanMultiline(value: unknown, max: number): string {
  const raw = value == null ? '' : String(value);
  return redactSecrets(raw).slice(0, max);
}

function intOr(value: unknown, fallback: number = 0): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.floor(n));
}

function boolOr(value: unknown, fallback: boolean = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function safeMaskedKey(value: unknown): string | null {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return null;
  const tail = raw.replace(/[^A-Za-z0-9]/g, '').slice(-4);
  return tail ? '****' + tail : '****';
}

function normalizeReport(report: ServerHandoverReport): Record<string, unknown> {
  const checks = Array.isArray(report.checks) ? report.checks.slice(0, 12).map((check) => ({
    id: clean(check.id, 64),
    label: clean(check.label, 120),
    etat: clean(check.etat, 16),
    detail: clean(check.detail, 240),
    action: check.action ? clean(check.action, 180) : null,
  })) : [];
  const counts = asRecord(report.counts) ?? {};
  return {
    version: report.version,
    generatedAt: clean(report.generatedAt, 40),
    ok: report.ok === true,
    partial: report.partial === true,
    bot: { id: clean(report.bot?.id, 64), name: clean(report.bot?.name, 120) },
    guild: { id: clean(report.guild?.id, 64), name: clean(report.guild?.name, 120), memberCount: intOr(report.guild?.memberCount) },
    counts: { ok: intOr(counts.ok), warn: intOr(counts.warn), fail: intOr(counts.fail), unknown: intOr(counts.unknown) },
    checks,
    text: cleanMultiline(report.text, 4000),
  };
}

function normalizeSlash(raw: unknown): SectionResult {
  const rec = asRecord(raw);
  if (!rec) {
    const fallback = documentedSlashDiagnostic();
    return {
      available: false,
      value: {
        source: fallback.source,
        documented: fallback.documented,
        limits: { ...fallback.limits },
        counts: { ...fallback.counts },
        ignored: {
          count: fallback.ignored.count,
          names: [...fallback.ignored.names],
          listTruncated: fallback.ignored.listTruncated,
          reason: fallback.ignored.reason,
          fallback: fallback.ignored.fallback,
          aliasesPreserved: fallback.ignored.aliasesPreserved,
        },
        fallbackUsed: 'documented-snapshot',
      },
    };
  }
  const counts = asRecord(rec.counts) ?? {};
  const ignored = asRecord(rec.ignored) ?? {};
  const limits = asRecord(rec.limits) ?? {};
  const names = Array.isArray(ignored.names)
    ? ignored.names.slice(0, HANDOVER_EXPORT_ITEMS_MAX).map((name) => clean(name, 64)).filter(Boolean)
    : [];
  return {
    available: true,
    value: {
      source: clean(rec.source, 40) || 'runtime-plan',
      documented: boolOr(rec.documented),
      limits: { global: intOr(limits.global, 100), perGuild: intOr(limits.perGuild, 100), subcommandsPerParent: intOr(limits.subcommandsPerParent, 25) },
      counts: {
        available: intOr(counts.available, 435),
        unique: intOr(counts.unique, 223),
        global: intOr(counts.global, 100),
        perGuild: intOr(counts.perGuild, 100),
        ignored: intOr(counts.ignored ?? ignored.count, 23),
        duplicates: intOr(counts.duplicates),
        groupedSubcommands: intOr(counts.groupedSubcommands),
      },
      ignored: {
        count: intOr(ignored.count ?? counts.ignored, 23),
        names,
        listTruncated: boolOr(ignored.listTruncated),
        reason: clean(ignored.reason, 180),
        fallback: clean(ignored.fallback, 40) || 'prefixe+aide',
        aliasesPreserved: ignored.aliasesPreserved !== false,
      },
    },
  };
}

function normalizeModules(raw: unknown): SectionResult {
  const rec = asRecord(raw);
  if (!rec) {
    return {
      available: false,
      value: { status: 'indisponible', total: 0, active: 0, cut: 0, faultsRecent: 0, items: [], listTruncated: false },
    };
  }
  const rawModules = Array.isArray(rec.modules) ? rec.modules : [];
  const items = rawModules.slice(0, HANDOVER_EXPORT_ITEMS_MAX).map((item) => {
    const row = asRecord(item);
    if (!row) return null;
    return {
      id: clean(row.id, 64),
      status: clean(row.status, 24) || 'unknown',
      cut: boolOr(row.cut),
      executions: intOr(row.executions),
      faultsRecent: intOr(row.faultsRecent),
    };
  }).filter((item) => item !== null) as Array<Record<string, unknown>>;
  const totals = asRecord(rec.totals) ?? {};
  const total = intOr(totals.modules, rawModules.length);
  const cut = intOr(totals.cut, items.filter((item) => item.cut === true).length);
  return {
    available: true,
    value: {
      ok: boolOr(rec.ok),
      status: clean(rec.status, 24) || 'unknown',
      total,
      active: Math.max(0, total - cut),
      cut,
      faultsRecent: intOr(totals.faultsRecent),
      alerts: Array.isArray(rec.alerts) ? rec.alerts.slice(0, 8).map((alert) => clean(alert, 160)) : [],
      items,
      listTruncated: rawModules.length > HANDOVER_EXPORT_ITEMS_MAX,
    },
  };
}

function normalizeHygiene(raw: unknown): Record<string, unknown> {
  const rec = asRecord(raw) ?? {};
  return {
    status: clean(rec.status, 24) || 'unknown',
    ageDays: rec.ageDays == null ? null : intOr(rec.ageDays),
    updatedAt: rec.updatedAt ? clean(rec.updatedAt, 40) : null,
    expiresAt: rec.expiresAt ? clean(rec.expiresAt, 40) : null,
    message: clean(rec.message, 160),
  };
}

function normalizeTest(raw: unknown): Record<string, unknown> | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  return { at: clean(rec.at, 40), ok: boolOr(rec.ok), summary: clean(rec.summary, 160) };
}

function normalizeApiKeys(raw: unknown): SectionResult {
  const rec = asRecord(raw);
  if (!rec) {
    return {
      available: false,
      value: {
        status: 'indisponible',
        ai: { configured: false, keyMasked: null, provider: null, active: false, hygiene: normalizeHygiene(null) },
        blacklist: { configured: false, keyMasked: null, hygiene: normalizeHygiene(null) },
        lastTests: { ai: null, blacklist: null },
      },
    };
  }
  const ai = asRecord(rec.ai) ?? {};
  const blacklist = asRecord(rec.blacklist) ?? {};
  const tests = asRecord(rec.lastTests) ?? {};
  return {
    available: true,
    value: {
      ok: boolOr(rec.ok, true),
      ai: {
        configured: boolOr(ai.configured),
        keyMasked: safeMaskedKey(ai.keyMasked),
        provider: clean(ai.provider, 40) || null,
        active: boolOr(ai.active),
        updatedAt: ai.updatedAt ? clean(ai.updatedAt, 40) : null,
        hygiene: normalizeHygiene(ai.hygiene),
      },
      blacklist: {
        configured: boolOr(blacklist.configured),
        keyMasked: safeMaskedKey(blacklist.keyMasked),
        updatedAt: blacklist.updatedAt ? clean(blacklist.updatedAt, 40) : null,
        hygiene: normalizeHygiene(blacklist.hygiene),
      },
      lastTests: { ai: normalizeTest(tests.ai), blacklist: normalizeTest(tests.blacklist) },
    },
  };
}

function normalizeExtensions(raw: unknown): SectionResult {
  if (!Array.isArray(raw)) {
    return {
      available: false,
      value: { status: 'indisponible', count: 0, items: [], listTruncated: false },
    };
  }
  const items = raw.slice(0, HANDOVER_EXPORT_ITEMS_MAX).map((item) => {
    const row = asRecord(item);
    if (!row) return null;
    const health = asRecord(row.health) ?? {};
    return {
      id: clean(row.id, 64),
      name: clean(row.name, 120),
      status: clean(row.status, 40),
      installed: boolOr(row.installed),
      active: boolOr(row.active),
      unavailable: boolOr(row.unavailable),
      protected: boolOr(row.protected),
      quotaExempt: boolOr(row.quotaExempt),
      health: { status: clean(health.status, 24) || 'unknown', label: clean(health.label, 80) },
      commands: Array.isArray(row.commands) ? row.commands.slice(0, 12).map((command) => clean(command, 40)).filter(Boolean) : [],
    };
  }).filter((item) => item !== null) as Array<Record<string, unknown>>;
  return {
    available: true,
    value: { count: raw.length, items, listTruncated: raw.length > HANDOVER_EXPORT_ITEMS_MAX },
  };
}

export function normalizeHandoverExportFormat(raw: unknown): HandoverExportFormat {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (value === 'json') return 'json';
  if (value === 'markdown' || value === 'md') return 'markdown';
  return 'txt';
}

/** Construit un export strictement borne, a partir de champs whitelistes uniquement. */
export function buildHandoverDiagnosticsExport(
  report: ServerHandoverReport,
  sources: HandoverDiagnosticsSources,
  nowMs: number = Date.now(),
): HandoverDiagnosticsExport {
  const slash = normalizeSlash(sources.slash);
  const modules = normalizeModules(sources.modules);
  const apiKeys = normalizeApiKeys(sources.apiKeys);
  const extensions = normalizeExtensions(sources.extensions);
  const unavailable: string[] = [];
  if (!slash.available) unavailable.push('slash');
  if (!modules.available) unavailable.push('modules');
  if (!apiKeys.available) unavailable.push('apiKeys');
  if (!extensions.available) unavailable.push('extensions');
  const partial = report.partial === true || unavailable.length > 0;
  const generatedAt = sources.generatedAt ? clean(sources.generatedAt, 40) : new Date(nowMs).toISOString();
  return {
    version: 1,
    kind: 'passation-diagnostics',
    generatedAt,
    ok: report.ok === true && unavailable.length === 0,
    partial,
    unavailable,
    sources: {
      slash: slash.available ? 'runtime-plan' : 'documented-snapshot',
      modules: modules.available ? 'runtime' : 'unavailable',
      apiKeys: apiKeys.available ? 'vault-masked' : 'unavailable',
      extensions: extensions.available ? 'lifecycle' : 'unavailable',
    },
    report: normalizeReport(report),
    slash: slash.value,
    modules: modules.value,
    apiKeys: apiKeys.value,
    extensions: extensions.value,
  };
}

function boundedMarkdown(value: string): string {
  if (value.length <= HANDOVER_EXPORT_MARKDOWN_MAX) return value;
  const suffix = '\n[export tronque]';
  return value.slice(0, HANDOVER_EXPORT_MARKDOWN_MAX - suffix.length) + suffix;
}

/** Rendu Markdown lisible, borne et sans secret. */
export function renderHandoverDiagnosticsMarkdown(data: HandoverDiagnosticsExport): string {
  const report = asRecord(data.report) ?? {};
  const guild = asRecord(report.guild) ?? {};
  const bot = asRecord(report.bot) ?? {};
  const counts = asRecord(report.counts) ?? {};
  const slash = asRecord(data.slash) ?? {};
  const slashCounts = asRecord(slash.counts) ?? {};
  const slashIgnored = asRecord(slash.ignored) ?? {};
  const modules = asRecord(data.modules) ?? {};
  const apiKeys = asRecord(data.apiKeys) ?? {};
  const ai = asRecord(apiKeys.ai) ?? {};
  const blacklist = asRecord(apiKeys.blacklist) ?? {};
  const extensions = asRecord(data.extensions) ?? {};
  const lines: string[] = [
    '# Rapport de passation et diagnostics',
    '',
    'Genere le ' + clean(data.generatedAt, 40),
    'Verdict global : ' + (data.ok ? 'OK' : (data.partial ? 'PARTIEL - source indisponible' : 'A CORRIGER')),
    '',
    '## Passation serveur',
    '- Bot : ' + clean(bot.name, 120) + ' (' + clean(bot.id, 64) + ')',
    '- Serveur : ' + clean(guild.name, 120) + ' (' + clean(guild.id, 64) + ') - ' + intOr(guild.memberCount) + ' membre(s)',
    '- Controles : ok ' + intOr(counts.ok) + ', avertissement ' + intOr(counts.warn) + ', echec ' + intOr(counts.fail) + ', inconnu ' + intOr(counts.unknown),
  ];
  const checks = Array.isArray(report.checks) ? report.checks : [];
  for (const item of checks) {
    const check = asRecord(item);
    if (!check) continue;
    lines.push('- [' + clean(check.etat, 16).toUpperCase() + '] ' + clean(check.label, 120) + ' : ' + clean(check.detail, 240) + (check.action ? ' -> ' + clean(check.action, 180) : ''));
  }
  lines.push('', '## Commandes slash');
  lines.push('- Source : ' + clean(slash.source, 40) + ' - documente : ' + (slash.documented === true ? 'oui' : 'non'));
  lines.push('- Compteurs : ' + intOr(slashCounts.available) + ' disponibles, ' + intOr(slashCounts.unique) + ' uniques, ' + intOr(slashCounts.global) + ' globales, ' + intOr(slashCounts.perGuild) + ' par serveur, ' + intOr(slashCounts.ignored) + ' ignorees');
  lines.push('- Repli : ' + clean(slashIgnored.fallback, 40) + ' - alias conserves : ' + (slashIgnored.aliasesPreserved !== false ? 'oui' : 'non'));
  const names = Array.isArray(slashIgnored.names) ? slashIgnored.names.map((name) => clean(name, 64)).filter(Boolean) : [];
  lines.push('- Noms ignores (' + names.length + '/' + intOr(slashIgnored.count) + ') : ' + (names.join(', ') || 'aucun'));
  lines.push('', '## Sante des modules');
  if (data.sources.modules === 'runtime') {
    lines.push('- Statut : ' + clean(modules.status, 24) + ' - ' + intOr(modules.active) + '/' + intOr(modules.total) + ' actifs, ' + intOr(modules.cut) + ' coupe(s)');
    const moduleItems = Array.isArray(modules.items) ? modules.items : [];
    for (const item of moduleItems) {
      const row = asRecord(item);
      if (!row) continue;
      lines.push('- ' + clean(row.id, 64) + ' : ' + clean(row.status, 24) + (row.cut === true ? ' (coupe)' : '') + ' - ' + intOr(row.executions) + ' execution(s)');
    }
  } else lines.push('- Sante des modules indisponible.');
  lines.push('', '## Cles API (statuts masques)');
  if (data.sources.apiKeys !== 'unavailable') {
    lines.push('- IA : ' + (ai.configured === true ? 'configuree' : 'non configuree') + (ai.keyMasked ? ' (' + clean(ai.keyMasked, 20) + ')' : '') + ' - fournisseur ' + clean(ai.provider || 'inconnu', 40) + ' - actif : ' + (ai.active === true ? 'oui' : 'non'));
    lines.push('- Blacklist : ' + (blacklist.configured === true ? 'configuree' : 'non configuree') + (blacklist.keyMasked ? ' (' + clean(blacklist.keyMasked, 20) + ')' : ''));
  } else lines.push('- Statuts des cles API indisponibles.');
  lines.push('', '## Extensions');
  if (data.sources.extensions !== 'unavailable') {
    lines.push('- ' + intOr(extensions.count) + ' extension(s) listee(s)');
    const extensionItems = Array.isArray(extensions.items) ? extensions.items : [];
    for (const item of extensionItems) {
      const row = asRecord(item);
      if (!row) continue;
      lines.push('- ' + clean(row.id, 64) + ' : ' + clean(row.name, 120) + ' - ' + clean(row.status, 40) + ' - actif : ' + (row.active === true ? 'oui' : 'non') + (row.unavailable === true ? ' - indisponible' : ''));
    }
  } else lines.push('- Etat des extensions indisponible.');
  return boundedMarkdown(lines.join('\n'));
}

/** Rendu JSON valide et borne ; les listes sont allegees avant toute troncature. */
export function renderHandoverDiagnosticsJson(data: HandoverDiagnosticsExport): string {
  let json = JSON.stringify(data, null, 2);
  if (json.length <= HANDOVER_EXPORT_JSON_MAX) return json;
  const slimExtensions = { ...data.extensions, items: [], listTruncated: true };
  const slimModules = { ...data.modules, items: [], listTruncated: true };
  const slimReport = { ...data.report, text: '', checks: Array.isArray(data.report.checks) ? data.report.checks.slice(0, 6) : [] };
  const slimSlash = { ...data.slash, ignored: { ...(asRecord(data.slash.ignored) ?? {}), names: Array.isArray((asRecord(data.slash.ignored) ?? {}).names) ? ((asRecord(data.slash.ignored) ?? {}).names as unknown[]).slice(0, 10) : [], listTruncated: true } };
  const slim: HandoverDiagnosticsExport = {
    ...data,
    partial: true,
    report: slimReport,
    modules: slimModules,
    slash: slimSlash,
    extensions: slimExtensions,
  };
  json = JSON.stringify(slim, null, 2);
  if (json.length <= HANDOVER_EXPORT_JSON_MAX) return json;
  return JSON.stringify({
    version: 1,
    kind: 'passation-diagnostics',
    generatedAt: clean(data.generatedAt, 40),
    ok: false,
    partial: true,
    unavailable: data.unavailable,
    sources: data.sources,
    truncated: true,
    reason: 'export depasse la borne JSON',
  }, null, 2);
}
