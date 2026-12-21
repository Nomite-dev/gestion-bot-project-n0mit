import { ACTION_LABELS, effectiveAction, type RaidAction, type Urgency } from './detector';

/** Décision pure AntiRaid : en dry-run, aucune action Discord ni écriture de registre. */
export interface AntiRaidPlan {
  simulated: boolean;
  apply: boolean;
  action: RaidAction;
  label: string;
}

export function planAntiRaidAction(input: {
  dryRun: boolean;
  action: RaidAction;
  urgency: Urgency;
  hasQuarantineRole: boolean;
}): AntiRaidPlan {
  const action = effectiveAction(input.action, input.urgency, { hasQuarantineRole: input.hasQuarantineRole });
  if (input.dryRun) {
    return { simulated: true, apply: false, action, label: '[SIMULATION] ' + ACTION_LABELS[action] };
  }
  return { simulated: false, apply: action !== 'alert', action, label: ACTION_LABELS[action] };
}

export function antiRaidAlertTitle(title: string, simulated: boolean): string {
  return simulated ? '[SIMULATION] ' + title : title;
}
