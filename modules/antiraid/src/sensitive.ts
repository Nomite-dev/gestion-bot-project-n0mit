/** Garde ciblée AntiRaid : webhooks, rôles/salons sensibles et retrait des rôles dangereux. */

export const PERMISSION_NAME_BITS: Record<string, bigint> = {
  KickMembers: 1n << 1n,
  BanMembers: 1n << 2n,
  Administrator: 1n << 3n,
  ManageChannels: 1n << 4n,
  ManageGuild: 1n << 5n,
  ManageRoles: 1n << 28n,
  ManageWebhooks: 1n << 29n,
};

export const DANGEROUS_PERMISSION_MASK =
  PERMISSION_NAME_BITS.KickMembers! |
  PERMISSION_NAME_BITS.BanMembers! |
  PERMISSION_NAME_BITS.Administrator! |
  PERMISSION_NAME_BITS.ManageChannels! |
  PERMISSION_NAME_BITS.ManageGuild! |
  PERMISSION_NAME_BITS.ManageRoles! |
  PERMISSION_NAME_BITS.ManageWebhooks!;

export function permissionBits(value: unknown): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? BigInt(Math.trunc(value)) : 0n;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return 0n;
    if (/^[0-9]+$/.test(trimmed)) return BigInt(trimmed);
    return trimmed.split(/[,\s]+/).reduce((acc, name) => acc | (PERMISSION_NAME_BITS[name] ?? 0n), 0n);
  }
  if (Array.isArray(value)) return value.reduce((acc, item) => acc | permissionBits(item), 0n);
  return 0n;
}

export function hasDangerousPermissions(value: unknown): boolean {
  return (permissionBits(value) & DANGEROUS_PERMISSION_MASK) !== 0n;
}

export interface SensitiveAuditChange {
  key: string;
  old_value?: unknown;
  new_value?: unknown;
}

export type SensitiveAuditAction = 'webhook_create' | 'webhook_update' | 'role_create' | 'role_update' | 'channel_update';

export interface SensitiveVerdict {
  sensitive: boolean;
  kind?: SensitiveAuditAction;
  reason: string;
}

function roleGainsDangerousPermission(changes: readonly SensitiveAuditChange[]): boolean {
  for (const change of changes) {
    if (change.key !== 'permissions') continue;
    const oldBits = permissionBits(change.old_value);
    const newBits = permissionBits(change.new_value);
    const added = newBits & ~oldBits;
    if ((added & DANGEROUS_PERMISSION_MASK) !== 0n) return true;
  }
  return false;
}

interface OverwriteLike {
  id?: unknown;
  type?: unknown;
  allow?: unknown;
}

function overwriteAllows(value: unknown): Map<string, bigint> {
  const map = new Map<string, bigint>();
  if (!Array.isArray(value)) return map;
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const overwrite = item as OverwriteLike;
    const key = String(overwrite.id ?? '') + ':' + String(overwrite.type ?? '');
    map.set(key, permissionBits(overwrite.allow));
  }
  return map;
}

function channelGainsDangerousOverwrite(changes: readonly SensitiveAuditChange[]): boolean {
  for (const change of changes) {
    if (change.key !== 'permission_overwrites' && change.key !== 'permissionOverwrites') continue;
    const before = overwriteAllows(change.old_value);
    const after = overwriteAllows(change.new_value);
    for (const [key, allow] of after) {
      const oldAllow = before.get(key) ?? 0n;
      const added = allow & ~oldAllow;
      if ((added & DANGEROUS_PERMISSION_MASK) !== 0n) return true;
    }
  }
  return false;
}

export function classifySensitiveAudit(action: SensitiveAuditAction, changes: readonly SensitiveAuditChange[] = []): SensitiveVerdict {
  if (action === 'webhook_create') return { sensitive: true, kind: action, reason: 'Création de webhook' };
  if (action === 'webhook_update') return { sensitive: true, kind: action, reason: 'Modification de webhook' };
  if (action === 'role_create' || action === 'role_update') {
    if (roleGainsDangerousPermission(changes)) {
      return { sensitive: true, kind: action, reason: 'Ajout de permission dangereuse sur un rôle' };
    }
    return { sensitive: false, kind: action, reason: 'Modification de rôle sans permission dangereuse' };
  }
  if (action === 'channel_update') {
    if (channelGainsDangerousOverwrite(changes)) {
      return { sensitive: true, kind: action, reason: 'Overwrite de salon avec permission dangereuse' };
    }
    return { sensitive: false, kind: action, reason: 'Modification de salon sans permission dangereuse' };
  }
  return { sensitive: false, reason: 'Événement non surveillé' };
}

export interface GuardRole {
  id: string;
  permissions: unknown;
  managed?: boolean;
  position?: number;
}

/** Choisit les rôles dangereux retirables : liste configurée sinon détection automatique par permissions. */
export function selectDangerousRoles(roles: readonly GuardRole[], opts: { configuredRoleIds?: readonly string[]; maxPosition?: number } = {}): string[] {
  const configured = new Set(opts.configuredRoleIds ?? []);
  return roles
    .filter((role) => {
      if (role.managed) return false;
      if (opts.maxPosition !== undefined && (role.position ?? 0) >= opts.maxPosition) return false;
      if (configured.size > 0) return configured.has(role.id);
      return hasDangerousPermissions(role.permissions);
    })
    .map((role) => role.id);
}

export function sensitiveActionLabel(action: SensitiveAuditAction): string {
  switch (action) {
    case 'webhook_create': return 'création de webhook';
    case 'webhook_update': return 'modification de webhook';
    case 'role_create': return 'création de rôle dangereux';
    case 'role_update': return 'modification sensible de rôle';
    case 'channel_update': return 'modification sensible de salon';
  }
}
