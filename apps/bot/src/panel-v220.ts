/**
 * V2-20 — snapshot de supervision du panneau intégré.
 * Assemble l'état des presets/automatisations, des licences/quotas RP et du
 * diagnostic en une réponse sûre : aucune clé complète ni aucun secret.
 */
import { redactSecrets } from '@nomite/core';
import { AUTOMATION_PRESETS, STARTUP_PRESETS } from '@nomite/automations';
import { isPremiumPlan, maskLicenceKey, planLabel } from './licence-admin';

type UnknownRecord = Record<string, unknown>;

const SECRET_FIELD = /(token|secret|password|passwd|pwd|api[_-]?key|authorization|cookie|database_url|dsn|credential|private[_-]?key)/i;
const LICENCE_KEY = /\bNT-[0-9A-F]{4}(?:-[0-9A-F]{4}){3}\b/gi;
const DISCORD_TOKEN = /[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{20,}/g;

function asRecord(value: unknown): UnknownRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as UnknownRecord) : null;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function asNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Texte sûr : secrets connus masqués, clés de licence et tokens Discord masqués. */
export function safePanelText(value: unknown): string {
  const raw = typeof value === 'string' ? value : value == null ? '' : String(value);
  return redactSecrets(raw)
    .replace(LICENCE_KEY, (match) => maskLicenceKey(match))
    .replace(DISCORD_TOKEN, '[REDACTED]');
}

function deepSafe(value: unknown): unknown {
  if (typeof value === 'string') return safePanelText(value);
  if (Array.isArray(value)) return value.map((item) => deepSafe(item));
  if (value && typeof value === 'object') {
    const out: UnknownRecord = {};
    for (const [key, item] of Object.entries(value as UnknownRecord)) {
      out[key] = SECRET_FIELD.test(key) ? '[REDACTED]' : deepSafe(item);
    }
    return out;
  }
  return value;
}

function presetIdFromRow(row: UnknownRecord): string | null {
  const createdBy = asString(row['createdBy']);
  if (createdBy && createdBy.startsWith('preset:')) return createdBy.slice('preset:'.length);
  const id = asString(row['id']);
  if (!id) return null;
  const marker = ':preset:';
  const index = id.lastIndexOf(marker);
  return index >= 0 ? id.slice(index + marker.length) : null;
}

function buildPresets(presetRows: unknown[] | null) {
  const rows = (presetRows ?? [])
    .map((row) => asRecord(row))
    .filter((row): row is UnknownRecord => Boolean(row));
  const byPreset = new Map<string, UnknownRecord[]>();
  for (const row of rows) {
    const presetId = presetIdFromRow(row);
    if (!presetId) continue;
    const list = byPreset.get(presetId) ?? [];
    list.push(row);
    byPreset.set(presetId, list);
  }
  const items = AUTOMATION_PRESETS.map((preset) => {
    const matches = byPreset.get(preset.id) ?? [];
    const guilds = new Set<string>();
    for (const row of matches) guilds.add(asString(row['guildId']) ?? '*');
    return {
      id: preset.id,
      name: preset.name,
      description: safePanelText(preset.description),
      category: preset.category,
      trigger: preset.trigger.type,
      actions: preset.actions.length,
      conditions: preset.conditions.length,
      installed: matches.length > 0,
      enabled: matches.some((row) => row['enabled'] === true),
      guilds: guilds.size,
    };
  });
  const installedIds = new Set(items.filter((item) => item.installed).map((item) => item.id));
  const packs = STARTUP_PRESETS.map((pack) => {
    const installedCount = pack.automationPresetIds.filter((id) => installedIds.has(id)).length;
    return {
      id: pack.id,
      name: pack.name,
      description: safePanelText(pack.description),
      automationPresetIds: [...pack.automationPresetIds],
      recommendedModules: [...pack.recommendedModules],
      installedCount,
      ready: pack.automationPresetIds.length > 0 && installedCount === pack.automationPresetIds.length,
    };
  });
  const categories = ['accueil', 'support', 'suivi'].map((category) => ({
    id: category,
    count: AUTOMATION_PRESETS.filter((preset) => preset.category === category).length,
  }));
  return {
    available: presetRows !== null,
    catalogCount: AUTOMATION_PRESETS.length,
    installedCount: installedIds.size,
    enabledCount: items.filter((item) => item.enabled).length,
    categories,
    packs,
    items,
  };
}

