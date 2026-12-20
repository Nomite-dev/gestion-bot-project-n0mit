import { prisma } from '@nomite/database';
import type { LifecycleStatus } from '@nomite/core';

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

export async function updateGiveawayLastError(id: string, lastError: string): Promise<void> {
  await prisma.giveaway.update({ where: { id }, data: { status: 'ended', ended: true, endedAt: new Date(), lastError } }).catch(() => {});
}
