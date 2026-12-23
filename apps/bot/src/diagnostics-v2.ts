/**
 * V2-110 - vues de diagnostic et de passation en Components V2.
 *
 * Meme discipline que V2-106 a V2-109 : le socle components-v2-compat reste la
 * seule source du payload (Container 17 + TextDisplay 10, texte borne a 4000
 * caracteres) et l'embed historique reste le repli garanti via
 * sendSpecWithV2Fallback. Les 12 emojis Lucide passent par appEmoji.
 * Aucune cle, aucun jeton ni licence ne doit sortir : chaque ligne traverse
 * redactSecrets avant d'entrer dans le rendu.
 */
import { redactSecrets } from '@nomite/core';
import { appEmoji } from './app-emoji-views';
import { COMPONENTS_V2_MAX_TEXT_LENGTH, truncateComponentsV2Text } from './components-v2-compat';
import { EMBED_CHARTER, EMBED_DOMAINS } from './embed-charter';
import type { ServerHandoverReport } from './server-handover';
import type { ServerHealthSummary } from './server-summary';

export const DIAGNOSTICS_V2_TITLE = 'Diagnostic et passation';
export const DIAGNOSTICS_V2_DOMAIN = 'administration';
/** Borne des domaines de la charte affiches en pied de rendu. */
export const DIAGNOSTICS_V2_CHARTER_ICONS = 12;

