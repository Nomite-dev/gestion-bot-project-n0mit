import { PermissionFlagsBits } from 'discord.js';
import type { EmbedSpec } from './commands';
import type { ContextMenuActionKey, ContextMenuResult } from './context-menus';

export interface ContextPermissionChecker {
  has(permission: bigint): boolean;
}

export interface ContextActorLike {
  id: string;
  permissions?: ContextPermissionChecker | null;
  highestRolePosition?: number | null;
  isGuildOwner?: boolean;
  isPrivileged?: boolean;
  isBot?: boolean;
}

export interface ContextTargetMemberLike {
  id: string;
  highestRolePosition?: number | null;
  isGuildOwner?: boolean;
  isBot?: boolean;
}

export interface ContextMessageActionLike {
  id: string;
  authorId?: string | null;
  channelId?: string | null;
  url?: string | null;
}

export type ContextDenialCode =
  | 'actor-missing'
  | 'actor-bot'
  | 'missing-permission'
  | 'target-missing'
  | 'self-target'
  | 'target-bot'
  | 'target-owner'
  | 'target-not-below-actor';

export interface ContextAccessDecision {
  allowed: boolean;
  code?: ContextDenialCode;
  message?: string;
}

export interface ContextSanctionRow {
  type: string;
  reason?: string | null;
  status?: string | null;
  caseNumber?: number | null;
  createdAt?: unknown;
}

export interface ContextMenuActionStore {
  readDossier(input: { botId: string; guildId: string; userId: string; take: number }): Promise<ContextSanctionRow[]>;
  countWarnings(input: { botId: string; guildId: string; userId: string }): Promise<number>;
  createWarn(input: { botId: string; guildId: string; userId: string; moderatorId: string; reason: string }): Promise<{ caseNumber?: number | null } | null>;
  deleteMessage(): Promise<boolean>;
  recordReport(input: { botId: string; guildId: string; actorId: string; messageId: string; messageAuthorId?: string | null; channelId?: string | null; url?: string | null }): Promise<boolean>;
}

export interface ExecuteContextMenuActionInput {
  action: ContextMenuActionKey;
  botId: string;
  guildId: string;
  actor: ContextActorLike | null;
  targetMember?: ContextTargetMemberLike | null;
  message?: ContextMessageActionLike | null;
  store: ContextMenuActionStore;
}

export interface ContextMenuActionResult extends ContextMenuResult {
  status: 'ok' | 'denied' | 'failed';
  code?: string;
}

export const CONTEXT_MENU_REQUIRED_PERMISSIONS: Record<ContextMenuActionKey, readonly bigint[]> = {
  dossier: [PermissionFlagsBits.ModerateMembers],
  avertir: [PermissionFlagsBits.ModerateMembers],
  signaler: [],
  'supprimer-avertir': [PermissionFlagsBits.ManageMessages, PermissionFlagsBits.ModerateMembers],
};

export const CONTEXT_MENU_WARN_REASON = 'Menu contextuel';
export const CONTEXT_MENU_DELETE_WARN_REASON = 'Message supprime depuis le menu contextuel';

function permissionLabel(bit: bigint): string {
  if (bit === PermissionFlagsBits.ModerateMembers) return 'Moderer les membres';
  if (bit === PermissionFlagsBits.ManageMessages) return 'Gerer les messages';
  if (bit === PermissionFlagsBits.ManageGuild) return 'Gerer le serveur';
  return 'Permission requise';
}

