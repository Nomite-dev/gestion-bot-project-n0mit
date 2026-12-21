import { redactSecrets } from '@nomite/core';

export const TICKET_TRANSCRIPT_DEFAULT_RETENTION_DAYS = 30;
export const TICKET_TRANSCRIPT_MIN_RETENTION_DAYS = 1;
export const TICKET_TRANSCRIPT_MAX_RETENTION_DAYS = 90;
export const TICKET_TRANSCRIPT_MAX_MESSAGES = 100;
export const TICKET_TRANSCRIPT_MAX_CHARS = 20_000;

export interface TranscriptMessageInput {
  id?: string;
  authorId: string;
  authorTag: string;
  createdAt: Date | number | string;
  content?: string | null;
  attachmentNames?: readonly string[];
  embeds?: number;
  isBot?: boolean;
}

export interface BuiltTicketTranscript {
  format: 'text';
  content: string;
  messageCount: number;
  totalMessages: number;
  truncated: boolean;
  retentionDays: number;
  expiresAt: Date;
}

export function clampTranscriptRetentionDays(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return TICKET_TRANSCRIPT_DEFAULT_RETENTION_DAYS;
  return Math.min(TICKET_TRANSCRIPT_MAX_RETENTION_DAYS, Math.max(TICKET_TRANSCRIPT_MIN_RETENTION_DAYS, Math.floor(num)));
}

export function transcriptExpiresAt(now: number, retentionDays: unknown): Date {
  const days = clampTranscriptRetentionDays(retentionDays);
  return new Date(now + days * 24 * 60 * 60 * 1000);
}

export function transcriptFileName(ticketId: string): string {
  const safe = String(ticketId ?? '').replace(/[^a-zA-Z0-9_-]/g, '').slice(-12) || 'ticket';
  return `ticket-${safe}-transcript.txt`;
}

function toMillis(value: Date | number | string): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function cleanLine(value: unknown, max: number): string {
  const raw = String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ')
    .trim();
  return redactSecrets(raw).slice(0, max);
}

export function buildTicketTranscript(input: {
  ticketId: string;
  guildId: string;
  channelId: string;
  subject?: string | null;
  closedByTag?: string | null;
  reason?: string | null;
  retentionDays?: unknown;
  messages: readonly TranscriptMessageInput[];
  now?: number;
}): BuiltTicketTranscript {
  const now = input.now ?? Date.now();
  const retentionDays = clampTranscriptRetentionDays(input.retentionDays);
  const expiresAt = transcriptExpiresAt(now, retentionDays);
  const sorted = [...input.messages].sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt));
  const kept = sorted.slice(-TICKET_TRANSCRIPT_MAX_MESSAGES);
  let truncated = sorted.length > kept.length;
  const header = [
    'TRANSCRIPT DE TICKET',
    'Ticket : ' + cleanLine(input.ticketId, 120),
    'Serveur : ' + cleanLine(input.guildId, 80),
    'Salon : ' + cleanLine(input.channelId, 80),
    'Sujet : ' + (cleanLine(input.subject, 200) || 'Demande sans sujet'),
    'Fermé par : ' + (cleanLine(input.closedByTag, 120) || 'staff'),
    'Raison : ' + (cleanLine(input.reason, 300) || 'Fermeture du ticket'),
    'Généré le : ' + new Date(now).toISOString(),
    'Messages conservés : ' + kept.length + ' / ' + sorted.length,
    'Rétention RGPD : ' + retentionDays + ' jour(s) — expiration ' + expiresAt.toISOString(),
    '---',
  ].join('\n');
  const lines: string[] = [];
  for (const msg of kept) {
    const ts = toMillis(msg.createdAt);
    const body = cleanLine(msg.content, 1000) || '_(sans texte)_';
    let line = '[' + new Date(ts).toISOString() + '] ' + cleanLine(msg.authorTag, 80) + ' (' + cleanLine(msg.authorId, 40) + ')' + (msg.isBot ? ' [bot]' : '') + ': ' + body;
    if (msg.attachmentNames?.length) line += '\n   [pièce jointe: ' + msg.attachmentNames.map((n) => cleanLine(n, 120)).join(', ').slice(0, 400) + ']';
    if ((msg.embeds ?? 0) > 0) line += '\n   [' + Math.min(20, Math.floor(msg.embeds ?? 0)) + ' embed(s)]';
    lines.push(line);
  }
  let content = [header, ...lines].join('\n');
  if (content.length > TICKET_TRANSCRIPT_MAX_CHARS) {
    content = content.slice(0, TICKET_TRANSCRIPT_MAX_CHARS - 48).trimEnd() + '\n… (transcription tronquée)';
    truncated = true;
  }
  return { format: 'text', content, messageCount: kept.length, totalMessages: sorted.length, truncated, retentionDays, expiresAt };
}