function buildAutomations(snapshot: unknown, available: boolean) {
  const snap = asRecord(snapshot);
  const rawStatus = asRecord(snap?.['status']) ?? {};
  const status = deepSafe(rawStatus) as UnknownRecord;
  const journal = asArray(snap?.['journal']).slice(0, 12).map((entry) => {
    const source = asRecord(entry) ?? {};
    const out: UnknownRecord = {};
    const keys = ['at', 'automationId', 'automationName', 'eventId', 'eventType', 'guildId', 'actionId', 'actionType', 'status', 'detail', 'error', 'durationMs'];
    for (const key of keys) {
      if (!(key in source)) continue;
      const value = source[key];
      out[key] = typeof value === 'string' ? safePanelText(value) : deepSafe(value);
    }
    return out;
  });
  const loaded = asNumber(snap?.['automationsLoaded']);
  const enabled = snap?.['enabled'] === true;
  const lastErrorRaw = rawStatus['lastError'] ?? snap?.['lastError'];
  return {
    available,
    enabled,
    loaded,
    ready: available && enabled && loaded > 0,
    status,
    lastError: lastErrorRaw == null ? null : safePanelText(lastErrorRaw),
    journal,
  };
}

function buildLicences(rawBots: unknown) {
  const rows = asArray(rawBots)
    .map((bot) => asRecord(bot))
    .filter((bot): bot is UnknownRecord => Boolean(bot));
  const byState: Record<string, number> = {};
  const bots = rows.map((bot) => {
    const stateRecord = asRecord(bot['licenceState']);
    const state = (asString(stateRecord?.['state']) ?? asString(bot['licenceStatus']) ?? 'INCONNU').toUpperCase();
    byState[state] = (byState[state] ?? 0) + 1;
    const rawQuota = asRecord(bot['rpQuota']) ?? {};
    const plan = asString(bot['plan']) ?? 'free';
    const premium = bot['premium'] === true || isPremiumPlan(plan);
    const limit = rawQuota['limit'] === null || rawQuota['limit'] === undefined ? null : asNumber(rawQuota['limit']);
    const remaining = rawQuota['remaining'] === null || rawQuota['remaining'] === undefined ? null : asNumber(rawQuota['remaining']);
    const rawLicence = bot['licence'] ?? bot['licenceKey'];
    return {
      id: safePanelText(bot['id'] ?? ''),
      name: safePanelText(bot['name'] ?? bot['id'] ?? ''),
      plan: safePanelText(plan),
      planLabel: safePanelText(bot['planLabel'] ?? planLabel(plan)),
      premium,
      licence: maskLicenceKey(rawLicence),
      licenceStatus: safePanelText(bot['licenceStatus'] ?? state),
      licenceState: state,
      validUntil: asString(bot['licenceValidUntil']),
      graceUntil: asString(bot['licenceGraceUntil']),
      revokedAt: asString(bot['licenceRevokedAt']),
      reason: bot['licenceReason'] == null ? null : safePanelText(bot['licenceReason']),
      rpQuota: {
        used: asNumber(rawQuota['used']),
        limit,
        remaining,
        premium,
        enforced: rawQuota['enforced'] === true,
      },
    };
  });
  let grace = 0;
  let expired = 0;
  let revoked = 0;
  for (const [state, count] of Object.entries(byState)) {
    if (state.includes('GRACE')) grace += count;
    else if (state.includes('EXPIRE') || state.includes('EXPIR')) expired += count;
    else if (state.includes('REVOK')) revoked += count;
  }
  const active = byState['ACTIVE'] ?? 0;
  const premium = bots.filter((bot) => bot.premium).length;
  const rpUsed = bots.reduce((sum, bot) => sum + bot.rpQuota.used, 0);
  const rpRemaining = bots.reduce((sum, bot) => sum + (bot.rpQuota.remaining ?? 0), 0);
  const rpLimitedBots = bots.filter((bot) => bot.rpQuota.limit !== null).length;
  return {
    total: bots.length,
    active,
    grace,
    expired,
    revoked,
    suspended: Math.max(0, bots.length - active - grace - expired - revoked),
    premium,
    free: bots.length - premium,
    rpUsed,
    rpRemaining,
    rpLimitedBots,
    rpUnlimitedBots: bots.length - rpLimitedBots,
    byState,
    bots,
  };
}

