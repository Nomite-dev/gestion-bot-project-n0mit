/** Digest serveur exploitable par commandes et panel : module pur, sans Discord ni base. */
import { cleanSingleLine, defuseDiscordMentions, truncateExperienceText } from './text';
import { experienceColor, type ExperienceTone } from './tone';

export interface ServerDigestHealthInput {
  ok?: boolean;
  status?: string;
  statusLabel?: string;
  guilds?: number;
  pingMs?: number;
  uptimeSec?: number;
  version?: string | null;
  revision?: string | null;
  modulesTotal?: number;
  modulesActive?: number;
  modulesCut?: readonly string[];
  automationsEnabled?: boolean;
  automationsLoaded?: number;
  automationFailures?: number;
  alerts?: readonly string[];
}

export interface ServerDigestInput {
  guildName?: string | null;
  generatedAt?: string | Date | null;
  memberCount?: number | null;
  onlineCount?: number | null;
  channelCount?: number | null;
  roleCount?: number | null;
  ticketsOpen?: number | null;
  ticketsClosed?: number | null;
  newMembers24h?: number | null;
  messages24h?: number | null;
  health?: ServerDigestHealthInput | null;
}

export interface ServerDigestField {
  name: string;
  value: string;
  inline: boolean;
}

export interface ServerDigest {
  title: string;
  headline: string;
  tone: ExperienceTone;
  color: number;
  statusLine: string;
  communityLine: string;
  modulesLine: string;
  automationsLine: string;
  activityLine: string;
  highlights: string[];
  warnings: string[];
  fields: ServerDigestField[];
  text: string;
  generatedAt: string;
}

function readCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.round(value)) : null;
}

function readTextList(value: readonly unknown[] | undefined): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    const text = defuseDiscordMentions(cleanSingleLine(item, 240));
    if (text) out.push(text);
  }
  return out;
}

