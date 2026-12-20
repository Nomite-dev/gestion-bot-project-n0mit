/**
 * V2-13 — Vues de pilotage du panel admin : licences/suspensions réelles du bot
 * et snapshot des automatisations. Les clés de licence ne sont jamais affichées
 * en clair ; les valeurs sensibles éventuelles passent par maskSecrets.
 */

import { maskSecrets } from './dashboard-format';

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function safeText(value: unknown, fallback = ''): string {
  if (typeof value !== 'string' || !value.trim()) return fallback;
  const masked = maskSecrets(value);
  return typeof masked === 'string' ? masked : value;
}

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function numberValue(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Les clés de licence restent observables sans être divulguées : seuls les 4 derniers caractères restent visibles. */
export function maskLicenceKey(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return '—';
  const clean = raw.trim();
  if (clean.length <= 4) return '••••';
  return '••••' + clean.slice(-4);
}

export type PilotageLicenceState = 'ACTIVE' | 'SUSPENDED' | 'EXPIRED' | 'GRACE_PERIOD' | 'VALIDATION_UNAVAILABLE' | 'REVOKED';

export interface PilotageLicence {
  state: PilotageLicenceState;
  allowed: boolean;
  reason: string;
  message: string;
  until: string | null;
}

export interface PilotageBot {
  id: string;
  name: string;
  plan: string;
  status: string;
  online: boolean;
  guilds: number;
  uptimeSec: number;
  pingMs: number;
  licenceMasked: string;
  licenceState: PilotageLicence;
}

export interface PilotageStateView {
  available: boolean;
  total: number;
  online: number;
  activeLicences: number;
  suspendedLicences: number;
  blockedLicences: number;
  bots: PilotageBot[];
  error: string | null;
}

function licenceMessage(state: PilotageLicenceState, reason: string): string {
  switch (state) {
    case 'ACTIVE': return 'Licence active.';
    case 'GRACE_PERIOD': return 'Licence en période de grâce : ' + reason + '. Renouvelle-la rapidement.';
    case 'SUSPENDED': return 'Licence SUSPENDUE : ' + reason + '. Les commandes sont bloquées jusqu’à réactivation par le propriétaire.';
    case 'EXPIRED': return 'Licence EXPIRÉE : ' + reason + '. Renouvelle la licence pour réactiver le bot.';
    case 'REVOKED': return 'Licence RÉVOQUÉE : ' + reason + '. Le bot ne peut plus exécuter de commandes.';
    case 'VALIDATION_UNAVAILABLE': return 'Validation de licence INDISPONIBLE : ' + reason + '. Réessaie quand le service de licences répond.';
  }
}

/** Évaluation pure côté client (miroir de la politique de licence, sans import Node). */
function evaluatePilotageLicence(input: { status?: string | null; validUntil?: string | null; graceUntil?: string | null; revokedAt?: string | null; reason?: string | null }): PilotageLicence {
  const rawStatus = (input.status ?? '').trim().toUpperCase();
  const reason = (input.reason ?? '').trim();
  const make = (state: PilotageLicenceState, why: string, until: string | null = null): PilotageLicence => ({
    state,
    allowed: state === 'ACTIVE' || state === 'GRACE_PERIOD',
    reason: why,
    message: licenceMessage(state, why),
    until,
  });
  if (input.revokedAt || rawStatus === 'REVOKED' || rawStatus === 'REVOQUEE' || rawStatus === 'RÉVOQUÉE') {
    return make('REVOKED', reason || 'licence révoquée', input.validUntil ?? null);
  }
  if (rawStatus === 'SUSPENDED' || rawStatus === 'SUSPENDUE') return make('SUSPENDED', reason || 'suspension administrateur');
  if (rawStatus === 'EXPIRED' || rawStatus === 'EXPIREE' || rawStatus === 'EXPIRÉE') return make('EXPIRED', reason || 'licence expirée', input.validUntil ?? null);
  const now = Date.now();
  const until = input.validUntil ? Date.parse(input.validUntil) : NaN;
  const grace = input.graceUntil ? Date.parse(input.graceUntil) : NaN;
  if (Number.isFinite(until) && now > until) {
    if (Number.isFinite(grace) && now <= grace) return make('GRACE_PERIOD', reason || 'échéance dépassée, grâce active', input.graceUntil ?? null);
    return make('EXPIRED', reason || 'date de validité dépassée', input.validUntil ?? null);
  }
  return make('ACTIVE', reason || 'licence active');
}

function normalizeLicence(row: Record<string, unknown>): PilotageLicence {
  const raw = asRecord(row.licenceState);
  if (raw && typeof raw.state === 'string') {
    const state = raw.state as PilotageLicenceState;
    return {
      state,
      allowed: typeof raw.allowed === 'boolean' ? raw.allowed : state === 'ACTIVE' || state === 'GRACE_PERIOD',
      reason: safeText(raw.reason),
      message: safeText(raw.message),
      until: textOrNull(raw.until),
    };
  }
  return evaluatePilotageLicence({
    status: typeof row.licenceStatus === 'string' ? row.licenceStatus : null,
    validUntil: textOrNull(row.licenceValidUntil),
    graceUntil: textOrNull(row.licenceGraceUntil),
    revokedAt: textOrNull(row.licenceRevokedAt),
    reason: typeof row.licenceReason === 'string' ? row.licenceReason : null,
  });
}

/** Normalise /api/manager/state (réel ou déjà résumé) en vue de pilotage sans secret. */
export function buildPilotageState(raw: unknown): PilotageStateView {
  const root = asRecord(raw);
  if (!root) {
    return { available: false, total: 0, online: 0, activeLicences: 0, suspendedLicences: 0, blockedLicences: 0, bots: [], error: 'état manager indisponible' };
  }
  const nested = asRecord(root.state);
  const inner = nested && (Array.isArray(nested.bots) || typeof nested.total === 'number') ? nested : root;
  const rawBots = Array.isArray(inner.bots) ? inner.bots : [];
  const bots: PilotageBot[] = [];
  rawBots.forEach((item, index) => {
    const row = asRecord(item);
    if (!row) return;
    const licenceState = normalizeLicence(row);
    bots.push({
      id: typeof row.id === 'string' && row.id.trim() ? row.id : 'bot-' + (index + 1),
      name: safeText(row.name, 'Bot sans nom'),
      plan: safeText(row.plan, 'free'),
      status: safeText(row.status, row.online === true ? 'online' : 'inconnu'),
      online: row.online === true || row.status === 'online',
      guilds: numberValue(row.guilds),
      uptimeSec: numberValue(row.uptimeSec),
      pingMs: numberValue(row.pingMs),
      licenceMasked: typeof row.licenceMasked === 'string' && row.licenceMasked.trim() ? row.licenceMasked : maskLicenceKey(row.licence ?? row.licenceKey),
      licenceState,
    });
  });
  const error = typeof root.error === 'string' && root.error.trim() ? root.error.trim() : null;
  const hasShape = Array.isArray(inner.bots) || typeof inner.total === 'number';
  return {
    available: hasShape && root.ok !== false,
    total: typeof inner.total === 'number' ? inner.total : bots.length,
    online: typeof inner.online === 'number' ? inner.online : bots.filter((bot) => bot.online).length,
    activeLicences: bots.filter((bot) => bot.licenceState.state === 'ACTIVE').length,
    suspendedLicences: bots.filter((bot) => bot.licenceState.state === 'SUSPENDED').length,
    blockedLicences: bots.filter((bot) => !bot.licenceState.allowed).length,
    bots,
    error,
  };
}

export interface PilotageAutomationStatus {
  eventsReceived: number;
  dispatched: number;
  executed: number;
  skipped: number;
  failed: number;
  blockedLoops: number;
  ignoredBotMessages: number;
  ignoredDuplicates: number;
  ignoredWhileDisabled: number;
  lastEventAt: string | null;
  lastDispatchAt: string | null;
  lastError: string | null;
}

export interface PilotageAutomationJournalEntry {
  id: string;
  at: string;
  automationId: string;
  automationName: string;
  guildId: string;
  eventId: string;
  actionId: string;
  actionType: string;
  status: string;
  detail: string;
  error: string;
  durationMs: number;
}

export interface PilotageAutomationPanel {
  available: boolean;
  title: string;
  enabled: boolean;
  updatedAt: string;
  botId: string;
  automationsLoaded: number;
  status: PilotageAutomationStatus;
  journal: PilotageAutomationJournalEntry[];
  error: string | null;
}

const EMPTY_AUTOMATION_STATUS: PilotageAutomationStatus = {
  eventsReceived: 0, dispatched: 0, executed: 0, skipped: 0, failed: 0, blockedLoops: 0,
  ignoredBotMessages: 0, ignoredDuplicates: 0, ignoredWhileDisabled: 0,
  lastEventAt: null, lastDispatchAt: null, lastError: null,
};

/** Déballe la réponse /api/automations ({ ok, automations }) ou un snapshot direct du bot. */
export function buildAutomationPanel(raw: unknown): PilotageAutomationPanel {
  const root = asRecord(raw);
  if (!root) {
    return { available: false, title: 'Centre admin — Automatisations', enabled: false, updatedAt: '', botId: '', automationsLoaded: 0, status: EMPTY_AUTOMATION_STATUS, journal: [], error: 'réponse automatisations indisponible' };
  }
  const wrapped = asRecord(root.automations);
  const direct = Array.isArray(root.journal) || typeof root.enabled === 'boolean' || typeof root.automationsLoaded === 'number' ? root : null;
  const source = wrapped ?? direct;
  const error = typeof root.error === 'string' && root.error.trim() ? root.error.trim() : null;
  if (!source) {
    return { available: false, title: 'Centre admin — Automatisations', enabled: false, updatedAt: '', botId: '', automationsLoaded: 0, status: EMPTY_AUTOMATION_STATUS, journal: [], error: error ?? 'snapshot automatisations absent' };
  }
  const statusRaw = asRecord(source.status);
  const status: PilotageAutomationStatus = statusRaw ? {
    eventsReceived: numberValue(statusRaw.eventsReceived),
    dispatched: numberValue(statusRaw.dispatched),
    executed: numberValue(statusRaw.executed),
    skipped: numberValue(statusRaw.skipped),
    failed: numberValue(statusRaw.failed),
    blockedLoops: numberValue(statusRaw.blockedLoops),
    ignoredBotMessages: numberValue(statusRaw.ignoredBotMessages),
    ignoredDuplicates: numberValue(statusRaw.ignoredDuplicates),
    ignoredWhileDisabled: numberValue(statusRaw.ignoredWhileDisabled),
    lastEventAt: textOrNull(statusRaw.lastEventAt),
    lastDispatchAt: textOrNull(statusRaw.lastDispatchAt),
    lastError: textOrNull(statusRaw.lastError),
  } : EMPTY_AUTOMATION_STATUS;
  const journal: PilotageAutomationJournalEntry[] = (Array.isArray(source.journal) ? source.journal : []).map((item, index) => {
    const row = asRecord(item);
    if (!row) return null;
    return {
      id: typeof row.id === 'string' && row.id.trim() ? row.id : 'journal-' + index,
      at: safeText(row.at),
      automationId: safeText(row.automationId, '—'),
      automationName: safeText(row.automationName),
      guildId: safeText(row.guildId),
      eventId: safeText(row.eventId),
      actionId: safeText(row.actionId),
      actionType: safeText(row.actionType),
      status: safeText(row.status, 'inconnu'),
      detail: safeText(row.detail ?? ''),
      error: safeText(row.error ?? ''),
      durationMs: numberValue(row.durationMs),
    };
  }).filter((entry): entry is PilotageAutomationJournalEntry => entry !== null);
  return {
    available: true,
    title: safeText(source.title, 'Centre admin — Automatisations'),
    enabled: source.enabled === true,
    updatedAt: safeText(source.updatedAt),
    botId: safeText(source.botId),
    automationsLoaded: numberValue(source.automationsLoaded),
    status,
    journal,
    error,
  };
}
