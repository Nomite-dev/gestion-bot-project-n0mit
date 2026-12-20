export interface XpRules {
  amountPerMessage: number;
  cooldownMs: number;
  dailyCap: number;
  minLength: number;
}

export const DEFAULT_XP_RULES: XpRules = {
  amountPerMessage: 15,
  cooldownMs: 60_000,
  dailyCap: 300,
  minLength: 3,
};

export interface XpGrantInput {
  botId: string;
  guildId: string;
  userId: string;
  messageId: string;
  content: string;
  isBot?: boolean;
  isCommand?: boolean;
}

export interface XpGrantContext {
  now: Date;
  lastGrantAt: Date | null;
  dailyXp: number;
  alreadyGranted: boolean;
  rules?: Partial<XpRules>;
}

export type XpGrantReason = 'duplicate' | 'bot' | 'command' | 'too_short' | 'cooldown' | 'daily_cap';

export interface XpGrantRecord {
  botId: string;
  guildId: string;
  userId: string;
  messageId: string;
  amount: number;
  dayKey: string;
  idempotencyKey: string;
  createdAt: Date;
}

export type XpGrantPlan =
  | { allowed: true; reason: null; amount: number; dayKey: string; idempotencyKey: string; record: XpGrantRecord }
  | { allowed: false; reason: XpGrantReason; amount: 0; dayKey: string; idempotencyKey: string; record: null };

export interface LevelRewardMapping {
  level: number;
  roleId: string;
}

export interface EligibleReward extends LevelRewardMapping {
  idempotencyKey: string;
}

export function xpGrantIdempotencyKey(input: Pick<XpGrantInput, 'botId' | 'guildId' | 'userId' | 'messageId'>): string {
  return [input.botId, input.guildId, input.userId, input.messageId].map((v) => String(v).trim()).join(':');
}

export function rewardGrantIdempotencyKey(input: { botId: string; guildId: string; userId: string; level: number; roleId: string }): string {
  return [input.botId, input.guildId, input.userId, 'level', input.level, 'role', input.roleId].map((v) => String(v).trim()).join(':');
}

export function dayKeyFor(date: Date): string {
  const ms = date instanceof Date ? date.getTime() : NaN;
  return new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString().slice(0, 10);
}

export function planXpGrant(input: XpGrantInput, context: XpGrantContext): XpGrantPlan {
  const rules: XpRules = { ...DEFAULT_XP_RULES, ...(context.rules ?? {}) };
  const nowMs = context.now instanceof Date && Number.isFinite(context.now.getTime()) ? context.now.getTime() : Date.now();
  const now = new Date(nowMs);
  const dayKey = dayKeyFor(now);
  const idempotencyKey = xpGrantIdempotencyKey(input);
  const deny = (reason: XpGrantReason): XpGrantPlan => ({ allowed: false, reason, amount: 0, dayKey, idempotencyKey, record: null });

  if (context.alreadyGranted) return deny('duplicate');
  if (input.isBot) return deny('bot');
  if (input.isCommand) return deny('command');
  if (String(input.content ?? '').trim().length < Math.max(1, Math.floor(rules.minLength))) return deny('too_short');

  if (context.lastGrantAt && Number.isFinite(context.lastGrantAt.getTime())) {
    const elapsed = nowMs - context.lastGrantAt.getTime();
    if (elapsed >= 0 && elapsed < Math.max(0, rules.cooldownMs)) return deny('cooldown');
  }

  const base = Math.max(0, Math.floor(rules.amountPerMessage));
  const alreadyToday = Math.max(0, Math.floor(context.dailyXp));
  const remaining = Math.max(0, Math.floor(rules.dailyCap) - alreadyToday);
  if (base <= 0 || remaining <= 0) return deny('daily_cap');
  const amount = Math.min(base, remaining);
  const record: XpGrantRecord = {
    botId: input.botId,
    guildId: input.guildId,
    userId: input.userId,
    messageId: input.messageId,
    amount,
    dayKey,
    idempotencyKey,
    createdAt: now,
  };
  return { allowed: true, reason: null, amount, dayKey, idempotencyKey, record };
}

export function eligibleRewardsForLevel(level: number, mappings: readonly LevelRewardMapping[], scope: { botId: string; guildId: string; userId: string }): EligibleReward[] {
  const cleanLevel = Math.max(1, Math.floor(Number.isFinite(level) ? level : 1));
  const seen = new Set<string>();
  const out: EligibleReward[] = [];
  for (const mapping of mappings ?? []) {
    const threshold = Math.floor(Number(mapping?.level));
    const roleId = String(mapping?.roleId ?? '').trim();
    if (!roleId || !Number.isFinite(threshold) || threshold < 2 || threshold > cleanLevel) continue;
    const key = rewardGrantIdempotencyKey({ ...scope, level: threshold, roleId });
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ level: threshold, roleId, idempotencyKey: key });
  }
  return out.sort((a, b) => a.level - b.level || a.roleId.localeCompare(b.roleId));
}
