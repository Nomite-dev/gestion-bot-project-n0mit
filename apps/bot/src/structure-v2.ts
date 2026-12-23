/**
 * V2-113 - vues accueil/bienvenue, roles/salons et journal en Components V2.
 *
 * Le socle V2-105/106 reste la seule source du payload : conteneur type 17 +
 * texte type 10 borne a 4000 caracteres, le flag V2 restant confine dans
 * components-v2-compat. Chaque commande garde son embed historique comme
 * repli automatique via sendSpecWithV2Fallback.
 */
import { redactSecrets } from '@nomite/core';
import { appEmoji } from './app-emoji-views';
import { COMPONENTS_V2_MAX_TEXT_LENGTH, truncateComponentsV2Text } from './components-v2-compat';
import { EMBED_CHARTER, EMBED_DOMAINS } from './embed-charter';

/** Domaine de charte des vues accueil. */
export const WELCOME_V2_DOMAIN = 'accueil' as const;

/** Domaine de charte des vues roles et salons (structure du serveur). */
export const STRUCTURE_V2_DOMAIN = 'serveur' as const;

/** Domaine de charte des vues journal. */
export const JOURNAL_V2_DOMAIN = 'administration' as const;

/** Nombre d'icones de la charte reprises en pied de conteneur. */
export const STRUCTURE_V2_CHARTER_ICONS = 12;

