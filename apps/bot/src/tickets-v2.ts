/**
 * V2-112 - vues tickets et extensions en Components V2.
 *
 * Le socle V2-105/106 reste la seule source du payload : conteneur type 17 +
 * texte type 10 borne a 4000 caracteres, le flag V2 restant confine dans
 * components-v2-compat. Chaque vue garde son repli historique (panneau
 * panel-kit ou embed de commande), boutons et modales compris, sans perte
 * de fonction quand Discord refuse le payload V2.
 */
import type { ActionRowBuilder, ButtonBuilder, MessageCreateOptions } from 'discord.js';
import { redactSecrets } from '@nomite/core';
import { appEmoji } from './app-emoji-views';
import { COMPONENTS_V2_MAX_TEXT_LENGTH, truncateComponentsV2Text } from './components-v2-compat';
import { sendSpecWithV2Fallback, type ComponentsV2DispatchResult } from './components-v2-response';
import { EMBED_CHARTER, EMBED_DOMAINS } from './embed-charter';
import { buildTicketOpenedPanel } from './tickets-automod-panels';

/** Titre commun aux vues V2 de tickets. */
export const TICKETS_V2_TITLE = 'Tickets';

/** Domaine de charte des vues tickets (couleur et pictogramme du conteneur). */
export const TICKETS_V2_DOMAIN = 'tickets' as const;

/** Domaine de charte des reponses d'extension. */
export const EXTENSIONS_V2_REPLY_DOMAIN = 'administration' as const;

/** Nombre d'icones de la charte reprises en pied de conteneur. */
export const TICKETS_V2_CHARTER_ICONS = 12;

/** Borne du nombre de tickets detailles dans la liste. */
export const TICKETS_V2_MAX_ROWS = 15;

