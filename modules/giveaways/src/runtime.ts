import type { ModuleContext } from '@nomite/sdk';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type TextChannel } from 'discord.js';
import { chooseWinners } from './helpers';
import { giveawayRerollId, normalizeEntries } from './participation';
import { giveawayTimerDelay, recoverGiveaways } from './recovery';
import { listRecoverableGiveaways, setGiveawayWinners, updateGiveawayLastError, updateGiveawayStatus, type GiveawayRow } from './store';
import { buildShardPlan, filterOwnedGuildItems, shardOwnershipForGuild, type ShardPlan } from '../../../apps/bot/src/sharding';

const timers = new Map<string, ReturnType<typeof setTimeout>>();

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

async function closeGiveaway(row: GiveawayRow, ctx: ModuleContext): Promise<void> {
  const guild = await ctx.client.guilds.fetch(row.guildId).catch(() => null);
  if (!guild) throw new Error('Serveur introuvable');
  const rawChannel = guild.channels.cache.get(row.channelId) ?? (await guild.channels.fetch(row.channelId).catch(() => null));
  if (!rawChannel || !('messages' in rawChannel) || !('send' in rawChannel)) throw new Error('Salon introuvable');
  const channel = rawChannel as TextChannel;
  const message = row.messageId ? await channel.messages.fetch(row.messageId).catch(() => null) : null;
  if (!message) throw new Error('Message du tirage introuvable');
  let entrants = normalizeEntries(row.entries);
  if (!entrants.length) {
    const reaction = message.reactions.cache.get('🎉') ?? message.reactions.cache.first();
    const users = reaction ? await reaction.users.fetch().catch(() => null) : null;
    entrants = users ? [...users.values()].filter((u) => !u.bot).map((u) => u.id) : [];
  }
  const winners = chooseWinners(entrants, row.winners ?? 1);
  await setGiveawayWinners(row.id, winners);
  const reroll = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(giveawayRerollId(row.id)).setLabel('Re-tirer les gagnants').setStyle(ButtonStyle.Secondary),
  );
  if (winners.length) {
    await channel.send({ content: '🎉 Tirage terminé — **' + (row.prize || 'lot') + '** : ' + winners.map((id) => '<@' + id + '>').join(', ') + '.', components: [reroll] });
  } else {
    await channel.send({ content: 'Tirage terminé sans participant pour **' + (row.prize || 'lot') + '**.' });
  }
}

export function scheduleGiveawayCheck(ctx: ModuleContext, row: GiveawayRow, plan: ShardPlan = buildShardPlan()): void {
  const previous = timers.get(row.id);
  if (previous) clearTimeout(previous);
  timers.delete(row.id);
  if (!shardOwnershipForGuild(row.guildId, plan).owned) return;
  const delay = giveawayTimerDelay(row, Date.now());
  if (delay === null) return;
  if (delay > 2_147_000_000) return;
  timers.set(row.id, setTimeout(() => {
    timers.delete(row.id);
    void recoverGuildGiveaways(ctx, row.botId, plan).catch((err) => ctx.logger.warn('Reprise giveaway différée impossible', { error: errorText(err) }));
  }, delay + 50));
}

export async function recoverGuildGiveaways(ctx: ModuleContext, botId: string, plan: ShardPlan = buildShardPlan()) {
  const rawRows = await listRecoverableGiveaways(botId).catch((err) => {
    ctx.logger.warn('Lecture des tirages persistants impossible', { error: errorText(err) });
    return [] as GiveawayRow[];
  });
  const rows = filterOwnedGuildItems(rawRows, plan, (row) => row.guildId);
  const report = await recoverGiveaways(rows, Date.now(), {
    activate: async (row) => {
      await updateGiveawayStatus(row.id, 'active');
    },
    close: async (row) => {
      try {
        await closeGiveaway(row, ctx);
      } catch (err) {
        await updateGiveawayLastError(row.id, errorText(err));
        throw err;
      }
    },
    onError: (row, phase, err) => {
      ctx.logger.warn('Erreur Discord pendant la reprise du tirage', { id: row.id, phase, error: errorText(err) });
    },
  });
  for (const row of rows) scheduleGiveawayCheck(ctx, { ...row, status: row.status === 'active' && Date.now() >= row.endsAt.getTime() ? 'ended' : row.status }, plan);
  return report;
}
