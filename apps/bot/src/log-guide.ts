export interface LogGuideInput {
  logChannelId?: string | null;
  flags?: Record<string, unknown> | null;
}

const FLAG_LABELS: Record<string, string> = {
  messages: 'messages',
  members: 'membres',
  salons: 'salons',
  moderation: 'modération',
};

/** Normalise les interrupteurs du journal sans inventer de valeurs. */
export function activeFlagsFromSettings(settings: unknown): Record<string, unknown> | null {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return null;
  return settings as Record<string, unknown>;
}

/** Texte des aides logs : toujours issu de la configuration active du serveur. */
export function formatLogGuide(input: LogGuideInput): { title: string; description: string } {
  const raw = typeof input.logChannelId === 'string' ? input.logChannelId.trim() : '';
  const channel = raw ? `<#${raw}>` : '**non configuré** (choisis-le avec `/logs configurer salon:#salon`)';
  let options = 'valeurs par défaut';
  if (input.flags) {
    const active = Object.keys(input.flags)
      .filter((key) => input.flags![key] === true)
      .map((key) => FLAG_LABELS[key] ?? key);
    options = active.length ? active.join(', ') : 'aucune active';
  }
  return {
    title: 'Journalisation',
    description: `Salon de journal actif : ${channel}. Options : ${options}.`,
  };
}
