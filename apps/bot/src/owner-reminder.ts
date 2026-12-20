import { planLabel } from './licence-admin';

export interface OwnerReminderLicenceState {
  state?: string | null;
  reason?: string | null;
  until?: string | null;
}

export interface OwnerReminderInput {
  botName: string;
  guildName: string;
  prefix: string;
  onboarded: boolean;
  welcomeChannelId?: string | null;
  logChannelId?: string | null;
  licenceMasked: string;
  plan: string;
  licenceState?: OwnerReminderLicenceState | null;
  dashboardUrl?: string | null;
}

export interface OwnerReminderField { name: string; value: string; inline?: boolean; }
export interface OwnerReminder {
  title: string;
  description: string;
  fields: OwnerReminderField[];
  missing: string[];
  ready: boolean;
}

/** Construit un rappel utile selon ce qui est déjà configuré sur le serveur. */
export function buildOwnerReminder(input: OwnerReminderInput): OwnerReminder {
  const missing: string[] = [];
  if (!input.onboarded) missing.push('le prefixe');
  if (!input.welcomeChannelId) missing.push('le salon d accueil');
  if (!input.logChannelId) missing.push('le salon de journal');
  const ready = missing.length === 0;
  const prefixStatus = input.onboarded ? 'confirme' : 'par defaut, a confirmer';
  const state = input.licenceState?.state ? ' - etat ' + input.licenceState.state : '';
  const fields: OwnerReminderField[] = [
    { name: 'Prefixe', value: '`' + input.prefix + '` (' + prefixStatus + ')', inline: true },
    { name: 'Salon d accueil', value: input.welcomeChannelId ? 'configure' : 'non configure - a choisir dans le panneau', inline: true },
    { name: 'Salon de journal', value: input.logChannelId ? 'configure' : 'non configure - a choisir dans le panneau', inline: true },
    { name: 'Licence et plan', value: input.licenceMasked + ' - plan ' + planLabel(input.plan) + state, inline: false },
  ];
  if (ready) {
    fields.push({ name: 'Resume', value: 'Tout est pret sur ' + input.guildName + ' : le prefixe et les deux salons sont configures.', inline: false });
  } else {
    fields.push({ name: 'A faire', value: 'Il manque ' + missing.join(', ') + '.', inline: false });
  }
  if (input.dashboardUrl) {
    fields.push({ name: 'Regler en un clic', value: input.dashboardUrl + ' - onglet Serveurs, bouton Configurer.', inline: false });
  }
  return {
    title: ready ? 'Tout est pret sur ' + input.guildName : 'Il reste ' + missing.length + ' element(s) a regler sur ' + input.guildName,
    description: ready
      ? 'Le bot ' + input.botName + ' est configure pour ' + input.guildName + '. Voici le resume de ce qui est en place.'
      : 'Le bot ' + input.botName + ' fonctionne deja, mais ' + missing.join(', ') + ' reste(nt) a configurer.',
    fields,
    missing,
    ready,
  };
}
