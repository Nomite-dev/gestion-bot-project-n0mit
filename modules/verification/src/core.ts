/** Socle pur de vérification à l'arrivée : bouton persistant et rôle temporaire. */
export const VERIFICATION_COMMAND_NAME = 'verification-arrivee';
export const VERIFICATION_MODES = ['button', 'temp_role'] as const;
export type ArrivalMode = (typeof VERIFICATION_MODES)[number];
export const ARRIVAL_STATUSES = ['PENDING', 'VERIFIED', 'EXPIRED', 'KICKED'] as const;
export type ArrivalStatus = (typeof ARRIVAL_STATUSES)[number];

export const VERIFICATION_TIMEOUT_MIN = 5;
export const VERIFICATION_TIMEOUT_MAX = 10080;
export const VERIFICATION_TIMEOUT_DEFAULT = 60;
export const VERIFICATION_BUTTON_PREFIX = 'verify:arrival:';

export interface ArrivalVerificationSettings {
  enabled: boolean;
  mode: ArrivalMode;
  channelId: string | null;
  tempRoleId: string | null;
  verifiedRoleId: string | null;
  timeoutMinutes: number;
  kickOnTimeout: boolean;
}

export interface ArrivalVerificationRow {
  id: string;
  botId: string;
  guildId: string;
  userId: string;
  mode: string;
  status: string;
  channelId: string | null;
  messageId: string | null;
  tempRoleId: string | null;
  verifiedRoleId: string | null;
  kickOnTimeout: boolean;
  expiresAt: Date;
  verifiedAt: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface ArrivalVerificationDb {
  arrivalVerification: {
    upsert(args: any): Promise<ArrivalVerificationRow>;
    findUnique(args: any): Promise<ArrivalVerificationRow | null>;
    findMany(args: any): Promise<ArrivalVerificationRow[]>;
    update(args: any): Promise<ArrivalVerificationRow>;
  };
}

export function clampVerificationTimeoutMinutes(value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : VERIFICATION_TIMEOUT_DEFAULT;
  return Math.max(VERIFICATION_TIMEOUT_MIN, Math.min(VERIFICATION_TIMEOUT_MAX, n));
}

export function buildArrivalCustomId(verificationId: string): string {
  return VERIFICATION_BUTTON_PREFIX + verificationId;
}

export function parseArrivalCustomId(customId: string): string | null {
  if (!customId.startsWith(VERIFICATION_BUTTON_PREFIX)) return null;
  const id = customId.slice(VERIFICATION_BUTTON_PREFIX.length).trim();
  return id.length > 0 ? id : null;
}

export function arrivalExpiresAt(now: number, timeoutMinutes: unknown): Date {
  return new Date(now + clampVerificationTimeoutMinutes(timeoutMinutes) * 60_000);
}

export async function createArrivalVerification(input: {
  db: ArrivalVerificationDb;
  botId: string;
  guildId: string;
  userId: string;
  settings: ArrivalVerificationSettings;
  now?: number;
}): Promise<ArrivalVerificationRow> {
  const now = input.now ?? Date.now();
  const settings = input.settings;
  const expiresAt = arrivalExpiresAt(now, settings.timeoutMinutes);
  const where = { botId_guildId_userId: { botId: input.botId, guildId: input.guildId, userId: input.userId } };
  const data = {
    mode: settings.mode,
    status: 'PENDING' as ArrivalStatus,
    channelId: settings.channelId,
    messageId: null,
    tempRoleId: settings.tempRoleId,
    verifiedRoleId: settings.verifiedRoleId,
    kickOnTimeout: settings.kickOnTimeout,
    expiresAt,
    verifiedAt: null,
  };
  return input.db.arrivalVerification.upsert({
    where,
    update: data,
    create: { botId: input.botId, guildId: input.guildId, userId: input.userId, ...data },
  });
}

export type ArrivalVerifyCode = 'ok' | 'not_found' | 'not_owner' | 'already_processed' | 'expired' | 'effect_failed';

export interface ArrivalVerifyEffects {
  removeTempRole?: (roleId: string) => Promise<unknown> | unknown;
  addVerifiedRole?: (roleId: string) => Promise<unknown> | unknown;
  kickMember?: () => Promise<unknown> | unknown;
}

export async function verifyArrival(input: {
  db: ArrivalVerificationDb;
  verificationId: string;
  userId: string;
  effects?: ArrivalVerifyEffects;
  now?: number;
}): Promise<{ ok: boolean; code: ArrivalVerifyCode; verification?: ArrivalVerificationRow }> {
  const now = input.now ?? Date.now();
  const row = await input.db.arrivalVerification.findUnique({ where: { id: input.verificationId } });
  if (!row) return { ok: false, code: 'not_found' };
  if (row.userId !== input.userId) return { ok: false, code: 'not_owner' };
  if (row.status !== 'PENDING') return { ok: false, code: 'already_processed', verification: row };
  if (row.expiresAt.getTime() <= now) {
    try {
      if (row.tempRoleId && input.effects?.removeTempRole) await input.effects.removeTempRole(row.tempRoleId);
      if (row.kickOnTimeout && input.effects?.kickMember) await input.effects.kickMember();
    } catch { /* l'expiration reste enregistrée, le balayage reprendra le rôle restant */ }
    const status: ArrivalStatus = row.kickOnTimeout ? 'KICKED' : 'EXPIRED';
    const expired = await input.db.arrivalVerification.update({ where: { id: row.id }, data: { status } });
    return { ok: false, code: 'expired', verification: expired };
  }
  try {
    if (row.tempRoleId && input.effects?.removeTempRole) await input.effects.removeTempRole(row.tempRoleId);
    if (row.verifiedRoleId && input.effects?.addVerifiedRole) await input.effects.addVerifiedRole(row.verifiedRoleId);
  } catch {
    return { ok: false, code: 'effect_failed', verification: row };
  }
  const verified = await input.db.arrivalVerification.update({
    where: { id: row.id },
    data: { status: 'VERIFIED', verifiedAt: new Date(now) },
  });
  return { ok: true, code: 'ok', verification: verified };
}

export interface ArrivalGuildMemberLike {
  roles: { remove(roleId: string, reason?: string): Promise<unknown> };
  kick(reason?: string): Promise<unknown>;
}

export interface ArrivalGuildLike {
  members: { fetch(userId: string): Promise<ArrivalGuildMemberLike | null> };
}

export interface ArrivalSweepResult {
  expired: number;
  kicked: number;
  deferred: number;
  failed: number;
}

/** Rattrapage périodique idempotent des vérifications expirées : retire le rôle temporaire et applique l'expulsion si demandée. */
export async function sweepArrivalVerifications(input: {
  db: ArrivalVerificationDb;
  guilds: { cache: { get(guildId: string): ArrivalGuildLike | undefined } };
  botId: string;
  now?: number;
  limit?: number;
}): Promise<ArrivalSweepResult> {
  const now = input.now ?? Date.now();
  const limit = Math.max(1, Math.min(500, Math.trunc(input.limit ?? 200)));
  const rows = await input.db.arrivalVerification.findMany({
    where: { botId: input.botId, status: 'PENDING', expiresAt: { lte: new Date(now) } },
    orderBy: { expiresAt: 'asc' },
    take: limit,
  });
  const result: ArrivalSweepResult = { expired: 0, kicked: 0, deferred: 0, failed: 0 };
  for (const row of rows) {
    const guild = input.guilds.cache.get(row.guildId);
    if (!guild) {
      result.deferred += 1;
      continue;
    }
    let member: ArrivalGuildMemberLike | null = null;
    try {
      member = await guild.members.fetch(row.userId);
    } catch {
      member = null;
    }
    if (!member) {
      await input.db.arrivalVerification.update({ where: { id: row.id }, data: { status: 'EXPIRED' } }).catch(() => null);
      result.expired += 1;
      continue;
    }
    try {
      if (row.tempRoleId) await member.roles.remove(row.tempRoleId, 'Vérification à l’arrivée expirée');
      if (row.kickOnTimeout) await member.kick('Vérification à l’arrivée expirée');
      const status: ArrivalStatus = row.kickOnTimeout ? 'KICKED' : 'EXPIRED';
      await input.db.arrivalVerification.update({ where: { id: row.id }, data: { status } });
      if (row.kickOnTimeout) result.kicked += 1;
      else result.expired += 1;
    } catch {
      result.failed += 1;
    }
  }
  return result;
}