function buildServerSummary(health: unknown) {
  const summary = asRecord(health);
  if (!summary) return null;
  return {
    ok: summary['ok'] === true,
    status: safePanelText(summary['status'] ?? 'unknown'),
    statusLabel: safePanelText(summary['statusLabel'] ?? 'Inconnu'),
    guilds: asNumber(summary['guilds']),
    pingMs: asNumber(summary['pingMs']),
    uptimeSec: asNumber(summary['uptimeSec']),
    version: asString(summary['version']),
    revision: asString(summary['revision']),
    modulesTotal: asNumber(summary['modulesTotal']),
    modulesActive: asNumber(summary['modulesActive']),
    modulesCut: asArray(summary['modulesCut']).map((item) => safePanelText(item)),
    automationsAvailable: summary['automationsAvailable'] === true,
    automationsEnabled: summary['automationsEnabled'] === true,
    automationsLoaded: asNumber(summary['automationsLoaded']),
    automationFailures: asNumber(summary['automationFailures']),
    lastError: summary['lastError'] == null ? null : safePanelText(summary['lastError']),
    alerts: asArray(summary['alerts']).map((item) => safePanelText(item)).filter(Boolean),
    digest: summary['digest'] == null ? null : safePanelText(summary['digest']),
  };
}

function buildDiagnostics(rawDiagnostics: unknown, health: unknown, onlineCount: number) {
  const entries = asArray(rawDiagnostics)
    .map((entry) => asRecord(entry))
    .filter((entry): entry is UnknownRecord => Boolean(entry))
    .map((entry) => {
      const resume = asRecord(entry['resume']);
      const checks = asArray(entry['checks'])
        .map((check) => asRecord(check))
        .filter((check): check is UnknownRecord => Boolean(check))
        .map((check) => ({
          guild: safePanelText(check['guild'] ?? '-'),
          zone: safePanelText(check['zone'] ?? '-'),
          etat: safePanelText(check['etat'] ?? 'inconnu'),
          detail: safePanelText(check['detail'] ?? ''),
        }));
      return {
        bot: safePanelText(entry['bot'] ?? entry['id'] ?? '-'),
        guilds: asNumber(entry['guilds']),
        resume: resume ? {
          ok: asNumber(resume['ok']),
          absent: asNumber(resume['absent']),
          casse: asNumber(resume['casse']),
        } : null,
        checks,
        error: entry['error'] == null ? null : safePanelText(entry['error']),
      };
    });
  let ok = 0;
  let absent = 0;
  let casse = 0;
  for (const entry of entries) {
    for (const check of entry.checks) {
      if (check.etat === 'ok') ok += 1;
      else if (check.etat === 'absent') absent += 1;
      else if (check.etat === 'casse') casse += 1;
    }
  }
  const server = buildServerSummary(health);
  const serverAlerts = server ? server.alerts : [];
  const casseAlerts = entries.flatMap((entry) => entry.checks
    .filter((check) => check.etat === 'casse')
    .slice(0, 3)
    .map((check) => safePanelText(entry.bot + ' - ' + check.guild + ' - ' + check.zone)));
  const alerts = Array.from(new Set([...serverAlerts, ...casseAlerts])).slice(0, 12);
  const errorCount = entries.filter((entry) => entry.error).length;
  return {
    ok: casse === 0 && errorCount === 0 && (server ? server.ok : true),
    bots: entries.length,
    online: onlineCount,
    checks: { ok, absent, casse },
    alerts,
    entries,
    server,
  };
}

export interface PanelV220Input {
  now?: Date;
  bots?: unknown;
  automations?: unknown;
  automationAvailable?: boolean;
  presetRows?: unknown[] | null;
  diagnostics?: unknown;
  health?: unknown;
}

/** Construit le snapshot de supervision V2-20 exposé par /api/panel-ops. */
export function buildPanelV220Snapshot(input: PanelV220Input) {
  const rawBots = asArray(input.bots);
  const online = rawBots.filter((bot) => asRecord(bot)?.['online'] === true).length;
  const health = input.health ?? null;
  const snapshot = {
    at: (input.now ?? new Date()).toISOString(),
    presets: buildPresets(input.presetRows ?? null),
    automations: buildAutomations(input.automations, input.automationAvailable === true),
    licences: buildLicences(input.bots),
    diagnostics: buildDiagnostics(input.diagnostics, health, online),
  };
  return deepSafe(snapshot) as typeof snapshot;
}
