import { readTempRoles, writeTempRoles, type TempRole } from './temproles';
import type { ShardIsolationGuard } from './sharding';

export interface TempRoleGuildLike {
  roles: { cache: { get(roleId: string): unknown } };
  members: { fetch(userId: string): Promise<{ roles: { remove(role: unknown, reason?: string): Promise<unknown> } } | null> };
}

export interface SweepTempRolesDeps {
  botId: string;
  now?: number;
  guilds: { cache: { get(guildId: string): TempRoleGuildLike | undefined } };
  read?: (botId: string) => Promise<TempRole[]>;
  write?: (botId: string, items: TempRole[]) => Promise<void>;
  guard?: ShardIsolationGuard;
}

export interface SweepTempRolesResult {
  removed: number;
  kept: number;
  deferred: number;
  failed: number;
}

/**
 * Retire les rôles temporaires échus, y compris ceux expirés pendant un arrêt du bot.
 * Les entrées d'un serveur pas encore en cache ou dont le retrait échoue sont conservées
 * dans le registre persistant pour être retentées au prochain passage.
 */
export async function sweepExpiredTempRoles(deps: SweepTempRolesDeps): Promise<SweepTempRolesResult> {
  const now = deps.now ?? Date.now();
  const read = deps.read ?? readTempRoles;
  const write = deps.write ?? writeTempRoles;
  const result: SweepTempRolesResult = { removed: 0, kept: 0, deferred: 0, failed: 0 };
  const items = await read(deps.botId);
  if (!items.length) return result;
  const keep: TempRole[] = [];
  let changed = false;
  for (const item of items) {
    if (deps.guard && !deps.guard.shouldHandleGuild(item.guildId)) { keep.push(item); continue; }
    if (item.expiresAt > now) { keep.push(item); continue; }
    changed = true;
    const guild = deps.guilds.cache.get(item.guildId);
    if (!guild) { keep.push(item); result.deferred += 1; continue; }
    const role = guild.roles.cache.get(item.roleId);
    if (!role) continue;
    const member = await guild.members.fetch(item.userId).catch(() => null);
    if (!member) continue;
    try {
      await member.roles.remove(role, item.reason || 'Rôle temporaire expiré');
      result.removed += 1;
    } catch {
      keep.push(item);
      result.failed += 1;
    }
  }
  result.kept = keep.length;
  if (changed) await write(deps.botId, keep);
  return result;
}
