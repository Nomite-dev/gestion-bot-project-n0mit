/** Planification pure des effets Automod : en simulation, aucune sanction Discord réelle. */
export interface AutomodActionSettings {
  action: 'delete' | 'timeout';
  timeoutMinutes: number;
  dryRun: boolean;
}

export interface AutomodEffectPlan {
  simulated: boolean;
  deleteMessage: boolean;
  timeoutMinutes: number | null;
}

export function planAutomodAction(settings: AutomodActionSettings): AutomodEffectPlan {
  if (settings.dryRun) return { simulated: true, deleteMessage: false, timeoutMinutes: null };
  return {
    simulated: false,
    deleteMessage: true,
    timeoutMinutes: settings.action === 'timeout' ? Math.max(1, Math.trunc(settings.timeoutMinutes)) : null,
  };
}

export function formatAutomodEvent(input: {
  rule: string;
  reason: string;
  guildName: string;
  simulated: boolean;
}): string {
  const prefix = input.simulated ? '[SIMULATION] ' : '';
  return prefix + 'Automod (' + input.rule + ') sur ' + input.guildName + ' : ' + input.reason;
}

export function formatAutomodReport(input: {
  userId: string;
  channelId: string;
  reason: string;
  actionLabel: string;
  simulated: boolean;
}): { title: string; description: string; reaction: string } {
  if (input.simulated) {
    return {
      title: 'Automod — simulation',
      description: 'Message de <@' + input.userId + '> dans <#' + input.channelId + '> aurait été retiré : ' + input.reason + '. Aucune action Discord appliquée.',
      reaction: 'Simulation : ' + input.actionLabel,
    };
  }
  return {
    title: 'Automod',
    description: 'Message de <@' + input.userId + '> retiré dans <#' + input.channelId + '> : ' + input.reason + '.',
    reaction: input.actionLabel,
  };
}
