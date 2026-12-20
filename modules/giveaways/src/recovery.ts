import {
  nextLifecycleCheckDelayMs,
  runLifecycleRecovery,
  type LifecycleRecoveryHandlers,
  type LifecycleRecoveryReport,
} from '@nomite/core';
import type { GiveawayRow } from './store';

export interface GiveawayRecoveryHandlers extends LifecycleRecoveryHandlers<GiveawayRow> {}
export interface GiveawayRecoveryReport extends LifecycleRecoveryReport {}

export async function recoverGiveaways(rows: readonly GiveawayRow[], nowMs: number, handlers: GiveawayRecoveryHandlers): Promise<GiveawayRecoveryReport> {
  return runLifecycleRecovery(rows, nowMs, handlers);
}

export function giveawayTimerDelay(row: GiveawayRow, nowMs: number): number | null {
  return nextLifecycleCheckDelayMs(row, nowMs);
}
