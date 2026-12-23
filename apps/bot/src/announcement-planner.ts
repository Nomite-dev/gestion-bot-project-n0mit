import type { EmbedSpec } from './commands';

/**
 * V2-126 - planificateur d'annonces et de rappels dedupliques (0.7.0-C).
 * Module pur : echeances, recurrence, anti-doublon, controle des permissions salon
 * et apercu Components V2 avec repli embed. Aucun envoi n'est effectue ici.
 */

export type AnnouncementKind = 'annonce' | 'rappel';
export type AnnouncementRecurrence = 'unique' | 'quotidien' | 'hebdomadaire' | 'mensuel';

export interface AnnouncementItem {
  id: string;
  kind: AnnouncementKind;
  channelId: string;
  content: string;
  /** Echeance en millisecondes epoch (UTC). */
  dueAt: number;
  recurrence?: AnnouncementRecurrence;
  dedupKey?: string;
  mentionEveryone?: boolean;
  createdBy?: string;
}

export interface ChannelAccess {
  channelId: string;
  view?: boolean;
  send?: boolean;
  embedLinks?: boolean;
  mentionEveryone?: boolean;
  archived?: boolean;
}

export interface AnnouncementPermissionReport {
  ok: boolean;
  missing: string[];
}

export interface AnnouncementPlanOptions {
  now: number;
  seen?: readonly string[];
  access?: Record<string, ChannelAccess>;
  maxPerRun?: number;
  horizonMs?: number;
  lateToleranceMs?: number;
}

export type AnnouncementSkipReason =
  | 'contenu_vide'
  | 'deja_envoyee'
  | 'doublon'
  | 'hors_horizon'
  | 'en_retard'
  | 'permissions'
  | 'limite';

export interface AnnouncementPlan {
  now: number;
  due: { item: AnnouncementItem; dedupKey: string }[];
  skipped: { id: string; dedupKey: string; reason: AnnouncementSkipReason }[];
  recurrences: { id: string; nextAt: number }[];
  checkedPermissions: number;
}

export const ANNOUNCEMENT_DEFAULT_HORIZON_MS = 60 * 60 * 1000;
export const ANNOUNCEMENT_DEFAULT_LATE_TOLERANCE_MS = 5 * 60 * 1000;
export const ANNOUNCEMENT_DEFAULT_MAX_PER_RUN = 5;
export const ANNOUNCEMENT_PLANNER_PREVIEW_MAX = 4000;

export const ANNOUNCEMENT_SKIP_LABELS: Record<AnnouncementSkipReason, string> = {
  contenu_vide: 'contenu vide',
  deja_envoyee: 'deja envoyee',
  doublon: 'doublon dans le lot',
  hors_horizon: 'hors horizon',
  en_retard: 'echeance depassee',
  permissions: 'permissions insuffisantes',
  limite: 'limite par execution atteinte',
};

const ZERO_WIDTH_SPACE = String.fromCharCode(0x200b);

function clockText(ms: number): string {
  if (!Number.isFinite(ms)) return 'echeance invalide';
  return new Date(ms).toISOString();
}

/** Neutralise @everyone et @here dans un contenu d'annonce. */
export function defuseAnnouncementMentions(value: string): string {
  return String(value ?? '').replace(/@(everyone|here)(?![\w])/gi, (_match: string, word: string) => '@' + ZERO_WIDTH_SPACE + word);
}

/** Texte sur pour un apercu : caracteres de controle retires, mentions neutralisees, borne. */
export function maskAnnouncementText(input: unknown, max: number = 200): string {
  const clean = defuseAnnouncementMentions(String(input ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/\s+/g, ' ').trim());
  const limit = Math.max(1, Math.min(1000, Math.trunc(Number.isFinite(max) ? max : 200)));
  return clean.length <= limit ? clean : clean.slice(0, limit - 1) + '\u2026';
}

