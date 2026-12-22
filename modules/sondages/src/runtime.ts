import type { ModuleContext } from '@nomite/sdk';
import { runLifecycleRecovery } from '@nomite/core';
import { listRecoverablePolls, updatePollStatus, type PollRow } from './store';
import { buildShardPlan, filterOwnedGuildItems, type ShardPlan } from '../../../apps/bot/src/sharding';

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

export async function recoverPolls(ctx: ModuleContext, botId: string, plan: ShardPlan = buildShardPlan()) {
  const rawRows = await listRecoverablePolls(botId).catch((err) => {
    ctx.logger.warn('Lecture des sondages persistants impossible', { error: errorText(err) });
    return [] as PollRow[];
  });
  const rows = filterOwnedGuildItems(rawRows, plan, (row) => row.guildId);
  return runLifecycleRecovery(rows, Date.now(), {
    activate: async (row) => { await updatePollStatus(row.id, 'active'); },
    close: async (row) => {
      try {
        const raw = await ctx.client.channels.fetch(row.channelId).catch(() => null);
        if (!raw || !raw.isTextBased() || !('messages' in raw)) throw new Error('Salon du sondage introuvable');
        const message = await raw.messages.fetch(row.messageId).catch(() => null);
        if (!message) throw new Error('Message du sondage introuvable');
        await updatePollStatus(row.id, 'ended');
      } catch (err) {
        await updatePollStatus(row.id, 'ended', { lastError: errorText(err) });
        throw err;
      }
    },
    onError: (row, phase, err) => ctx.logger.warn('Erreur Discord pendant la reprise du sondage', { id: row.id, phase, error: errorText(err) }),
  });
}
