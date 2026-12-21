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