function rolePosition(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function deny(code: ContextDenialCode, message: string): ContextAccessDecision {
  return { allowed: false, code, message };
}

/** Controle pur des permissions et de la hierarchie, sans acces Discord ni base. */
export function evaluateContextMenuAccess(input: {
  action: ContextMenuActionKey;
  actor?: ContextActorLike | null;
  targetMember?: ContextTargetMemberLike | null;
  message?: ContextMessageActionLike | null;
}): ContextAccessDecision {
  const actor = input.actor;
  if (!actor || !actor.id) return deny('actor-missing', 'Auteur de interaction introuvable.');
  if (actor.isBot) return deny('actor-bot', 'Les interactions de bot ne sont pas autorisees.');
  if (input.action === 'signaler') {
    if (!input.message || !input.message.id) return deny('target-missing', 'Message cible introuvable.');
    return { allowed: true };
  }
  const privileged = Boolean(actor.isGuildOwner || actor.isPrivileged);
  for (const bit of CONTEXT_MENU_REQUIRED_PERMISSIONS[input.action]) {
    if (!privileged && !actor.permissions?.has(bit)) return deny('missing-permission', 'Permission Discord manquante : ' + permissionLabel(bit) + '.');
  }
  const target = input.targetMember;
  if (input.action === 'dossier') {
    if (!target || !target.id) return deny('target-missing', 'Membre cible introuvable.');
    return { allowed: true };
  }
  if (!target || !target.id) return deny('target-missing', 'Membre cible introuvable.');
  if (target.id === actor.id) return deny('self-target', 'Tu ne peux pas appliquer cette action a toi-meme.');
  if (target.isBot) return deny('target-bot', 'Cette action ne s applique pas aux bots.');
  if (target.isGuildOwner) return deny('target-owner', 'Le proprietaire du serveur ne peut pas etre cible par cette action.');
  if (!actor.isGuildOwner) {
    const actorPos = rolePosition(actor.highestRolePosition);
    const targetPos = rolePosition(target.highestRolePosition);
    if (actorPos === null || targetPos === null) return deny('target-not-below-actor', 'Hierarchie des roles indisponible : action refusee.');
    if (actorPos <= targetPos) return deny('target-not-below-actor', 'Ce membre a un role egal ou superieur au tien.');
  }
  return { allowed: true };
}

function safeText(value: unknown, max: number): string {
  const text = String(value ?? '').trim();
  if (!text) return '';
  return text.length > max ? text.slice(0, Math.max(0, max - 3)) + '...' : text;
}

function dateLabel(value: unknown): string {
  if (!value) return 'inconnu';
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? 'inconnu' : date.toISOString().slice(0, 10);
}

function failure(status: 'denied' | 'failed', description: string, code?: string): ContextMenuActionResult {
  const spec: EmbedSpec = { title: 'Action impossible', domain: 'Moderation', description };
  return { status, code, ephemeral: true, spec };
}

/** Execute une action de menu contextuel via un port injecte (base et Discord). */
export async function executeContextMenuAction(input: ExecuteContextMenuActionInput): Promise<ContextMenuActionResult> {
  const decision = evaluateContextMenuAccess(input);
  if (!decision.allowed) return failure('denied', decision.message || 'Action non autorisee.', decision.code);
  const target = input.targetMember ?? null;
  const store = input.store;

  if (input.action === 'signaler') {
    const message = input.message;
    if (!message || !message.id) return failure('denied', 'Message cible introuvable.', 'target-missing');
    const reported = await store.recordReport({
      botId: input.botId,
      guildId: input.guildId,
      actorId: input.actor!.id,
      messageId: message.id,
      messageAuthorId: message.authorId ?? null,
      channelId: message.channelId ?? null,
      url: message.url ?? null,
    }).catch(() => false);
    if (!reported) return failure('failed', 'Signalement momentanement impossible. Reessaie plus tard.', 'storage-error');
    return {
      status: 'ok',
      ephemeral: true,
      spec: {
        title: 'Signalement transmis',
        domain: 'Moderation',
        description: 'Le message signale a ete transmis au staff.',
        fields: [
          { name: 'Auteur', value: message.authorId ? '<@' + message.authorId + '>' : 'inconnu', inline: true },
          { name: 'Salon', value: message.channelId ? '<#' + message.channelId + '>' : 'inconnu', inline: true },
          { name: 'Message', value: message.url || message.id, inline: false },
        ],
      },
    };
  }

  if (input.action === 'dossier') {
    if (!target) return failure('denied', 'Membre cible introuvable.', 'target-missing');
    const rows = await store.readDossier({ botId: input.botId, guildId: input.guildId, userId: target.id, take: 15 }).catch(() => null);
    if (!rows) return failure('failed', 'Dossier momentanement indisponible.', 'storage-error');
    const byType = new Map<string, number>();
    for (const row of rows) byType.set(row.type, (byType.get(row.type) ?? 0) + 1);
    const summary = [...byType.entries()].map(([type, count]) => safeText(type, 20) + ' : ' + count).join(' · ');
    const lines = rows.map((row) => '#' + (typeof row.caseNumber === 'number' ? row.caseNumber : '?') + ' · ' + safeText(row.type, 20) + ' · ' + dateLabel(row.createdAt) + (row.status && row.status !== 'APPLIED' ? ' (' + safeText(row.status.toLowerCase(), 16) + ')' : '') + (row.reason ? ' · ' + safeText(row.reason, 90) : '')).join('\n');
    const description = rows.length ? safeText(summary + '\n\n' + lines, 3600) : 'Aucune sanction enregistree.';
    return {
      status: 'ok',
      ephemeral: true,
      spec: {
        title: 'Dossier membre',
        domain: 'Moderation',
        description,
        fields: [
          { name: 'Membre', value: '<@' + target.id + '>', inline: true },
          { name: 'Sanctions affichees', value: rows.length >= 15 ? '15 (maximum)' : String(rows.length), inline: true },
        ],
        footer: '15 dernieres sanctions maximum',
      },
    };
  }

  if (input.action === 'avertir') {
    if (!target) return failure('denied', 'Membre cible introuvable.', 'target-missing');
    const created = await store.createWarn({ botId: input.botId, guildId: input.guildId, userId: target.id, moderatorId: input.actor!.id, reason: CONTEXT_MENU_WARN_REASON }).catch(() => null);
    if (!created) return failure('failed', 'Enregistrement de avertissement impossible.', 'storage-error');
    const total = await store.countWarnings({ botId: input.botId, guildId: input.guildId, userId: target.id }).catch(() => 0);
    const fields = [{ name: 'Total', value: String(total) + ' avertissement(s)', inline: true }];
    if (typeof created.caseNumber === 'number' && created.caseNumber > 0) fields.push({ name: 'Cas', value: '#' + created.caseNumber, inline: true });
    return {
      status: 'ok',
      ephemeral: true,
      spec: { title: 'Avertissement enregistre', domain: 'Moderation', description: '<@' + target.id + '> · ' + CONTEXT_MENU_WARN_REASON, fields },
    };
  }

  if (!target) return failure('denied', 'Auteur du message introuvable.', 'target-missing');
  const deleted = await store.deleteMessage().catch(() => false);
  if (!deleted) return failure('failed', 'Suppression du message impossible (permissions ou message deja supprime).', 'delete-failed');
  const created = await store.createWarn({ botId: input.botId, guildId: input.guildId, userId: target.id, moderatorId: input.actor!.id, reason: CONTEXT_MENU_DELETE_WARN_REASON }).catch(() => null);
  if (!created) return failure('failed', 'Message supprime, mais avertissement non enregistre.', 'storage-error');
  const total = await store.countWarnings({ botId: input.botId, guildId: input.guildId, userId: target.id }).catch(() => 0);
  const fields = [{ name: 'Total', value: String(total) + ' avertissement(s)', inline: true }];
  if (typeof created.caseNumber === 'number' && created.caseNumber > 0) fields.push({ name: 'Cas', value: '#' + created.caseNumber, inline: true });
  return {
    status: 'ok',
    ephemeral: true,
    spec: { title: 'Message supprime et auteur averti', domain: 'Moderation', description: '<@' + target.id + '> · ' + CONTEXT_MENU_DELETE_WARN_REASON, fields },
  };
}
