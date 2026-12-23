import { redactSecrets } from '@nomite/core';
import { appEmoji } from './app-emoji-views';
import { COMPONENTS_V2_MAX_TEXT_LENGTH, truncateComponentsV2Text } from './components-v2-compat';
import { EMBED_CHARTER, EMBED_DOMAINS } from './embed-charter';

/** Titre commun aux vues V2 de modération. */
export const MODERATION_V2_TITLE = 'Modération';

/** Domaine de charte utilisé pour la couleur et le pictogramme du conteneur. */
export const MODERATION_V2_DOMAIN = 'moderation' as const;

/** Nombre d'icônes de la charte reprises en pied de conteneur. */
export const MODERATION_V2_CHARTER_ICONS = 12;

const LICENCE_KEY = /\bNT-[0-9A-F]{4}(?:-[0-9A-F]{4}){3}\b/gi;
const SECRET_ASSIGNMENT = /\b([A-Za-z0-9_-]*(?:token|secret|password|passwd|key|authorization|bearer|licence)[A-Za-z0-9_-]*)\s*[:=]\s*([^\s,;]+)/gi;
const BARE_SECRET = /\bsk-[A-Za-z0-9_-]{6,}/gi;
const DISCORD_TOKEN = /[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{20,}/g;
const DISCORD_ID = /\b\d{17,20}\b/g;

/** Masque un identifiant Discord en ne gardant que ses quatre derniers chiffres. */
export function maskDiscordId(value: string): string {
  return String(value ?? '').replace(DISCORD_ID, (raw) => '…' + raw.slice(-4));
}

/** Neutralise jetons, licences, affectations sensibles et identifiants avant tout rendu. */
export function maskModerationLine(raw: unknown, max = 240): string {
  const text = String(raw ?? '');
  return redactSecrets(text.replace(/[\r\n\t]+/g, ' ').trim())
    .replace(LICENCE_KEY, '[licence masquee]')
    .replace(DISCORD_TOKEN, '[masque]')
    .replace(BARE_SECRET, '[masque]')
    .replace(SECRET_ASSIGNMENT, '$1=[masque]')
    .replace(DISCORD_ID, (id) => '…' + id.slice(-4))
    .slice(0, Math.max(1, max));
}

function header(title: string, subtitle: string): string {
  return appEmoji(MODERATION_V2_DOMAIN, EMBED_CHARTER[MODERATION_V2_DOMAIN].emoji) + ' **' + maskModerationLine(title, 100) + '**\n' + maskModerationLine(subtitle, 200);
}

function charterFooter(): string {
  const icons = EMBED_DOMAINS.slice(0, MODERATION_V2_CHARTER_ICONS).map((domain) => appEmoji(domain, EMBED_CHARTER[domain].emoji));
  return 'Domaines de la charte : ' + icons.join(' ');
}

function stateLine(label: string, active: boolean, on: string, off: string): string {
  return (active ? '🟢' : '🔴') + ' ' + label + ' : ' + (active ? on : off);
}

export interface SanctionHistoryRow {
  type?: unknown;
  reason?: unknown;
  createdAt?: unknown;
  caseNumber?: unknown;
}

export interface SanctionHistoryView {
  target: string;
  rows: readonly SanctionHistoryRow[];
  total: number;
}

function formatDate(value: unknown): string {
  const date = value instanceof Date ? value : new Date(typeof value === 'string' || typeof value === 'number' ? value : '');
  return Number.isNaN(date.getTime()) ? 'date inconnue' : date.toLocaleDateString('fr-FR');
}

/** Rendu V2 du dossier de sanctions d'un membre, borné et masqué ligne par ligne. */
export function buildSanctionHistoryV2Text(input: SanctionHistoryView, maxLength: number = COMPONENTS_V2_MAX_TEXT_LENGTH): string {
  const rows = Array.isArray(input.rows) ? input.rows.slice(0, 15) : [];
  const total = Number.isFinite(input.total) && input.total >= 0 ? Math.trunc(input.total) : rows.length;
  const lines: string[] = [
    header('Historique de ' + (maskModerationLine(input.target, 80) || 'membre'), total > 0 ? 'Sanctions enregistrées pour ce membre.' : 'Aucune sanction enregistrée.'),
    'Total : **' + total + '**',
  ];
  if (rows.length === 0) {
    lines.push('⚪ Aucun cas à afficher.');
  } else {
    lines.push('Dossier (15 derniers cas maximum) :');
    for (const row of rows) {
      const caseNumber = typeof row.caseNumber === 'number' && row.caseNumber > 0 ? '#' + row.caseNumber : '#?';
      const type = maskModerationLine(row.type ?? 'sanction', 40);
      const date = formatDate(row.createdAt);
      const reason = row.reason ? ' — ' + maskModerationLine(row.reason, 300) : '';
      lines.push('• **Cas ' + caseNumber + '** · ' + type + ' · ' + date + reason);
    }
  }
  lines.push(charterFooter());
  return truncateComponentsV2Text(lines.join('\n'), maxLength);
}

export interface AutomodStateView {
  active: boolean;
  invitesAllowed: boolean;
  linksBlocked: boolean;
  mentions: number;
  words: number;
  exemptRoles: number;
}

/** Rendu V2 de l'état de l'automod : règles, seuils et exemptions. */
export function buildAutomodStateV2Text(input: AutomodStateView, maxLength: number = COMPONENTS_V2_MAX_TEXT_LENGTH): string {
  const mentions = Number.isFinite(input.mentions) ? Math.min(50, Math.max(0, Math.trunc(input.mentions))) : 6;
  const words = Number.isFinite(input.words) ? Math.max(0, Math.trunc(input.words)) : 0;
  const exempt = Number.isFinite(input.exemptRoles) ? Math.max(0, Math.trunc(input.exemptRoles)) : 0;
  const lines = [
    header('État de l’automod', input.active ? 'La modération automatique est active sur ce serveur.' : 'La modération automatique est désactivée sur ce serveur.'),
    stateLine('Automod', input.active, 'Activé', 'Désactivé'),
    '• Invitations : ' + (input.invitesAllowed ? '🟢 Autorisées' : '🔴 Bloquées'),
    '• Liens externes : ' + (input.linksBlocked ? '🔴 Bloqués' : '🟢 Autorisés'),
    '• Seuil de mentions : ' + mentions,
    '• Mots bloqués : ' + words,
    '• Rôles exemptés : ' + exempt,
    'Réglage : `automod oui/non`, `automod-mentions <n>`, `mot-interdit <mot>`.',
    charterFooter(),
  ];
  return truncateComponentsV2Text(lines.join('\n'), maxLength);
}

export interface AntiraidStateView {
  active: boolean;
  joinsPerMinute: number;
}

/** Rendu V2 de l'état de la protection antiraid. */
export function buildAntiraidStateV2Text(input: AntiraidStateView, maxLength: number = COMPONENTS_V2_MAX_TEXT_LENGTH): string {
  const seuil = Number.isFinite(input.joinsPerMinute) ? Math.min(50, Math.max(3, Math.trunc(input.joinsPerMinute))) : 8;
  const lines = [
    header('Antiraid', input.active ? 'La protection antiraid est active sur ce serveur.' : 'La protection antiraid est inactive sur ce serveur.'),
    stateLine('Protection', input.active, 'Active', 'Inactive'),
    '• Seuil : ' + seuil + ' arrivées/min',
    'Réglage : `antiraid-activer oui/non`, `antiraid-seuil <n>`.',
    charterFooter(),
  ];
  return truncateComponentsV2Text(lines.join('\n'), maxLength);
}
