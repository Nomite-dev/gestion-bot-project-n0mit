export type PrivilegedIntentId = 'MessageContent' | 'ServerMembers';

export interface PrivilegedIntentFlags {
  content: boolean;
  members: boolean;
}

export interface IntentNoticeField {
  name: string;
  value: string;
}

export interface IntentNoticeModel {
  title: string;
  description: string;
  fields: IntentNoticeField[];
  footer: string;
}

const INTENT_TEXT: Record<PrivilegedIntentId, { label: string; action: string }> = {
  MessageContent: {
    label: 'Message Content Intent',
    action: 'Portail developpeur Discord -> ton application -> Bot -> active **Message Content Intent**, puis enregistre. Sans lui, les commandes avec prefixe sont desactivees ; les commandes slash restent disponibles.',
  },
  ServerMembers: {
    label: 'Server Members Intent',
    action: 'Portail developpeur Discord -> ton application -> Bot -> active **Server Members Intent**, puis enregistre. Sans lui, les arrivees et departs, l accueil, l autorole et l anti-raid restent inactifs.',
  },
};

export function missingPrivilegedIntents(flags: PrivilegedIntentFlags): PrivilegedIntentId[] {
  const out: PrivilegedIntentId[] = [];
  if (!flags.content) out.push('MessageContent');
  if (!flags.members) out.push('ServerMembers');
  return out;
}

function storedSettings(settings: unknown): Record<string, unknown> {
  return settings && typeof settings === 'object' ? { ...(settings as Record<string, unknown>) } : {};
}

/** Relit les intents deja notifies. Le drapeau V2-54 « notified » ne couvrait que Message Content. */
export function notifiedPrivilegedIntents(settings: unknown): PrivilegedIntentId[] {
  const s = storedSettings(settings);
  const out = new Set<PrivilegedIntentId>();
  if (Array.isArray(s.notifiedIntents)) {
    for (const value of s.notifiedIntents) {
      if (value === 'MessageContent' || value === 'ServerMembers') out.add(value);
    }
  }
  if (s.notified === true && out.size === 0) out.add('MessageContent');
  return [...out];
}

export function newlyMissingPrivilegedIntents(
  flags: PrivilegedIntentFlags,
  settings: unknown,
): PrivilegedIntentId[] {
  const done = new Set(notifiedPrivilegedIntents(settings));
  return missingPrivilegedIntents(flags).filter((intent) => !done.has(intent));
}

export function mergeNotifiedIntents(
  settings: unknown,
  newlyNotified: readonly PrivilegedIntentId[],
): Record<string, unknown> {
  const s = storedSettings(settings);
  const out = new Set<PrivilegedIntentId>(notifiedPrivilegedIntents(s));
  for (const intent of newlyNotified) out.add(intent);
  return { ...s, notified: true, notifiedIntents: [...out] };
}

export function buildIntentNoticeModel(missing: readonly PrivilegedIntentId[]): IntentNoticeModel {
  const labels = missing.map((intent) => INTENT_TEXT[intent].label);
  return {
    title: missing.length > 1 ? 'Des reglages Discord manquent' : 'Un reglage Discord manque',
    description: missing.length > 1
      ? 'Les intents privilegies suivants ne sont pas actives sur l application du bot : **' + labels.join('**, **') + '**.'
      : 'L intent privilegie **' + (labels[0] ?? '') + '** n est pas active sur l application du bot.',
    fields: missing.map((intent) => ({
      name: 'A activer : ' + INTENT_TEXT[intent].label,
      value: INTENT_TEXT[intent].action,
    })),
    footer: 'Ce message n est envoye qu une seule fois par intent.',
  };
}


/** Libelles lisibles des deux intents privilegies, partages par le journal, /health et le panneau. */
export const PRIVILEGED_INTENT_LABELS: Record<PrivilegedIntentId, string> = {
  MessageContent: 'Message Content',
  ServerMembers: 'Server Members',
};

/** Consequences concretes d un intent manquant, sans jargon ni promesse qui ne serait pas tenue. */
export const PRIVILEGED_INTENT_CONSEQUENCES: Record<PrivilegedIntentId, string> = {
  MessageContent: 'commandes prefixe et automod sur les messages inactifs ; les commandes slash restent disponibles',
  ServerMembers: 'arrivees et departs, accueil, autorole et anti-raid inactifs',
};

/** Ligne de journal explicite quand Discord refuse un intent privilegie au demarrage. */
export function intentJournalWarning(intent: PrivilegedIntentId): string {
  return PRIVILEGED_INTENT_LABELS[intent] + ' refuse : ' + PRIVILEGED_INTENT_CONSEQUENCES[intent]
    + '. A activer dans le Portail developpeur Discord (Bot > Privileged Gateway Intents).';
}

/** Texte d alerte clair et borne, reutilise par /health et le panneau. */
export function intentAlertText(missing: readonly PrivilegedIntentId[]): string {
  return missing
    .map((intent) => PRIVILEGED_INTENT_LABELS[intent] + ' (' + PRIVILEGED_INTENT_CONSEQUENCES[intent] + ')')
    .join(' ; ');
}

export interface IntentHealthBot {
  id: string;
  name: string;
  ready?: boolean;
  prefixEnabled?: boolean;
  membersEnabled?: boolean;
}

export interface IntentHealthBotStatus {
  botId: string;
  botName: string;
  missing: PrivilegedIntentId[];
}

export interface IntentHealthSnapshot {
  ok: boolean;
  missing: PrivilegedIntentId[];
  bots: IntentHealthBotStatus[];
  alerts: string[];
}

/**
 * Synthese des intents privilegies reellement accordes aux bots en ligne.
 * Seul un drapeau explicitement faux signale un manque : un bot non pret ou sans
 * drapeau expose n est jamais presente comme conforme, il est ignore.
 */
export function summarizePrivilegedIntents(bots: readonly IntentHealthBot[]): IntentHealthSnapshot {
  const statuses: IntentHealthBotStatus[] = [];
  const all = new Set<PrivilegedIntentId>();
  for (const bot of bots) {
    if (bot.ready === false) continue;
    const missing: PrivilegedIntentId[] = [];
    if (bot.prefixEnabled === false) missing.push('MessageContent');
    if (bot.membersEnabled === false) missing.push('ServerMembers');
    if (!missing.length) continue;
    for (const intent of missing) all.add(intent);
    statuses.push({ botId: bot.id, botName: bot.name, missing });
  }
  const missing: PrivilegedIntentId[] = (['MessageContent', 'ServerMembers'] as PrivilegedIntentId[]).filter((intent) => all.has(intent));
  const alerts = missing.length
    ? ['intents privilegies manquants : ' + intentAlertText(missing) + (statuses.length ? ' - bots concernes : ' + statuses.map((status) => status.botName).join(', ') : '')]
    : [];
  return { ok: missing.length === 0, missing, bots: statuses, alerts };
}
