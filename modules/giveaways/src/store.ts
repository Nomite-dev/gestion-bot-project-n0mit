import { prisma } from '@nomite/database';
import type { LifecycleStatus } from '@nomite/core';
import { addEntry, normalizeEntries, normalizeWinnerIds, pickPersistedWinners } from './participation';

export interface GiveawayRow {
  id: string;
  botId: string;
  guildId: string;
  channelId: string;
  messageId: string | null;
  prize: string;
  hostId: string;
  winners: number;
  status: LifecycleStatus;
  startsAt: Date | null;
  endsAt: Date;
  ended: boolean;
  lastError: string | null;
  entries?: string[];
  winnerIds?: string[];
  rerollCount?: number;
}

export interface CreateGiveawayInput {
  id: string;
  botId: string;
  guildId: string;
  channelId: string;
  messageId: string;
  prize: string;
  hostId: string;
  winners: number;
  endsAt: Date;
  startsAt?: Date;
  idempotencyKey: string;
}

export async function createGiveawayRow(input: CreateGiveawayInput): Promise<void> {
  const now = new Date();
  await prisma.giveaway.upsert({
    where: { id: input.id },
    update: {
      status: 'active',
      ended: false,
      endedAt: null,
      cancelledAt: null,
      lastError: null,
      endsAt: input.endsAt,
      winners: input.winners,
      rerollCount: 0,
    },
    create: {
      id: input.id,
      botId: input.botId,
      guildId: input.guildId,
      channelId: input.channelId,
      messageId: input.messageId,
      prize: input.prize,
      hostId: input.hostId,
      winners: input.winners,
      endsAt: input.endsAt,
      startsAt: input.startsAt ?? now,
      status: 'active',
      entries: [],
      winnerIds: [],
      idempotencyKey: input.idempotencyKey,
    },
  });
}

export async function listRecoverableGiveaways(botId: string): Promise<GiveawayRow[]> {
  const rows = await prisma.giveaway.findMany({
    where: { botId, status: { in: ['scheduled', 'active'] } },
    orderBy: { endsAt: 'asc' },
  });
  return rows.map((r) => ({
    id: r.id,
    botId: r.botId,
    guildId: r.guildId,
    channelId: r.channelId,
    messageId: r.messageId,
    prize: r.prize,
    hostId: r.hostId,
    winners: r.winners,
    status: (r.status as LifecycleStatus) ?? 'active',
    startsAt: r.startsAt,
    endsAt: r.endsAt,
    ended: r.ended,
    lastError: r.lastError,
    entries: normalizeEntries((r as any).entries),
    winnerIds: normalizeWinnerIds((r as any).winnerIds),
    rerollCount: Number((r as any).rerollCount ?? 0),
  }));
}

export async function updateGiveawayStatus(id: string, status: LifecycleStatus, extra: { lastError?: string | null } = {}): Promise<void> {
  const now = new Date();
  await prisma.giveaway.update({
    where: { id },
    data: {
      status,
      ended: status === 'ended',
      endedAt: status === 'ended' ? now : null,
      cancelledAt: status === 'cancelled' ? now : null,
      ...(extra.lastError !== undefined ? { lastError: extra.lastError } : {}),
    },
  });
}

export async function getGiveawayRow(id: string): Promise<GiveawayRow | null> {
  const r = await prisma.giveaway.findUnique({ where: { id } }).catch(() => null);
  if (!r) return null;
  return {
    id: r.id, botId: r.botId, guildId: r.guildId, channelId: r.channelId, messageId: r.messageId, prize: r.prize, hostId: r.hostId,
    winners: r.winners, status: (r.status as LifecycleStatus) ?? 'active', startsAt: r.startsAt, endsAt: r.endsAt, ended: r.ended,
    lastError: r.lastError, entries: normalizeEntries((r as any).entries), winnerIds: normalizeWinnerIds((r as any).winnerIds), rerollCount: Number((r as any).rerollCount ?? 0),
  };
}

export async function addGiveawayEntry(id: string, userId: string): Promise<{ added: boolean; entries: string[]; row: GiveawayRow | null }> {
  const row = await getGiveawayRow(id);
  if (!row) return { added: false, entries: [], row: null };
  const result = addEntry(row.entries ?? [], userId);
  if (result.added) await prisma.giveaway.update({ where: { id }, data: { entries: result.entries } });
  return { ...result, row };
}

export async function setGiveawayWinners(id: string, winnerIds: string[]): Promise<void> {
  await prisma.giveaway.update({
    where: { id },
    data: { winnerIds, status: 'ended', ended: true, endedAt: new Date(), lastError: null },
  });
}

export async function rerollGiveawayWinners(id: string, count: number, rng: () => number = Math.random): Promise<{ winners: string[]; entries: string[] } | null> {
  const row = await getGiveawayRow(id);
  if (!row) return null;
  const entries = normalizeEntries(row.entries);
  const winners = pickPersistedWinners(entries, count, rng);
  await prisma.giveaway.update({ where: { id }, data: { winnerIds: winners, rerollCount: { increment: 1 }, lastError: null } });
  return { winners, entries };
}

export async function updateGiveawayLastError(id: string, lastError: string): Promise<void> {
  await prisma.giveaway.update({ where: { id }, data: { status: 'ended', ended: true, endedAt: new Date(), lastError } }).catch(() => {});
}
