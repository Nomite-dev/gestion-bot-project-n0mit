import type { EmbedSpec } from './commands';

export type ContextMenuType = 2 | 3;
export type ContextMenuActionKey = 'dossier' | 'avertir' | 'signaler' | 'supprimer-avertir';

export interface ContextMenuDefinition {
  name: string;
  type: ContextMenuType;
  description: string;
  /** Action executee apres les controles de permission et de hierarchie. Absent pour les menus de lecture. */
  action?: ContextMenuActionKey;
}

/**
 * Socle V2-58 : quatre menus de lecture. Lot V2-76 : quatre actions moderees.
 * Discord autorise 5 menus membre et 5 menus message par application ; ces menus
 * restent hors du plan de comptage des commandes slash.
 */
export const CONTEXT_MENUS: readonly ContextMenuDefinition[] = [
  { name: 'Fiche membre', type: 2, description: 'Affiche une fiche courte du membre cible.' },
  { name: 'Roles du membre', type: 2, description: 'Liste les roles du membre cible.' },
  { name: 'Dossier membre', type: 2, description: 'Affiche le dossier de sanctions du membre cible.', action: 'dossier' },
  { name: 'Avertir', type: 2, description: 'Avertit le membre cible et enregistre la sanction.', action: 'avertir' },
  { name: 'Infos message', type: 3, description: 'Affiche les metadonnees du message cible.' },
  { name: 'Citer le message', type: 3, description: 'Renvoie le message cible en citation.' },
  { name: 'Signaler le message', type: 3, description: 'Signale le message cible au staff du serveur.', action: 'signaler' },
  { name: 'Supprimer et avertir', type: 3, description: 'Supprime le message cible et avertit son auteur.', action: 'supprimer-avertir' },
];

/** Payloads Discord minimaux : un menu contextuel n'a ni description ni options. */
export const CONTEXT_MENU_JSON = CONTEXT_MENUS.map((menu) => ({ name: menu.name, type: menu.type }));

export function contextMenuDefinition(name: string, type?: number): ContextMenuDefinition | undefined {
  return CONTEXT_MENUS.find((menu) => menu.name === name && (type === undefined || menu.type === type));
}

export interface ContextMenuResult {
  spec: EmbedSpec;
  ephemeral: boolean;
}

export interface ContextMemberLike {
  id: string;
  displayName?: string | null;
  nickname?: string | null;
  joinedAt?: unknown;
  premiumSince?: unknown;
  user?: {
    id?: string | null;
    username?: string | null;
    discriminator?: string | null;
    tag?: string | null;
    bot?: boolean | null;
    createdAt?: unknown;
  } | null;
  roles?: unknown;
}

export interface ContextMessageLike {
  id: string;
  content?: string | null;
  createdAt?: unknown;
  url?: string | null;
  channelId?: string | null;
  author?: {
    id?: string | null;
    username?: string | null;
    tag?: string | null;
    bot?: boolean | null;
  } | null;
}

function dateLabel(value: unknown): string {
  if (!value) return 'inconnu';
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? 'inconnu' : date.toISOString().slice(0, 10);
}

function safeText(value: unknown, max: number): string {
  const text = String(value ?? '').trim();
  if (!text) return '';
  return text.length > max ? text.slice(0, Math.max(0, max - 3)) + '...' : text;
}

function memberRoles(member: ContextMemberLike): Array<{ name: string; position: number }> {
  const raw = member.roles as { cache?: unknown } | undefined;
  const cache = raw?.cache ?? raw;
  const values: unknown[] = cache && typeof (cache as { values?: () => Iterable<unknown> }).values === 'function'
    ? [...(cache as { values: () => Iterable<unknown> }).values()]
    : Array.isArray(cache) ? cache : [];
  return values
    .map((value) => value as { name?: unknown; position?: unknown })
    .filter((role) => typeof role.name === 'string' && role.name !== '@everyone')
    .map((role) => ({ name: role.name as string, position: Number.isFinite(Number(role.position)) ? Number(role.position) : 0 }))
    .sort((a, b) => b.position - a.position || a.name.localeCompare(b.name));
}

function authorLabel(message: ContextMessageLike): string {
  const author = message.author;
  if (!author) return 'inconnu';
  const mention = author.id ? '<@' + author.id + '>' : '';
  const label = author.tag || author.username || '';
  if (mention && label) return mention + ' (' + label + ')';
  return mention || label || 'inconnu';
}

export function buildUserContextMenuReply(name: string, member: ContextMemberLike): ContextMenuResult | null {
  const definition = contextMenuDefinition(name, 2);
  if (!definition) return null;
  const user = member.user ?? {};
  const displayName = member.displayName || member.nickname || user.username || member.id;
  const roles = memberRoles(member);
  if (name === 'Fiche membre') {
    const rolesLabel = roles.length
      ? roles.slice(0, 20).map((role) => role.name).join(', ') + (roles.length > 20 ? ' (+' + (roles.length - 20) + ')' : '')
      : 'Aucun role';
    return {
      ephemeral: true,
      spec: {
        title: 'Fiche membre',
        domain: 'Utilite',
        description: '<@' + member.id + '>',
        fields: [
          { name: 'Identifiant', value: member.id, inline: true },
          { name: 'Pseudo', value: safeText(displayName, 80) || member.id, inline: true },
          { name: 'Bot', value: user.bot ? 'Oui' : 'Non', inline: true },
          { name: 'Compte cree', value: dateLabel(user.createdAt), inline: true },
          { name: 'A rejoint', value: dateLabel(member.joinedAt), inline: true },
          { name: 'Roles', value: rolesLabel, inline: false },
        ],
      },
    };
  }
  if (name === 'Roles du membre') {
    const rolesLabel = roles.length
      ? roles.slice(0, 30).map((role) => role.name).join(', ') + (roles.length > 30 ? ' (+' + (roles.length - 30) + ')' : '')
      : 'Aucun role';
    return {
      ephemeral: true,
      spec: {
        title: 'Roles du membre',
        domain: 'Utilite',
        description: '<@' + member.id + '>',
        fields: [
          { name: 'Nombre', value: String(roles.length), inline: true },
          { name: 'Liste', value: rolesLabel, inline: false },
        ],
      },
    };
  }
  return null;
}

export function buildMessageContextMenuReply(name: string, message: ContextMessageLike): ContextMenuResult | null {
  const definition = contextMenuDefinition(name, 3);
  if (!definition) return null;
  const rawContent = String(message.content ?? '').trim();
  if (name === 'Infos message') {
    return {
      ephemeral: true,
      spec: {
        title: 'Infos message',
        domain: 'Utilite',
        description: safeText(rawContent || '(message vide)', 300),
        fields: [
          { name: 'Auteur', value: authorLabel(message), inline: true },
          { name: 'Salon', value: message.channelId ? '<#' + message.channelId + '>' : 'inconnu', inline: true },
          { name: 'Date', value: dateLabel(message.createdAt), inline: true },
          { name: 'Identifiant', value: message.id, inline: true },
          { name: 'Lien', value: message.url || 'indisponible', inline: false },
        ],
      },
    };
  }
  if (name === 'Citer le message') {
    const quoted = safeText(rawContent || '(message vide)', 900)
      .split('\n')
      .map((line) => '> ' + line)
      .join('\n');
    return {
      ephemeral: true,
      spec: {
        title: 'Citation du message',
        domain: 'Utilite',
        description: quoted,
        footer: authorLabel(message) + (message.url ? ' - ' + message.url : ''),
      },
    };
  }
  return null;
}