const LICENCE_KEY = /\bNT-[0-9A-F]{4}(?:-[0-9A-F]{4}){3}\b/gi;
const SECRET_ASSIGNMENT = /\b([A-Za-z0-9_-]*(?:token|secret|password|passwd|key|authorization|bearer|licence)[A-Za-z0-9_-]*)\s*[:=]\s*([^\s,;]+)/gi;
const BARE_SECRET = /\bsk-[A-Za-z0-9_-]{6,}/gi;
const DISCORD_TOKEN = /[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{20,}/g;
const OK_MARK = '\u2705';
const WARN_MARK = '\u26A0';
const FAIL_MARK = '\u274C';
const ABSENT_MARK = '\u26AA';

/** Masque les secrets connus d'une ligne avant tout rendu. */
export function maskDiagnosticLine(value: unknown, max = 400): string {
  const raw = typeof value === 'string' ? value : value == null ? '' : String(value);
  return redactSecrets(raw.replace(/[\r\n\t]+/g, ' ').trim())
    .replace(LICENCE_KEY, '[licence masquee]')
    .replace(DISCORD_TOKEN, '[masque]')
    .replace(BARE_SECRET, '[masque]')
    .replace(SECRET_ASSIGNMENT, '$1=[masque]')
    .slice(0, max);
}

export interface DiagnosticViewInput {
  guildName?: string | null;
  /** Lignes de controle deja lues sur Discord (permissions, salons, roles). */
  checks: readonly string[];
  /** Identifiants enregistres mais introuvables dans Discord. */
  deadRefs?: readonly string[];
  /** Etat borne de l'API Partenariats, sans cle complete. */
  partnerLine?: string | null;
  /** Ligne de contexte du bot (ping, uptime). */
  botLine?: string | null;
  /** Rapport de passation staff (V2-97) quand il est disponible. */
  handover?: ServerHandoverReport | null;
}

export interface DiagnosticTally {
  ok: number;
  warn: number;
  fail: number;
  absent: number;
}

/** Compte les etats a partir des marqueurs des lignes de controle. */
export function tallyDiagnosticChecks(checks: readonly string[]): DiagnosticTally {
  const tally: DiagnosticTally = { ok: 0, warn: 0, fail: 0, absent: 0 };
  for (const line of checks) {
    const raw = String(line ?? '');
    if (raw.startsWith(FAIL_MARK)) tally.fail += 1;
    else if (raw.startsWith(WARN_MARK)) tally.warn += 1;
    else if (raw.startsWith(ABSENT_MARK)) tally.absent += 1;
    else if (raw.startsWith(OK_MARK)) tally.ok += 1;
  }
  return tally;
}

/** Verdict court et honnete du bloc passation. */
export function diagnosticVerdict(tally: DiagnosticTally, handover?: ServerHandoverReport | null): string {
  const counts = handover
    ? { ok: handover.counts.ok, warn: handover.counts.warn, fail: handover.counts.fail, absent: handover.counts.unknown }
    : tally;
  const verdict = counts.fail > 0 ? 'A CORRIGER' : counts.absent > 0 ? 'PARTIEL' : counts.warn > 0 ? 'OK AVEC RESERVES' : 'OK';
  return verdict + ' · ' + counts.ok + ' ok · ' + counts.warn + ' reserve(s) · ' + counts.fail + ' a corriger · ' + counts.absent + ' inconnu(s)';
}

function charterFooter(): string {
  return '-# **Domaines de la charte** · ' +
    EMBED_DOMAINS.slice(0, DIAGNOSTICS_V2_CHARTER_ICONS)
      .map((domain) => appEmoji(domain, EMBED_CHARTER[domain].emoji))
      .join(' ');
}

/**
 * Rendu Components V2 du diagnostic serveur : memes faits que l'embed
 * historique, section passation incluse, troncature systematique a 4000.
 */
export function buildDiagnosticV2Text(
  input: DiagnosticViewInput,
  maxLength: number = COMPONENTS_V2_MAX_TEXT_LENGTH,
): string {
  const checks = (input.checks ?? []).map((line) => maskDiagnosticLine(line, 200)).filter(Boolean);
  const tally = tallyDiagnosticChecks(input.checks ?? []);
  const lines: string[] = [];
  const guild = maskDiagnosticLine(input.guildName ?? '', 120);

  lines.push('### ' + appEmoji('administration', EMBED_CHARTER.administration.emoji) + ' ' + DIAGNOSTICS_V2_TITLE);
  if (guild) lines.push('-# ' + guild);
  lines.push('');
  lines.push('**Diagnostic**');
  if (checks.length) lines.push(checks.join('\n'));
  else lines.push('Aucun controle disponible.');

  const deadRefs = (input.deadRefs ?? []).map((ref) => maskDiagnosticLine(ref, 160)).filter(Boolean);
  if (deadRefs.length) {
    lines.push('');
    lines.push('**References mortes**');
    lines.push(deadRefs.map((ref) => '- ' + ref).join('\n'));
  }

  const partnerLine = maskDiagnosticLine(input.partnerLine ?? '', 240);
  if (partnerLine) {
    lines.push('');
    lines.push('**API Partenariats**');
    lines.push(partnerLine);
  }

  lines.push('');
  lines.push('**Passation**');
  lines.push(diagnosticVerdict(tally, input.handover));
  const actions = (input.handover?.checks ?? [])
    .filter((check) => Boolean(check.action))
    .slice(0, 6)
    .map((check) => '- ' + maskDiagnosticLine(check.action ?? '', 160));
  if (actions.length) {
    lines.push('Actions recommandees :');
    lines.push(actions.join('\n'));
  }

  const botLine = maskDiagnosticLine(input.botLine ?? '', 200);
  if (botLine) {
    lines.push('');
    lines.push('-# ' + botLine);
  }
  lines.push(charterFooter());
  return truncateComponentsV2Text(lines.join('\n'), maxLength);
}

/** Resume court reutilise comme description du repli embed. */
export function diagnosticV2Summary(input: DiagnosticViewInput): string {
  const tally = tallyDiagnosticChecks(input.checks ?? []);
  return 'Diagnostic et passation · ' + input.checks.length + ' controle(s) · ' + diagnosticVerdict(tally, input.handover);
}

export interface StatisticsViewInput {
  guildName?: string | null;
  members: number;
  sanctions: number;
  tickets: number;
  giveaways: number;
}

/** Rendu V2 de la synthese statistique du serveur, borne et sans secret. */
export function buildStatisticsV2Text(
  input: StatisticsViewInput,
  maxLength: number = COMPONENTS_V2_MAX_TEXT_LENGTH,
): string {
  const lines: string[] = [];
  lines.push('### ' + appEmoji('administration', EMBED_CHARTER.administration.emoji) + ' Statistiques du serveur');
  const guild = maskDiagnosticLine(input.guildName ?? '', 120);
  if (guild) lines.push('-# ' + guild);
  lines.push('');
  lines.push('**' + okCount(input.members) + '** membres');
  lines.push('**' + okCount(input.sanctions) + '** sanctions · **' + okCount(input.tickets) + '** tickets · **' + okCount(input.giveaways) + '** tirages');
  lines.push('');
  lines.push('-# Lecture seule, sans donnee nominative.');
  lines.push(charterFooter());
  return truncateComponentsV2Text(lines.join('\n'), maxLength);
}

function okCount(value: number): string {
  const n = Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
  return String(n);
}

export interface DiagnosticHealthInput {
  health?: ServerHealthSummary | null;
  guilds: number;
  pingMs: number;
  plan: string;
  version: string;
}

/**
 * Rendu V2 de la synthese sante et audit de `/stats` : digest /health, alertes,
 * compteurs de pilotage et modules coupes, sans aucun secret.
 */
export function buildStatsV2Text(
  input: DiagnosticHealthInput,
  maxLength: number = COMPONENTS_V2_MAX_TEXT_LENGTH,
): string {
  const health = input.health ?? null;
  const lines: string[] = [];
  lines.push('### ' + appEmoji('administration', EMBED_CHARTER.administration.emoji) + ' Sante et audit du service');
  lines.push('');
  lines.push('**Service** · ' + okCount(input.guilds) + ' serveur(s) · ping ' + okCount(input.pingMs) + ' ms · plan ' + maskDiagnosticLine(input.plan, 40));
  lines.push('**Version** · ' + maskDiagnosticLine(input.version, 40) + (health?.revision ? ' · revision ' + maskDiagnosticLine(health.revision, 12) : ''));
  if (health) {
    lines.push('**Etat** · ' + maskDiagnosticLine(health.statusLabel, 60) + ' · modules ' + okCount(health.modulesActive) + '/' + okCount(health.modulesTotal));
    const digest = maskDiagnosticLine(health.digest, 1200);
    if (digest) {
      lines.push('');
      lines.push(digest);
    }
    const alerts = (health.alerts ?? []).map((alert) => maskDiagnosticLine(alert, 160)).filter(Boolean);
    lines.push('');
    lines.push('**Alertes** · ' + (alerts.length ? alerts.join(' | ') : 'aucune'));
    if (health.pilotage) {
      lines.push('**Audit** · ' + okCount(health.pilotage.modules) + ' module(s) · ' + okCount(health.pilotage.cut) + ' coupe(s) · caches ' +
        (health.pilotage.cacheOk ? 'ok' : 'a verifier') + ' (' + okCount(health.pilotage.caches) + ')');
    }
    if (health.modulesCut.length) lines.push('**Modules coupes** · ' + health.modulesCut.map((id) => maskDiagnosticLine(id, 40)).join(', '));
  } else {
    lines.push('');
    lines.push('Synthese /health indisponible dans ce contexte.');
  }
  lines.push('');
  lines.push(charterFooter());
  return truncateComponentsV2Text(lines.join('\n'), maxLength);
}
