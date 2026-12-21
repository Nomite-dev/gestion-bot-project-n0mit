import { prisma } from '@nomite/database';
import type { LifecycleStatus } from '@nomite/core';
import { normalizeVotes } from './participation';

export interface PollRow {
  id: string;
  botId: string;
  guildId: string;
  channelId: string;
  messageId: string;
  question: string;
  options: string[];
  authorId: string;
  status: LifecycleStatus;
  startsAt: Date | null;
  endsAt: Date;
  endedAt: Date | null;
  cancelledAt: Date | null;
  lastError: string | null;
  votes?: Record<string, number>;
}

export interface CreatePollInput {
  id: string;
  botId: string;
  guildId: string;
  channelId: string;
  messageId: string;
  question: string;
  options: string[];
  authorId: string;
  endsAt: Date;
  startsAt?: Date;
}

export async function createPollRow(input: CreatePollInput): Promise<void> {
  await prisma.pollRecord.upsert({
    where: { id: input.id },
    update: { status: 'active', endsAt: input.endsAt, options: input.options, endedAt: null, cancelledAt: null, lastError: null },
    create: {
      id: input.id,
      botId: input.botId,
      guildId: input.guildId,
      channelId: input.channelId,
      messageId: input.messageId,
      question: input.question,
      options: input.options,
      authorId: input.authorId,
      votes: {},
      status: 'active',
      startsAt: input.startsAt ?? new Date(),
      endsAt: input.endsAt,
    },
  });
}

export async function listRecoverablePolls(botId: string): Promise<PollRow[]> {
  const rows = await prisma.pollRecord.findMany({ where: { botId, status: { in: ['scheduled', 'active'] } }, orderBy: { endsAt: 'asc' } });
  return rows.map((r) => ({
    id: r.id,
    botId: r.botId,
    guildId: r.guildId,
    channelId: r.channelId,
    messageId: r.messageId,
    question: r.question,
    options: Array.isArray(r.options) ? (r.options as unknown[]).map(String) : [],
    authorId: r.authorId,
    status: (r.status as LifecycleStatus) ?? 'active',
    startsAt: r.startsAt,
    endsAt: r.endsAt,
    endedAt: r.endedAt,
    cancelledAt: r.cancelledAt,
    lastError: r.lastError,
    votes: normalizeVotes((r as any).votes),
  }));
}

export async function getPollRow(id: string): Promise<PollRow | null> {
  const r = await prisma.pollRecord.findUnique({ where: { id } }).catch(() => null);
  if (!r) return null;
  return {
    id: r.id, botId: r.botId, guildId: r.guildId, channelId: r.channelId, messageId: r.messageId, question: r.question,
    options: Array.isArray(r.options) ? (r.options as unknown[]).map(String) : [], authorId: r.authorId,
    status: (r.status as LifecycleStatus) ?? 'active', startsAt: r.startsAt, endsAt: r.endsAt, endedAt: r.endedAt,
    cancelledAt: r.cancelledAt, lastError: r.lastError, votes: normalizeVotes((r as any).votes),
  };
}

export async function savePollVote(id: string, userId: string, optionIndex: number): Promise<Record<string, number> | null> {
  const row = await getPollRow(id);
  if (!row) return null;
  const votes = { ...normalizeVotes(row.votes), [userId]: optionIndex };
  await prisma.pollRecord.update({ where: { id }, data: { votes } });
  return votes;
}

export async function updatePollStatus(id: string, status: LifecycleStatus, extra: { lastError?: string | null } = {}): Promise<void> {
  const now = new Date();
  await prisma.pollRecord.update({
    where: { id },
    data: {
      status,
      endedAt: status === 'ended' ? now : null,
      cancelledAt: status === 'cancelled' ? now : null,
      ...(extra.lastError !== undefined ? { lastError: extra.lastError } : {}),
    },
  });
}