/** Cle anti-doublon : explicite si fournie, sinon type + salon + contenu normalise (+ echeance si recurrence). */
export function announcementDedupKey(item: AnnouncementItem): string {
  if (typeof item.dedupKey === 'string' && item.dedupKey.trim().length > 0) return item.dedupKey.trim().slice(0, 120);
  const normalized = String(item.content ?? '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 80);
  const base = item.kind + ':' + item.channelId + ':' + normalized;
  const recurrence = item.recurrence ?? 'unique';
  return recurrence === 'unique' ? base : base + '@' + String(item.dueAt);
}

/** Verifie les droits du bot ou de l'auteur sur le salon cible avant tout envoi. */
export function checkAnnouncementPermissions(item: AnnouncementItem, access: ChannelAccess): AnnouncementPermissionReport {
  const missing: string[] = [];
  if (access.view === false) missing.push('salon_inaccessible');
  if (access.send === false) missing.push('envoi_refuse');
  if (access.embedLinks === false) missing.push('liens_embed_refuses');
  if (item.mentionEveryone === true && access.mentionEveryone !== true) missing.push('mention_everyone_refusee');
  if (access.archived === true) missing.push('salon_archive');
  return { ok: missing.length === 0, missing };
}

/** Prochaine occurrence strictement posterieure a after (ou null si unique ou invalide). */
export function nextOccurrenceAt(
  dueAt: number,
  recurrence: AnnouncementRecurrence,
  after: number = dueAt,
): number | null {
  if (!Number.isFinite(dueAt)) return null;
  if (recurrence === 'unique') return null;
  if (recurrence === 'mensuel') {
    const base = new Date(dueAt);
    let steps = 1;
    let candidate = dueAt;
    while (candidate <= after && steps <= 6000) {
      candidate = Date.UTC(
        base.getUTCFullYear(),
        base.getUTCMonth() + steps,
        base.getUTCDate(),
        base.getUTCHours(),
        base.getUTCMinutes(),
        base.getUTCSeconds(),
        base.getUTCMilliseconds(),
      );
      steps += 1;
    }
    return candidate > after ? candidate : null;
  }
  const stepMs = (recurrence === 'quotidien' ? 1 : 7) * 24 * 60 * 60 * 1000;
  const delta = after - dueAt;
  const jumps = delta < 0 ? 1 : Math.floor(delta / stepMs) + 1;
  const candidate = dueAt + jumps * stepMs;
  return candidate > after ? candidate : null;
}

/**
 * Plan d'envoi : ne retient que les echeances dues dans la fenetre, non deja vues,
 * sans doublon, avec permissions suffisantes, dans la limite par execution.
 */
export function planAnnouncements(items: readonly AnnouncementItem[], options: AnnouncementPlanOptions): AnnouncementPlan {
  const now = options.now;
  const horizonMs = Math.max(0, options.horizonMs ?? ANNOUNCEMENT_DEFAULT_HORIZON_MS);
  const lateToleranceMs = Math.max(0, options.lateToleranceMs ?? ANNOUNCEMENT_DEFAULT_LATE_TOLERANCE_MS);
  const requestedMax = options.maxPerRun ?? ANNOUNCEMENT_DEFAULT_MAX_PER_RUN;
  const maxPerRun = Math.max(1, Math.min(50, Math.trunc(Number.isFinite(requestedMax) ? requestedMax : ANNOUNCEMENT_DEFAULT_MAX_PER_RUN)));
  const seen = new Set(options.seen ?? []);
  const batch = new Set<string>();
  const due: { item: AnnouncementItem; dedupKey: string }[] = [];
  const skipped: { id: string; dedupKey: string; reason: AnnouncementSkipReason }[] = [];
  const recurrences: { id: string; nextAt: number }[] = [];
  let checkedPermissions = 0;

  const ordered = items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => a.item.dueAt - b.item.dueAt || a.index - b.index)
    .map((entry) => entry.item);

  for (const item of ordered) {
    const dedupKey = announcementDedupKey(item);
    if (String(item.content ?? '').trim().length === 0) {
      skipped.push({ id: item.id, dedupKey, reason: 'contenu_vide' });
      continue;
    }
    if (seen.has(dedupKey)) {
      skipped.push({ id: item.id, dedupKey, reason: 'deja_envoyee' });
      continue;
    }
    if (batch.has(dedupKey)) {
      skipped.push({ id: item.id, dedupKey, reason: 'doublon' });
      continue;
    }
    batch.add(dedupKey);
    if (!Number.isFinite(item.dueAt) || item.dueAt > now + horizonMs) {
      skipped.push({ id: item.id, dedupKey, reason: 'hors_horizon' });
      continue;
    }
    if (item.dueAt < now - lateToleranceMs) {
      skipped.push({ id: item.id, dedupKey, reason: 'en_retard' });
      continue;
    }
    const access = options.access ? options.access[item.channelId] : undefined;
    checkedPermissions += 1;
    if (!access) {
      skipped.push({ id: item.id, dedupKey, reason: 'permissions' });
      continue;
    }
    if (!checkAnnouncementPermissions(item, access).ok) {
      skipped.push({ id: item.id, dedupKey, reason: 'permissions' });
      continue;
    }
    if (due.length >= maxPerRun) {
      skipped.push({ id: item.id, dedupKey, reason: 'limite' });
      continue;
    }
    due.push({ item, dedupKey });
    const recurrence = item.recurrence ?? 'unique';
    if (recurrence !== 'unique') {
      const nextAt = nextOccurrenceAt(item.dueAt, recurrence, now);
      if (nextAt !== null) recurrences.push({ id: item.id, nextAt });
    }
  }

  return { now, due, skipped, recurrences, checkedPermissions };
}

