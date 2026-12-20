import { prisma as databasePrisma } from '@nomite/database';
import type {
  AutomationActionContext,
  AutomationActionHandler,
  AutomationActionHandlerResult,
} from './actions';
import { redactAutomationText, sanitizeAutomationMetadata } from './actions';

export interface AutomationDiscordSendResult {
  messageId?: string;
}

export interface AutomationRoleAssignmentResult {
  ok: boolean;
  reason?: string;
  alreadyAssigned?: boolean;
  roleName?: string;
}

export interface AutomationDiscordPort {
  sendChannelAlert(input: { guildId: string; channelId: string; content: string }): Promise<AutomationDiscordSendResult>;
  sendDirectAlert(input: { guildId: string; userId: string; content: string }): Promise<AutomationDiscordSendResult>;
  assignRole(input: { guildId: string; userId: string; roleId: string }): Promise<AutomationRoleAssignmentResult>;
}

export interface AutomationAuditRecord {
  actorId: string;
  action: string;
  target?: string;
  details: Record<string, unknown>;
}

export interface AutomationAuditWriter {
  write(record: AutomationAuditRecord): Promise<void> | void;
}

export interface AutomationRoleHierarchyInput {
  rolePosition: number;
  botHighestPosition: number;
  targetHighestPosition?: number | null;
  roleManaged?: boolean;
  isEveryoneRole?: boolean;
}

export type AutomationRoleHierarchyReason = 'role_managed' | 'role_everyone' | 'role_not_below_bot' | 'target_not_below_bot';

export type AutomationRoleHierarchyDecision =
  | { allowed: true }
  | { allowed: false; reason: AutomationRoleHierarchyReason };

/** Refuse tout rôle géré, @everyone, ou au niveau/au-dessus du rôle le plus haut du bot (et de la cible). */
export function evaluateAutomationRoleHierarchy(input: AutomationRoleHierarchyInput): AutomationRoleHierarchyDecision {
  if (input.roleManaged) return { allowed: false, reason: 'role_managed' };
  if (input.isEveryoneRole) return { allowed: false, reason: 'role_everyone' };
  if (!Number.isFinite(input.rolePosition) || !Number.isFinite(input.botHighestPosition) || input.rolePosition >= input.botHighestPosition) {
    return { allowed: false, reason: 'role_not_below_bot' };
  }
  if (input.targetHighestPosition !== undefined && input.targetHighestPosition !== null) {
    if (!Number.isFinite(input.targetHighestPosition) || input.targetHighestPosition >= input.botHighestPosition) {
      return { allowed: false, reason: 'target_not_below_bot' };
    }
  }
  return { allowed: true };
}

function trimmedString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function stringifyTemplateValue(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value);
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return '';
  }
}

