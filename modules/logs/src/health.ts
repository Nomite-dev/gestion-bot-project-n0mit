export type LogHealthState = 'ok' | 'attention' | 'erreur';

export interface LogHealthInput {
  moduleEnabled: boolean;
  channelId: string | null;
  channelFound: boolean;
  channelText: boolean;
  missingPermissions: readonly string[];
  flags: { messages: boolean; members: boolean; salons: boolean; moderation: boolean };
  voice: boolean;
  ignoredCount: number;
}

export interface LogHealthField {
  name: string;
  value: string;
  inline: boolean;
}

export interface LogHealth {
  state: LogHealthState;
  title: string;
  summary: string;
  fields: LogHealthField[];
  advice: string | null;
}

const yn = (value: boolean) => (value ? 'oui' : 'non');
const activeCategories = (input: LogHealthInput) =>
  [input.flags.members, input.flags.moderation, input.flags.salons, input.flags.messages, input.voice].filter(Boolean).length;

/** Construit un diagnostic lisible du journal à partir de l’état réel du serveur. */
export function diagnoseLogs(input: LogHealthInput): LogHealth {
  const channel = input.channelId ? '<#' + input.channelId + '>' : '**non défini**';
  const fields: LogHealthField[] = [
    { name: 'Module', value: input.moduleEnabled ? 'activé' : 'désactivé', inline: true },
    { name: 'Salon', value: channel, inline: true },
    { name: 'Vocal', value: yn(input.voice), inline: true },
    { name: 'Salons ignorés', value: String(input.ignoredCount), inline: true },
    {
      name: 'Catégories',
      value: [
        'Membres ' + yn(input.flags.members),
        'Modération ' + yn(input.flags.moderation),
        'Salons et rôles ' + yn(input.flags.salons),
        'Messages ' + yn(input.flags.messages),
        'Vocal ' + yn(input.voice),
      ].join(' · '),
      inline: false,
    },
  ];

  if (!input.moduleEnabled) {
    return {
      state: 'erreur',
      title: 'Journal désactivé',
      summary: 'Le module Journal est coupé sur ce serveur : aucun événement n’est envoyé.',
      fields,
      advice: 'Réactive le module Journal dans /config, rubrique Modules.',
    };
  }
  if (!input.channelId) {
    return {
      state: 'erreur',
      title: 'Salon de journal manquant',
      summary: 'Aucun salon n’est configuré pour recevoir les journaux.',
      fields,
      advice: 'Utilise /logs configurer salon:#salon-journal.',
    };
  }
  if (!input.channelFound) {
    return {
      state: 'erreur',
      title: 'Salon introuvable',
      summary: 'Le salon ' + channel + ' n’existe plus ou n’est pas visible par le bot.',
      fields,
      advice: 'Choisis un autre salon avec /logs configurer salon:#salon-journal.',
    };
  }
  if (!input.channelText) {
    return {
      state: 'erreur',
      title: 'Salon incompatible',
      summary: channel + ' n’est pas un salon textuel : le bot ne peut pas y écrire.',
      fields,
      advice: 'Choisis un salon textuel avec /logs configurer salon:#salon-journal.',
    };
  }
  if (input.missingPermissions.length) {
    const missing = input.missingPermissions.join(', ');
    return {
      state: 'erreur',
      title: 'Permissions manquantes',
      summary: 'Le bot ne peut pas écrire dans ' + channel + ' : ' + missing + '.',
      fields,
      advice: 'Accorde ' + missing + ' au bot dans ' + channel + ' ou choisis un autre salon avec /logs configurer salon:#salon-journal.',
    };
  }
  const active = activeCategories(input);
  if (active === 0) {
    return {
      state: 'attention',
      title: 'Tout est désactivé',
      summary: 'Le salon est prêt, mais aucune catégorie de journal n’est active.',
      fields,
      advice: 'Réactive au moins une catégorie dans /config, rubrique Journal.',
    };
  }
  if (active < 5) {
    return {
      state: 'attention',
      title: 'Journal partiellement actif',
      summary: active + ' catégorie(s) sur 5 sont actives : les autres événements ne seront pas journalisés.',
      fields,
      advice: 'Active les catégories manquantes dans /config, rubrique Journal.',
    };
  }
  return {
    state: 'ok',
    title: 'Journal opérationnel',
    summary: 'Le bot peut écrire dans ' + channel + ' et les cinq catégories sont actives.',
    fields,
    advice: null,
  };
}