const FIELD_MAX = 300;
const LICENCE_KEY = /\bNT-[0-9A-F]{4}(?:-[0-9A-F]{4}){3}\b/gi;
const SECRET_ASSIGNMENT = /\b([A-Za-z0-9_-]*(?:token|secret|password|passwd|key|authorization|bearer|licence)[A-Za-z0-9_-]*)\s*[:=]\s*([^\s,;]+)/gi;
const BARE_SECRET = /\bsk-[A-Za-z0-9_-]{6,}/gi;
const DISCORD_TOKEN = /[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{20,}/g;
const DISCORD_ID = /\b\d{17,20}\b/g;

/** Masque un identifiant Discord en ne gardant que ses quatre derniers chiffres. */
export function maskTicketId(value: string): string {
  return String(value ?? '').replace(DISCORD_ID, (raw) => '…' + raw.slice(-4));
}

/** Neutralise jetons, licences, affectations sensibles et identifiants avant tout rendu. */
export function maskTicketText(raw: unknown, max = 240): string {
  const text = String(raw ?? '').replace(/[\r\n\t]+/g, ' ').trim();
  return redactSecrets(text)
    .replace(LICENCE_KEY, '[licence masquee]')
    .replace(DISCORD_TOKEN, '[masque]')
    .replace(BARE_SECRET, '[masque]')
    .replace(SECRET_ASSIGNMENT, '$1=[masque]')
    .replace(DISCORD_ID, (id) => '…' + id.slice(-4))
    .slice(0, Math.max(1, max));
}

function header(title: string, subtitle: string, domain: string = TICKETS_V2_DOMAIN): string {
  const entry = EMBED_CHARTER[domain as keyof typeof EMBED_CHARTER] ?? EMBED_CHARTER.tickets;
  return appEmoji(domain, entry.emoji) + ' **' + maskTicketText(title, 100) + '**\n' + maskTicketText(subtitle, 200);
}

function charterFooter(): string {
  const icons = EMBED_DOMAINS.slice(0, TICKETS_V2_CHARTER_ICONS).map((domain) => appEmoji(domain, EMBED_CHARTER[domain].emoji));
  return 'Domaines de la charte : ' + icons.join(' ');
}

/** Champ de panneau tickets deja normalise (nom, valeur, alignement). */
export interface TicketPanelField {
  name: string;
  value: string;
  inline?: boolean;
}

/** Spec de panneau tickets ou modmail, telle que produite par les commandes. */
export interface TicketPanelSpec {
  title: string;
  description?: string;
  fields?: readonly TicketPanelField[];
  footer?: string;
}

const PANEL_HINTS: Record<string, string> = {
  ticket: 'Ouvre un ticket avec `ticket <sujet>` ou le bouton du panneau.',
  'tickets-ouverts': 'Actualise la liste avec `tickets-ouverts`, ferme avec `close`.',
  'aide-tickets': 'Ouvre : `ticket` · Liste : `tickets-ouverts` · Ferme : bouton Fermer ou `close`.',
};

/** Rendu V2 d'un panneau tickets (ticket, tickets ouverts, aide aux tickets). */
export function buildTicketsPanelV2Text(
  name: string,
  spec: TicketPanelSpec,
  maxLength: number = COMPONENTS_V2_MAX_TEXT_LENGTH,
): string {
  const fields = Array.isArray(spec.fields) ? spec.fields.slice(0, 8) : [];
  const lines = [
    header(maskTicketText(spec.title, 100) || TICKETS_V2_TITLE, maskTicketText(spec.description ?? 'Demande d’assistance du serveur.', 200)),
  ];
  for (const field of fields) {
    const label = maskTicketText(field.name, 60);
    const value = maskTicketText(field.value, FIELD_MAX) || 'non renseigné';
    lines.push('• **' + label + '** : ' + value);
  }
  const hint = PANEL_HINTS[name];
  if (hint) lines.push(maskTicketText(hint, 160));
  if (spec.footer) lines.push(maskTicketText(spec.footer, 120));
  lines.push(charterFooter());
  return truncateComponentsV2Text(lines.join('\n'), maxLength);
}

/** Ligne de ticket lue en base, bornee avant affichage. */
export interface OpenTicketRow {
  channelId?: unknown;
  userId?: unknown;
  subject?: unknown;
}

function channelLabel(value: unknown): string {
  const id = String(value ?? '').replace(/[^0-9]/g, '');
  return id.length >= 17 ? '<#' + id + '>' : 'salon inconnu';
}

/** Rendu V2 de la liste des tickets ouverts, sans identifiant complet. */
export function buildOpenTicketsV2Text(
  rows: readonly OpenTicketRow[],
  total: number,
  prefix = '!',
  maxLength: number = COMPONENTS_V2_MAX_TEXT_LENGTH,
): string {
  const list = Array.isArray(rows) ? rows.slice(0, TICKETS_V2_MAX_ROWS) : [];
  const safeTotal = Number.isFinite(total) && total >= 0 ? Math.trunc(total) : list.length;
  const shown = list.length;
  const description = safeTotal === 0 && shown === 0
    ? 'Aucun ticket ouvert.'
    : safeTotal > shown
      ? safeTotal + ' ticket(s) ouvert(s) ; ' + shown + ' affiché(s).'
      : safeTotal + ' ticket(s) ouvert(s) sur ce serveur.';
  const lines = [header('Tickets ouverts', description), 'Total : **' + safeTotal + '**'];
  if (!list.length) {
    lines.push('⚪ Aucun ticket à afficher.');
    lines.push('Ouvrir : `' + maskTicketText(prefix || '!', 10) + 'ticket`');
  } else {
    for (const row of list) {
      const subject = row.subject ? ' — ' + maskTicketText(row.subject, 160) : '';
      const who = row.userId ? 'membre …' + String(row.userId).slice(-4) : 'membre inconnu';
      lines.push('• ' + channelLabel(row.channelId) + ' · ' + maskTicketText(who, 40) + subject);
    }
  }
  lines.push('Ferme un ticket avec `close` ou le bouton Fermer.');
  lines.push(charterFooter());
  return truncateComponentsV2Text(lines.join('\n'), maxLength);
}

/** Entree du panneau d'accueil du salon prive cree par la commande ticket. */
export interface TicketOpenedView {
  subject: string;
  memberTag?: string;
}

/** Rendu V2 du panneau d'accueil du salon de ticket. */
export function buildTicketOpenedV2Text(
  input: TicketOpenedView,
  maxLength: number = COMPONENTS_V2_MAX_TEXT_LENGTH,
): string {
  const subject = maskTicketText(input.subject, 80) || 'Support';
  const lines = [
    header('Ticket ouvert', 'Décris ta demande : un membre du staff te répondra dans ce salon.'),
    '• **Sujet** : ' + subject,
  ];
  if (input.memberTag) lines.push('• **Demandeur** : ' + maskTicketText(input.memberTag, 60));
  lines.push('• **Fermeture** : bouton Fermer ou `close`');
  lines.push('Le transcript borné est joint à la fermeture, secrets masqués.');
  lines.push(charterFooter());
  return truncateComponentsV2Text(lines.join('\n'), maxLength);
}

/** Rendu V2 de l'aide modmail (les messages prives arrivent en ticket). */
export function buildModmailV2Text(
  description: string,
  maxLength: number = COMPONENTS_V2_MAX_TEXT_LENGTH,
): string {
  const lines = [
    header('Modmail', maskTicketText(description, FIELD_MAX) || 'Les messages privés des membres arrivent dans un ticket.'),
    '• Ouvrir : `ticket <sujet>`',
    '• Suivre : `tickets-ouverts`',
    charterFooter(),
  ];
  return truncateComponentsV2Text(lines.join('\n'), maxLength);
}

/** Rendu V2 d'une reponse de commande d'extension (succes ou erreur). */
export function buildExtensionReplyV2Text(
  title: string,
  description: string,
  maxLength: number = COMPONENTS_V2_MAX_TEXT_LENGTH,
): string {
  const lines = [
    header(maskTicketText(title, 100) || 'Extension', maskTicketText(description, 1500) || 'Commande d’extension exécutée.', EXTENSIONS_V2_REPLY_DOMAIN),
    'Source : extension déclarée dans le manifeste du bot.',
    charterFooter(),
  ];
  return truncateComponentsV2Text(lines.join('\n'), maxLength);
}

type TicketChannelSender = { send: (payload: any) => Promise<unknown> };

/**
 * Envoie le panneau d'accueil du ticket en V2, avec repli automatique sur le
 * panneau panel-kit historique (memes boutons) si Discord refuse le payload.
 */
export async function sendTicketOpenedPanelWithV2Fallback(
  channel: TicketChannelSender,
  input: TicketOpenedView,
  onFallback?: (info: { reason: string; error?: unknown }) => void,
): Promise<ComponentsV2DispatchResult> {
  const legacy = buildTicketOpenedPanel({ subject: input.subject, ...(input.memberTag ? { memberTag: input.memberTag } : {}) });
  const v2Text = buildTicketOpenedV2Text(input);
  return sendSpecWithV2Fallback(
    (payload) => channel.send(payload),
    { title: 'Ticket ouvert', domain: TICKETS_V2_DOMAIN, v2Text },
    { embeds: legacy.embeds, components: legacy.components } as unknown as MessageCreateOptions,
    {
      category: TICKETS_V2_DOMAIN,
      ...(onFallback ? { onFallback } : {}),
      v2Rows: legacy.components as unknown as ReadonlyArray<ActionRowBuilder<ButtonBuilder>>,
    },
  );
}
