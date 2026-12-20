import {
  EXPERIENCE_FOOTER,
  guardEmbed,
  type EmbedGuardIssue,
  type ExperienceTone,
} from '../../../packages/experience/src/index';
import { cleanTicketSubject, ticketStatusLabel, ticketWelcomeText } from '../../tickets/src/helpers';
import type { EmbedDraft } from './draft';

export type KeyReturnSource = 'owner-reminder' | 'ticket' | 'alert';

export interface KeyReturnDraft {
  source: KeyReturnSource;
  draft: EmbedDraft;
  issues: EmbedGuardIssue[];
  changed: boolean;
  characterCount: number;
  truncated: boolean;
}

export interface OwnerReminderFieldLike { name?: unknown; value?: unknown; inline?: unknown; }
export interface OwnerReminderLike {
  title?: unknown;
  description?: unknown;
  fields?: readonly OwnerReminderFieldLike[] | null;
  missing?: readonly unknown[] | null;
  ready?: boolean;
}

export interface TicketKeyReturnInput {
  ticketId?: unknown;
  subject?: unknown;
  userId?: unknown;
  userName?: unknown;
  status?: unknown;
  supportRoleId?: unknown;
  welcomeText?: unknown;
}

export interface HealthAlertsKeyReturn {
  alerts?: readonly unknown[] | null;
  statusLabel?: unknown;
  title?: unknown;
}

function asText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  return String(value);
}

function isTruncationIssue(issue: EmbedGuardIssue): boolean {
  return issue.code.endsWith('_truncated')
    || issue.code === 'fields_limited'
    || issue.code === 'total_characters_trimmed';
}

function guardKeyReturn(
  source: KeyReturnSource,
  input: { title: string; description: string; tone: ExperienceTone; footer: string; fields: readonly OwnerReminderFieldLike[] },
): KeyReturnDraft {
  const guarded = guardEmbed(input);
  const draft: EmbedDraft = {
    title: guarded.embed.title,
    description: guarded.embed.description,
    color: guarded.embed.color,
    author: guarded.embed.author,
    footer: guarded.embed.footer,
    image: '',
    thumbnail: '',
    fields: guarded.embed.fields.map((field) => ({ name: field.name, value: field.value, inline: field.inline })),
  };
  return {
    source,
    draft,
    issues: guarded.issues,
    changed: guarded.changed,
    characterCount: guarded.characterCount,
    truncated: guarded.issues.some(isTruncationIssue),
  };
}

/** Convertit le retour buildOwnerReminder en brouillon d'embed sûr. */
export function draftFromOwnerReminder(reminder: OwnerReminderLike): KeyReturnDraft {
  const rawFields: OwnerReminderFieldLike[] = Array.isArray(reminder.fields) ? [...reminder.fields] : [];
  if (rawFields.length === 0 && Array.isArray(reminder.missing)) {
    const missing = reminder.missing.map(asText).filter(Boolean);
    if (missing.length > 0) rawFields.push({ name: 'À faire', value: missing.join(', '), inline: false });
  }
  const ready = reminder.ready === true;
  const title = asText(reminder.title).trim() || (ready ? 'Configuration terminée' : 'Rappel de configuration');
  const description = asText(reminder.description).trim() || 'Rappel de configuration du serveur.';
  return guardKeyReturn('owner-reminder', {
    title,
    description,
    tone: ready ? 'success' : 'warn',
    footer: EXPERIENCE_FOOTER,
    fields: rawFields,
  });
}

/** Convertit un retour de ticket (ou son texte d'accueil) en brouillon d'embed sûr. */
export function draftFromTicket(input: TicketKeyReturnInput): KeyReturnDraft {
  const rawStatus = asText(input.status).trim() || 'open';
  const statusLabel = ticketStatusLabel(rawStatus);
  const subject = cleanTicketSubject(asText(input.subject) || null);
  const userId = asText(input.userId).trim();
  const supportRoleId = asText(input.supportRoleId).trim();
  const userName = asText(input.userName).trim();
  const ticketId = asText(input.ticketId).trim();
  const providedWelcome = asText(input.welcomeText).trim();
  const description = providedWelcome || (userId
    ? ticketWelcomeText({ userId, subject, supportRoleId: supportRoleId || null })
    : 'Ticket **' + subject + '** — statut : ' + statusLabel + '.');
  const fields: OwnerReminderFieldLike[] = [
    { name: 'Statut', value: statusLabel, inline: true },
    { name: 'Sujet', value: subject, inline: false },
  ];
  if (userName) fields.push({ name: 'Demandeur', value: userName, inline: true });
  if (ticketId) fields.push({ name: 'Référence', value: ticketId, inline: true });
  const footer = EXPERIENCE_FOOTER + (ticketId ? ' · Ticket ' + ticketId.slice(-6) : '');
  return guardKeyReturn('ticket', {
    title: rawStatus === 'open' ? 'Ticket ouvert' : 'Ticket ' + statusLabel,
    description,
    tone: rawStatus === 'closed' ? 'success' : 'info',
    footer,
    fields,
  });
}

/** Convertit les alertes de /health (tableau ou ServerHealthSummary) en brouillon d'embed sûr. */
export function draftFromAlerts(input: HealthAlertsKeyReturn | readonly unknown[]): KeyReturnDraft {
  let rawAlerts: readonly unknown[] = [];
  let statusLabel = '';
  let customTitle = '';
  if (Array.isArray(input)) {
    rawAlerts = input;
  } else {
    const payload = input as HealthAlertsKeyReturn;
    rawAlerts = Array.isArray(payload.alerts) ? payload.alerts : [];
    statusLabel = asText(payload.statusLabel).trim();
    customTitle = asText(payload.title).trim();
  }
  const alerts = rawAlerts.map(asText).map((item) => item.trim()).filter(Boolean);
  const fields: OwnerReminderFieldLike[] = alerts.map((alert, index) => ({
    name: 'Alerte ' + (index + 1),
    value: alert,
    inline: false,
  }));
  const tone: ExperienceTone = alerts.length === 0
    ? 'success'
    : /indisponible/i.test(statusLabel) ? 'error' : 'warn';
  const title = customTitle || (alerts.length === 0 ? 'Aucune alerte' : 'Alertes du service');
  const baseDescription = alerts.length === 0
    ? 'Aucune alerte active sur le service.'
    : 'Points d’attention remontés par /health.';
  const description = statusLabel ? 'État : ' + statusLabel + ' — ' + baseDescription : baseDescription;
  return guardKeyReturn('alert', {
    title,
    description,
    tone,
    footer: EXPERIENCE_FOOTER,
    fields,
  });
}