function truncatePreview(text: string, max: number = ANNOUNCEMENT_PLANNER_PREVIEW_MAX): string {
  const limit = Math.max(1, max);
  return text.length <= limit ? text : text.slice(0, limit - 1) + '\u2026';
}

/** Apercu du plan : embed de repli et texte Components V2 borne a 4 000 caracteres. */
export function buildAnnouncementPlanSpec(plan: AnnouncementPlan, options: { title?: string } = {}): EmbedSpec {
  const title = typeof options.title === 'string' && options.title.trim().length > 0
    ? options.title.trim().slice(0, 200)
    : 'Annonces et rappels : plan d envoi';
  const summary = String(plan.due.length) + ' envoi(s) retenu(s), ' + String(plan.skipped.length) + ' ecarte(s), ' + String(plan.checkedPermissions) + ' controle(s) de permissions.';
  const lines: string[] = ['### ' + title, summary];
  if (plan.due.length === 0) lines.push('Aucun envoi a effectuer dans la fenetre courante.');
  for (const entry of plan.due) {
    const kindLabel = entry.item.kind === 'rappel' ? 'Rappel' : 'Annonce';
    lines.push('- **' + kindLabel + '** <#' + entry.item.channelId + '> · ' + clockText(entry.item.dueAt) + ' · ' + maskAnnouncementText(entry.item.content, 160));
  }
  for (const skip of plan.skipped) {
    lines.push('· ' + skip.id + ' : ' + ANNOUNCEMENT_SKIP_LABELS[skip.reason]);
  }
  for (const next of plan.recurrences) {
    lines.push('↻ ' + next.id + ' · prochaine occurrence ' + clockText(next.nextAt));
  }
  const fields = plan.due.slice(0, 5).map((entry) => ({
    name: (entry.item.kind === 'rappel' ? 'Rappel ' : 'Annonce ') + entry.item.id.slice(0, 80),
    value: maskAnnouncementText(entry.item.content, 200) || 'contenu vide',
  }));
  return {
    title,
    domain: 'annonces',
    description: summary,
    fields,
    footer: 'Anti-doublon actif · permissions verifiees',
    v2Text: truncatePreview(lines.join('\n')),
  };
}