const FIELD_MAX = 400;
const LICENCE_KEY = /\bNT-[0-9A-F]{4}(?:-[0-9A-F]{4}){3}\b/gi;
const SECRET_ASSIGNMENT = /\b([A-Za-z0-9_-]*(?:token|secret|password|passwd|key|authorization|bearer|licence)[A-Za-z0-9_-]*)\s*[:=]\s*([^\s,;]+)/gi;
const BARE_SECRET = /\bsk-[A-Za-z0-9_-]{6,}/gi;
const DISCORD_TOKEN = /[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{20,}/g;
const DISCORD_ID = /\b\d{17,20}\b/g;
// Les mentions de salon et de role restent intactes : elles sont la fonction meme des vues.
const MENTION = /<[#@][!&]?\d{17,20}>|<@&\d{17,20}>/g;

/** Masque les identifiants Discord hors mentions, en gardant les quatre derniers chiffres. */
export function maskStructureId(value: string): string {
  const mentions: string[] = [];
  const protectedText = String(value ?? '').replace(MENTION, (match) => {
    mentions.push(match);
    return '\u0000' + (mentions.length - 1) + '\u0000';
  });
  const masked = protectedText.replace(DISCORD_ID, (id) => '…' + id.slice(-4));
  return masked.replace(/\u0000(\d+)\u0000/g, (_all, index) => mentions[Number(index)] ?? '');
}

/** Neutralise jetons, licences, affectations sensibles et identifiants avant tout rendu. */
export function maskStructureText(raw: unknown, max = 240): string {
  const text = String(raw ?? '').replace(/[\r\n\t]+/g, ' ').trim();
  const guarded = redactSecrets(text)
    .replace(LICENCE_KEY, '[licence masquee]')
    .replace(DISCORD_TOKEN, '[masque]')
    .replace(BARE_SECRET, '[masque]')
    .replace(SECRET_ASSIGNMENT, '$1=[masque]');
  return maskStructureId(guarded).slice(0, Math.max(1, max));
}

function header(domain: string, title: string, subtitle: string): string {
  const entry = EMBED_CHARTER[domain as keyof typeof EMBED_CHARTER] ?? EMBED_CHARTER.general;
  return appEmoji(domain, entry.emoji) + ' **' + maskStructureText(title, 100) + '**\n' + maskStructureText(subtitle, 220);
}

function charterFooter(): string {
  const icons = EMBED_DOMAINS.slice(0, STRUCTURE_V2_CHARTER_ICONS).map((domain) => appEmoji(domain, EMBED_CHARTER[domain].emoji));
  return 'Domaines de la charte : ' + icons.join(' ');
}

function channelLabel(value: unknown): string {
  const id = String(value ?? '').trim();
  return /^\d{17,20}$/.test(id) ? '<#' + id + '>' : 'non configuré';
}

/** Entree du panneau accueil (guide-bienvenue / verifier-accueil). */
export interface WelcomeView {
  channelId?: string | null;
  message?: string | null;
  prefix?: string;
}

/** Rendu V2 du panneau accueil : salon, message type et commande de test. */
export function buildWelcomeV2Text(input: WelcomeView, maxLength: number = COMPONENTS_V2_MAX_TEXT_LENGTH): string {
  const channel = input.channelId ? channelLabel(input.channelId) : '**non configuré**';
  const message = maskStructureText(input.message, FIELD_MAX);
  const prefix = maskStructureText(input.prefix || '!', 10) || '!';
  const lines = [
    header(WELCOME_V2_DOMAIN, 'Accueil', message ? 'Message de bienvenue actif sur ce serveur.' : 'Aucun message de bienvenue configuré.'),
    '• Salon d’accueil : ' + channel,
    '• Message : ' + (message || 'aucun texte, utilise `' + prefix + 'bienvenue <texte>`'),
    '• Test : `' + prefix + 'bienvenue-test`',
    '• Variables : `{membre}` et `{serveur}`',
    charterFooter(),
  ];
  return truncateComponentsV2Text(lines.join('\n'), maxLength);
}

/** Rendu V2 du resultat de bienvenue-test. */
export function buildWelcomeTestV2Text(channelId: unknown, content: unknown, maxLength: number = COMPONENTS_V2_MAX_TEXT_LENGTH): string {
  const id = String(channelId ?? '').replace(/[^0-9]/g, '');
  const lines = [
    header(WELCOME_V2_DOMAIN, 'Message de test envoyé', 'Le message d’accueil vient d’être publié dans le salon configuré.'),
    '• Salon : ' + (id.length >= 17 ? '<#' + id + '>' : 'inconnu'),
    '• Contenu : ' + (maskStructureText(content, FIELD_MAX) || 'vide'),
    charterFooter(),
  ];
  return truncateComponentsV2Text(lines.join('\n'), maxLength);
}

/** Entree d'une liste de salons (textuels ou vocaux). */
export interface ChannelListInput {
  kind: 'textuels' | 'vocaux';
  entries: readonly string[];
  total?: number;
  prefix?: string;
}

/** Rendu V2 de la liste des salons du serveur. */
export function buildChannelListV2Text(input: ChannelListInput, maxLength: number = COMPONENTS_V2_MAX_TEXT_LENGTH): string {
  const entries = Array.isArray(input.entries) ? input.entries.slice(0, 40) : [];
  const total = Number.isFinite(input.total) && (input.total ?? 0) >= 0 ? Math.trunc(input.total as number) : entries.length;
  const title = input.kind === 'textuels' ? 'Salons textuels' : 'Salons vocaux';
  const lines = [
    header(STRUCTURE_V2_DOMAIN, title, total > 0 ? total + ' salon(s) détecté(s) sur ce serveur.' : 'Aucun salon de ce type.'),
    'Total : **' + total + '**',
  ];
  if (!entries.length) {
    lines.push('⚪ Aucun salon à afficher.');
  } else {
    lines.push(maskStructureText(entries.join(' · '), 2500));
  }
  lines.push(charterFooter());
  return truncateComponentsV2Text(lines.join('\n'), maxLength);
}

/** Entree d'un role du serveur. */
export interface RoleListEntry {
  name: string;
  members?: number;
}

/** Rendu V2 de la liste des roles du serveur, triee par position. */
export function buildRoleListV2Text(entries: readonly RoleListEntry[], total: number, maxLength: number = COMPONENTS_V2_MAX_TEXT_LENGTH): string {
  const list = Array.isArray(entries) ? entries.slice(0, 40) : [];
  const safeTotal = Number.isFinite(total) && total >= 0 ? Math.trunc(total) : list.length;
  const lines = [
    header(STRUCTURE_V2_DOMAIN, safeTotal + ' rôles', safeTotal > 0 ? 'Rôles du serveur, du plus haut au plus bas.' : 'Aucun rôle à afficher.'),
  ];
  if (!list.length) {
    lines.push('⚪ Aucun rôle.');
  } else {
    for (const role of list) {
      const members = Number.isFinite(role.members) ? Math.max(0, Math.trunc(role.members as number)) : 0;
      lines.push('• **' + maskStructureText(role.name, 80) + '** · ' + members + ' membre(s)');
    }
  }
  lines.push('Réglage des rôles temporaires : `role-temporaire <membre> <rôle> <minutes>`.');
  lines.push(charterFooter());
  return truncateComponentsV2Text(lines.join('\n'), maxLength);
}

const FLAG_LABELS: Record<string, string> = {
  messages: 'messages',
  members: 'membres',
  salons: 'salons',
  moderation: 'modération',
};

/** Entree du guide journal (panneau /logs). */
export interface LogGuideView {
  logChannelId?: string | null;
  flags?: Record<string, unknown> | null;
}

/** Rendu V2 du guide journalisation : salon actif et options reelles. */
export function buildLogGuideV2Text(input: LogGuideView, maxLength: number = COMPONENTS_V2_MAX_TEXT_LENGTH): string {
  const raw = typeof input.logChannelId === 'string' ? input.logChannelId.trim() : '';
  const channel = raw ? '<#' + raw.replace(/[^0-9]/g, '') + '>' : '**non configuré**';
  let options = 'valeurs par défaut';
  if (input.flags) {
    const active = Object.keys(input.flags).filter((key) => input.flags![key] === true).map((key) => FLAG_LABELS[key] ?? key);
    options = active.length ? active.join(', ') : 'aucune active';
  }
  const lines = [
    header(JOURNAL_V2_DOMAIN, 'Journalisation', 'Salon de journal et options actives de ce serveur.'),
    '• Salon de journal : ' + channel,
    '• Options : ' + maskStructureText(options, 200),
    '• Configuration : `/logs configurer salon:#salon`',
    charterFooter(),
  ];
  return truncateComponentsV2Text(lines.join('\n'), maxLength);
}

/** Rendu V2 de la confirmation de test du journal. */
export function buildJournalTestV2Text(channelId: unknown, actor?: string | null, maxLength: number = COMPONENTS_V2_MAX_TEXT_LENGTH): string {
  const id = String(channelId ?? '').replace(/[^0-9]/g, '');
  const lines = [
    header(JOURNAL_V2_DOMAIN, 'Test du journal', 'Un message de test a été publié dans le salon de journal.'),
    '• Salon : ' + (id.length >= 17 ? '<#' + id + '>' : 'inconnu'),
  ];
  if (actor) lines.push('• Lancé par : ' + maskStructureText(actor, 60));
  lines.push('Vérifie que le message de test apparaît bien dans ce salon.');
  lines.push(charterFooter());
  return truncateComponentsV2Text(lines.join('\n'), maxLength);
}