function formatUptime(totalSeconds: number): string {
  const sec = Math.max(0, Math.round(totalSeconds));
  const days = Math.floor(sec / 86400);
  const hours = Math.floor((sec % 86400) / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  if (days > 0) return days + ' j ' + hours + ' h';
  if (hours > 0) return hours + ' h ' + minutes + ' min';
  if (minutes > 0) return minutes + ' min';
  return sec + ' s';
}

function normaliseGeneratedAt(value: string | Date | null | undefined): string {
  if (!value) return '';
  const time = value instanceof Date ? value.getTime() : Date.parse(value);
  if (!Number.isFinite(time)) return '';
  return new Date(time).toISOString();
}

function fallbackStatusLabel(health: ServerDigestHealthInput | null): string {
  if (!health) return 'Santé non renseignée';
  const status = (health.status ?? '').trim().toLowerCase();
  if (status === 'starting') return 'Démarrage';
  if (health.ok === false || status === 'degraded') return 'Service dégradé';
  return 'Opérationnel';
}

function digestTone(health: ServerDigestHealthInput | null, warnings: string[]): ExperienceTone {
  if (!health) return warnings.length > 0 ? 'warn' : 'info';
  const status = (health.status ?? '').trim().toLowerCase();
  if (status === 'starting') return 'warn';
  if (health.ok === false || status === 'degraded') return 'error';
  const cuts = readTextList(health.modulesCut);
  const failures = readCount(health.automationFailures) ?? 0;
  if (warnings.length > 0 || cuts.length > 0 || failures > 0) return 'warn';
  return 'success';
}

/** Construit un digest stable et lisible à partir des métriques serveur et du résumé /health. */
export function buildServerDigest(input: ServerDigestInput = {}): ServerDigest {
  const health = input.health ?? null;
  const guildName = defuseDiscordMentions(cleanSingleLine(input.guildName, 120) || 'Serveur Discord');
  const generatedAt = normaliseGeneratedAt(input.generatedAt);
  const cuts = readTextList(health?.modulesCut);
  const warnings: string[] = [];
  const seenWarnings = new Set<string>();
  const addWarning = (raw: unknown): void => {
    const text = defuseDiscordMentions(cleanSingleLine(raw, 240));
    if (!text) return;
    const key = text.toLowerCase();
    if (seenWarnings.has(key)) return;
    seenWarnings.add(key);
    warnings.push(text);
  };
  for (const alert of readTextList(health?.alerts)) addWarning(alert);
  for (const cut of cuts) addWarning('Module coupé : ' + cut);
  if (health && health.ok === false && warnings.length === 0) addWarning('Service dégradé ou indisponible');

  const statusLabel = defuseDiscordMentions(cleanSingleLine(health?.statusLabel, 120) || fallbackStatusLabel(health));
  const pingMs = readCount(health?.pingMs);
  const uptimeSec = readCount(health?.uptimeSec);
  const statusParts: string[] = [statusLabel];
  if (health && pingMs !== null) statusParts.push(pingMs + ' ms');
  if (health && uptimeSec !== null && uptimeSec > 0) statusParts.push('en ligne depuis ' + formatUptime(uptimeSec));
  const statusLine = statusParts.join(' · ');

  const modulesTotal = readCount(health?.modulesTotal) ?? 0;
  const rawActive = readCount(health?.modulesActive);
  const modulesActive = rawActive === null
    ? Math.max(0, modulesTotal - cuts.length)
    : Math.min(modulesTotal, rawActive);
  let modulesLine = modulesTotal > 0
    ? modulesActive + ' / ' + modulesTotal + ' module(s) actif(s)'
    : 'non exposé';
  if (cuts.length > 0) modulesLine += ' · coupés : ' + cuts.join(', ');

  const autoEnabled = health?.automationsEnabled;
  const autoLoaded = readCount(health?.automationsLoaded);
  const autoFailures = readCount(health?.automationFailures) ?? 0;
  let automationsLine = 'non exposées';
  if (autoEnabled !== undefined || autoLoaded !== null || health?.automationFailures !== undefined) {
    automationsLine = (autoEnabled === true ? 'activées' : 'désactivées')
      + ' · ' + (autoLoaded ?? 0) + ' chargée(s)'
      + (autoFailures > 0 ? ' · ' + autoFailures + ' échec(s)' : '');
  }

  const members = readCount(input.memberCount);
  const online = readCount(input.onlineCount);
  const channels = readCount(input.channelCount);
  const roles = readCount(input.roleCount);
  const communityParts: string[] = [];
  if (members !== null) communityParts.push(members + ' membre(s)');
  if (online !== null) communityParts.push(online + ' en ligne');
  if (channels !== null) communityParts.push(channels + ' salon(s)');
  if (roles !== null) communityParts.push(roles + ' rôle(s)');
  const communityLine = communityParts.join(' · ') || 'non renseignée';

  const ticketsOpen = readCount(input.ticketsOpen);
  const ticketsClosed = readCount(input.ticketsClosed);
  const newMembers = readCount(input.newMembers24h);
  const messages = readCount(input.messages24h);
  const activityParts: string[] = [];
  if (ticketsOpen !== null || ticketsClosed !== null) {
    activityParts.push('tickets : ' + (ticketsOpen ?? 0) + ' ouvert(s), ' + (ticketsClosed ?? 0) + ' fermé(s)');
  }
  if (newMembers !== null) activityParts.push(newMembers + ' nouveau(x) membre(s) sur 24 h');
  if (messages !== null) activityParts.push(messages + ' message(s) sur 24 h');
  const activityLine = activityParts.join(' · ');

  const highlights: string[] = [];
  if (modulesTotal > 0 && cuts.length === 0) highlights.push('Tous les modules sont actifs (' + modulesActive + '/' + modulesTotal + ').');
  if (autoLoaded !== null && autoLoaded > 0) highlights.push(autoLoaded + ' automatisation(s) chargée(s).');
  if (ticketsOpen !== null || ticketsClosed !== null) {
    highlights.push('Tickets : ' + (ticketsOpen ?? 0) + ' ouvert(s), ' + (ticketsClosed ?? 0) + ' fermé(s).');
  }
  if (newMembers !== null) highlights.push(newMembers + ' nouveau(x) membre(s) sur 24 h.');
  if (messages !== null) highlights.push(messages + ' message(s) sur 24 h.');
  if (highlights.length === 0) highlights.push('Aucun signalement particulier.');

  const tone = digestTone(health, warnings);
  const color = experienceColor(tone);
  const title = cleanSingleLine('Digest serveur — ' + guildName, 256);
  const headline = cleanSingleLine(
    statusLabel + (warnings.length > 0 ? ' · ' + warnings.length + ' point(s) de vigilance' : ' · aucun point bloquant'),
    300,
  );
  const fields: ServerDigestField[] = [
    { name: 'Statut', value: truncateExperienceText(statusLine, 1024), inline: true },
    { name: 'Communauté', value: truncateExperienceText(communityLine, 1024), inline: true },
    { name: 'Modules', value: truncateExperienceText(modulesLine, 1024), inline: false },
    { name: 'Automatisations', value: truncateExperienceText(automationsLine, 1024), inline: false },
  ];
  if (activityLine) fields.push({ name: 'Activité', value: truncateExperienceText(activityLine, 1024), inline: false });
  if (warnings.length > 0) fields.push({ name: 'Alertes', value: truncateExperienceText(warnings.join(' ; '), 1024), inline: false });

  const lines: string[] = [
    title,
    headline,
    '',
    'Statut : ' + statusLine,
    'Communauté : ' + communityLine,
    'Modules : ' + modulesLine,
    'Automatisations : ' + automationsLine,
  ];
  if (activityLine) lines.push('Activité : ' + activityLine);
  lines.push('', 'Points clés :');
  for (const highlight of highlights) lines.push('- ' + highlight);
  if (warnings.length > 0) {
    lines.push('', 'Points de vigilance :');
    for (const warning of warnings) lines.push('- ' + warning);
  }
  if (generatedAt) lines.push('', 'Généré le ' + generatedAt);
  const text = truncateExperienceText(lines.join('\n'), 4096);

  return {
    title,
    headline,
    tone,
    color,
    statusLine,
    communityLine,
    modulesLine,
    automationsLine,
    activityLine,
    highlights,
    warnings,
    fields,
    text,
    generatedAt,
  };
}