function payloadAtPath(payload: Record<string, unknown>, path: string): unknown {
  let current: unknown = payload;
  for (const part of path.split('.')) {
    if (current === null || current === undefined || typeof current !== 'object' || Array.isArray(current)) return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

/** Remplace les variables {{automation.name}}, {{event.type}}, {{actor.id}} et {{payload.*}}. */
export function renderAutomationTemplate(template: string, context: AutomationActionContext): string {
  const { automation, event } = context;
  return template.replace(/\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g, (_match: string, rawPath: string) => {
    switch (rawPath) {
      case 'automation.id': return automation.id;
      case 'automation.name': return automation.name;
      case 'event.id': return event.id;
      case 'event.type': return event.type;
      case 'guild.id': return event.guildId;
      case 'channel.id': return event.channelId ?? '';
      case 'actor.id': return event.actorId ?? '';
      default:
        if (rawPath.startsWith('payload.')) return stringifyTemplateValue(payloadAtPath(event.payload, rawPath.slice(8)));
        return '';
    }
  });
}

function alertContent(context: AutomationActionContext, maxLength: number): string {
  const config = context.action.config;
  const template = trimmedString(config.message) ?? trimmedString(config.content) ?? trimmedString(config.template);
  const rendered = template
    ? renderAutomationTemplate(template, context)
    : 'Alerte automatisation « ' + context.automation.name + ' » : ' + context.event.type;
  return rendered.trim().slice(0, maxLength);
}

function targetUserId(context: AutomationActionContext): string | undefined {
  const config = context.action.config;
  return trimmedString(config.userId)
    ?? trimmedString(config.targetUserId)
    ?? trimmedString(config.recipientId)
    ?? trimmedString(context.event.actorId)
    ?? trimmedString(context.event.payload.userId)
    ?? trimmedString(context.event.payload.memberId);
}

const AUDIT_ACTION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;

export interface AutomationActionHandlerSetOptions {
  gateway?: AutomationDiscordPort;
  auditWriter?: AutomationAuditWriter;
  maxMessageLength?: number;
}

/**
 * Handlers par défaut des actions d'automatisation. L'exécuteur réserve la clé
 * automationId:eventId:actionId avant l'appel : un rejeu est donc ignoré (already_executed).
 */
export function createAutomationActionHandlers(options: AutomationActionHandlerSetOptions = {}): Record<string, AutomationActionHandler> {
  const gateway = options.gateway;
  const auditWriter = options.auditWriter;
  const maxMessageLength = typeof options.maxMessageLength === 'number' && Number.isFinite(options.maxMessageLength)
    ? Math.max(1, Math.min(1900, Math.floor(options.maxMessageLength)))
    : 1900;

  const log: AutomationActionHandler = ({ automation, event, action }): AutomationActionHandlerResult => ({
    ok: true,
    detail: 'journalisé : ' + automation.id + ' / ' + event.id + ' / ' + action.id,
  });

  const alert_channel: AutomationActionHandler = async (context) => {
    if (!gateway) return { ok: false, detail: 'discord_unavailable' };
    const config = context.action.config;
    const channelId = trimmedString(config.channelId) ?? trimmedString(config.targetChannelId);
    if (!channelId) return { ok: false, detail: 'missing_channel_id' };
    const content = alertContent(context, maxMessageLength);
    if (!content) return { ok: false, detail: 'empty_message' };
    const sent = await gateway.sendChannelAlert({ guildId: context.event.guildId, channelId, content });
    return {
      ok: true,
      detail: 'channel_alert_sent',
      metadata: { guildId: context.event.guildId, channelId, ...(sent.messageId ? { messageId: sent.messageId } : {}) },
    };
  };

  const alert_dm: AutomationActionHandler = async (context) => {
    if (!gateway) return { ok: false, detail: 'discord_unavailable' };
    const userId = targetUserId(context);
    if (!userId) return { ok: false, detail: 'missing_user_id' };
    const content = alertContent(context, maxMessageLength);
    if (!content) return { ok: false, detail: 'empty_message' };
    const sent = await gateway.sendDirectAlert({ guildId: context.event.guildId, userId, content });
    return {
      ok: true,
      detail: 'dm_alert_sent',
      metadata: { guildId: context.event.guildId, userId, ...(sent.messageId ? { messageId: sent.messageId } : {}) },
    };
  };

  const assign_role: AutomationActionHandler = async (context) => {
    if (!gateway) return { ok: false, detail: 'discord_unavailable' };
    const config = context.action.config;
    const roleId = trimmedString(config.roleId) ?? trimmedString(config.targetRoleId);
    if (!roleId) return { ok: false, detail: 'missing_role_id' };
    const userId = targetUserId(context);
    if (!userId) return { ok: false, detail: 'missing_user_id' };
    const result = await gateway.assignRole({ guildId: context.event.guildId, userId, roleId });
    if (!result.ok) {
      return {
        ok: false,
        detail: result.reason ?? 'role_assignment_refused',
        metadata: { guildId: context.event.guildId, userId, roleId, ...(result.reason ? { reason: result.reason } : {}) },
      };
    }
    return {
      ok: true,
      detail: result.alreadyAssigned ? 'role_already_assigned' : 'role_assigned',
      metadata: {
        guildId: context.event.guildId,
        userId,
        roleId,
        alreadyAssigned: Boolean(result.alreadyAssigned),
        ...(result.roleName ? { roleName: result.roleName } : {}),
      },
    };
  };

  const audit_log: AutomationActionHandler = async (context) => {
    if (!auditWriter) return { ok: false, detail: 'audit_unavailable' };
    const config = context.action.config;
    const auditAction = trimmedString(config.action) ?? 'automation.audit';
    if (!AUDIT_ACTION_PATTERN.test(auditAction)) return { ok: false, detail: 'invalid_audit_action' };
    const target = trimmedString(config.target) ?? context.event.guildId;
    const note = trimmedString(config.note) ?? trimmedString(config.message);
    const details = sanitizeAutomationMetadata({
      automationId: context.automation.id,
      automationName: context.automation.name,
      eventId: context.event.id,
      eventType: context.event.type,
      guildId: context.event.guildId,
      triggerActorId: context.event.actorId,
      actionId: context.action.id,
      idempotencyKey: context.idempotencyKey,
      ...(note ? { note } : {}),
    }) as Record<string, unknown>;
    await auditWriter.write({
      actorId: 'automation:' + context.automation.id,
      action: auditAction,
      target: redactAutomationText(target),
      details,
    });
    return { ok: true, detail: 'audit_logged', metadata: { auditAction, target: redactAutomationText(target) } };
  };

  return { log, alert_channel, alert_dm, assign_role, audit_log };
}

interface AuditPrismaLike {
  auditLog: {
    create(args: { data: { actorId: string; action: string; target: string | null; details: Record<string, unknown> } }): Promise<unknown>;
  };
}

/** Écrit les actions audit_log dans la table Prisma audit_logs (details assainis). */
export function createPrismaAutomationAuditWriter(db: AuditPrismaLike = databasePrisma as unknown as AuditPrismaLike): AutomationAuditWriter {
  return {
    async write(record: AutomationAuditRecord): Promise<void> {
      const details = sanitizeAutomationMetadata(record.details) as Record<string, unknown>;
      await db.auditLog.create({
        data: {
          actorId: record.actorId,
          action: record.action,
          target: record.target ? redactAutomationText(record.target) : null,
          details,
        },
      });
    },
  };
}
