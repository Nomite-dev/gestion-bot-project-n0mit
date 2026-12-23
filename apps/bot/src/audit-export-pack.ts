import { createHash } from 'node:crypto';

/** Ligne d'audit normalisee pour l'export (0.6.0-C). */
export interface AuditExportRow {
  id: string;
  at: string;
  module: 'moderation' | 'tickets' | 'passation' | 'autre';
  action: string;
  actorId?: string | null;
  targetId?: string | null;
  note?: string | null;
}

export interface AuditExportOptions {
  /** Sel de pseudonymisation : jamais exporte, jamais journalise. */
  salt: string;
  generatedAt?: string;
  keepNote?: boolean;
}

export interface AuditExportRowOut {
  id: string;
  at: string;
  module: string;
  action: string;
  acteur: string;
  cible: string | null;
  note: string | null;
}

export interface AuditExportEnvelope {
  generatedAt: string;
  anonymise: true;
  total: number;
  rows: AuditExportRowOut[];
}

const MENTION = /<@!?\d+>/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const DISCORD_ID = /\b\d{17,20}\b/g;
const TOKEN_LIKE = /\b[A-Za-z0-9_-]{24,}\b/g;

/** Pseudonyme stable pour un identifiant, derive du sel. */
export function pseudonymize(value: string | null | undefined, salt: string): string | null {
  if (!value) return null;
  const digest = createHash('sha256').update(salt + ':' + value).digest('hex').slice(0, 10);
  return 'ref_' + digest;
}

/** Retire mentions, courriels, identifiants et jetons d'un texte libre. */
export function scrubText(value: string | null | undefined): string | null {
  if (!value) return null;
  return value
    .replace(MENTION, '@membre')
    .replace(EMAIL, '[courriel]')
    .replace(DISCORD_ID, '[id]')
    .replace(TOKEN_LIKE, '[jeton]')
    .slice(0, 300);
}

/** Prepare les lignes exportables : ordre stable, identifiants pseudonymises, texte nettoye. */
export function buildAuditExport(rows: readonly AuditExportRow[], options: AuditExportOptions): AuditExportEnvelope {
  const out: AuditExportRowOut[] = rows
    .map((row) => ({
      id: pseudonymize(row.id, options.salt) ?? 'ref_inconnu',
      at: row.at,
      module: row.module,
      action: row.action,
      acteur: pseudonymize(row.actorId, options.salt) ?? 'ref_inconnu',
      cible: pseudonymize(row.targetId, options.salt),
      note: options.keepNote === false ? null : scrubText(row.note),
    }))
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : 1));
  return {
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    anonymise: true,
    total: out.length,
    rows: out,
  };
}

function csvCell(value: string | null): string {
  if (value === null) return '';
  const needsQuote = /[",\n\r;]/.test(value);
  const escaped = value.replace(/"/g, '""');
  return needsQuote ? '"' + escaped + '"' : escaped;
}

/** Serialise l'export en CSV a en-tete fixe. */
export function auditExportToCsv(envelope: AuditExportEnvelope): string {
  const header = 'id,at,module,action,acteur,cible,note';
  const lines = envelope.rows.map((row) =>
    [row.id, row.at, row.module, row.action, row.acteur, row.cible, row.note].map(csvCell).join(','),
  );
  return [header, ...lines].join('\n');
}

/** Serialise l'export en JSON stable. */
export function auditExportToJson(envelope: AuditExportEnvelope): string {
  return JSON.stringify(envelope, null, 2);
}
