import {
  buttonRow,
  createPanelCard,
  normalizePanelFields,
  panelPayload,
  whitelabelText,
  type PanelButtonInput,
  type PanelField,
  type PanelPayload,
} from './panel-kit';

export const TICKETS_PANEL_COMMANDS = ['ticket', 'tickets-ouverts', 'aide-tickets'] as const;
export const AUTOMOD_PANEL_COMMANDS = ['automod', 'automod-etat', 'antiraid-etat'] as const;
export const OPS_PANEL_COMMANDS = [...TICKETS_PANEL_COMMANDS, ...AUTOMOD_PANEL_COMMANDS] as const;

export type TicketsPanelCommand = (typeof TICKETS_PANEL_COMMANDS)[number];
export type AutomodPanelCommand = (typeof AUTOMOD_PANEL_COMMANDS)[number];
export type OpsPanelCommand = (typeof OPS_PANEL_COMMANDS)[number];

export function isTicketsPanelCommand(name: string): name is TicketsPanelCommand {
  return (TICKETS_PANEL_COMMANDS as readonly string[]).includes(name);
}

export function isAutomodPanelCommand(name: string): name is AutomodPanelCommand {
  return (AUTOMOD_PANEL_COMMANDS as readonly string[]).includes(name);
}

export function isOpsPanelCommand(name: string): name is OpsPanelCommand {
  return (OPS_PANEL_COMMANDS as readonly string[]).includes(name);
}

export interface OpsPanelSpecLike {
  title: string;
  description?: string;
  fields?: PanelField[];
  footer?: string;
}

export interface OpsPanelOptions {
  prefix?: string;
  panelUrl?: string;
}

interface OpsPanelMeta {
  domain: 'tickets' | 'automod';
  title: string;
  description: string;
  footer: string;
  refresh: boolean;
}

const OPS_META: Record<OpsPanelCommand, OpsPanelMeta> = {
  ticket: {
    domain: 'tickets',
    title: 'Ticket',
    description: 'Demande d’assistance du serveur.',
    footer: 'n0mit GestionBot -Ext · tickets',
    refresh: false,
  },
  'tickets-ouverts': {
    domain: 'tickets',
    title: 'Tickets ouverts',
    description: 'Suivi des demandes d’assistance ouvertes.',
    footer: 'n0mit GestionBot -Ext · tickets',
    refresh: true,
  },
  'aide-tickets': {
    domain: 'tickets',
    title: 'Aide aux tickets',
    description: 'Ouvrir, suivre et fermer une demande d’assistance.',
    footer: 'n0mit GestionBot -Ext · tickets',
    refresh: true,
  },
  automod: {
    domain: 'automod',
    title: 'Automod',
    description: 'Modération automatique du serveur.',
    footer: 'n0mit GestionBot -Ext · automod',
    refresh: false,
  },
  'automod-etat': {
    domain: 'automod',
    title: 'État de l’automod',
    description: 'Règles de modération automatique appliquées au serveur.',
    footer: 'n0mit GestionBot -Ext · automod',
    refresh: true,
  },
  'antiraid-etat': {
    domain: 'automod',
    title: 'État de l’antiraid',
    description: 'Protection contre les arrivées massives.',
    footer: 'n0mit GestionBot -Ext · antiraid',
    refresh: true,
  },
};

/** Cartes Tickets et Automod sur le socle commun, avec données réelles et garde-fou marque blanche. */
export function buildOpsPanel(
  name: OpsPanelCommand,
  spec: OpsPanelSpecLike,
  opts: OpsPanelOptions = {},
): PanelPayload {
  const meta = OPS_META[name];
  const card = createPanelCard({
    title: whitelabelText(spec.title) || meta.title,
    domain: meta.domain,
    description: whitelabelText(spec.description) || meta.description,
    fields: normalizePanelFields(spec.fields),
    footer: whitelabelText(spec.footer) || meta.footer,
  });
  const buttons: PanelButtonInput[] = [];
  if (meta.refresh) {
    buttons.push({ id: 'admin:refresh:' + name, label: 'Actualiser', emoji: '🔄', style: 'secondary' });
  }
  if (name === 'automod') {
    buttons.push({ id: 'admin:refresh:automod-etat', label: 'Voir l’état', emoji: '📋', style: 'secondary' });
  }
  if (opts.panelUrl) {
    buttons.push({ url: opts.panelUrl, label: 'Panneau complet', emoji: '🌐', style: 'secondary' });
  }
  return panelPayload(card, buttons.length ? [buttonRow(buttons)] : []);
}

export interface TicketOpenedPanelInput {
  subject: string;
  memberTag?: string;
}

/** Panneau d’accueil du salon privé créé par la commande ticket. */
export function buildTicketOpenedPanel(input: TicketOpenedPanelInput): PanelPayload {
  const subject = String(input.subject ?? '').trim() || 'Support';
  const fields: PanelField[] = [{ name: 'Sujet', value: subject, inline: false }];
  if (input.memberTag) fields.push({ name: 'Demandeur', value: input.memberTag, inline: true });
  fields.push({ name: 'Fermeture', value: 'Bouton Fermer ou /close', inline: true });
  const card = createPanelCard({
    title: 'Ticket ouvert',
    domain: 'tickets',
    description: 'Décris ta demande : un membre du staff te répondra dans ce salon.',
    fields,
    footer: 'n0mit GestionBot -Ext · tickets',
  });
  return panelPayload(card, [buttonRow([{ id: 'ticket:close', label: 'Fermer', emoji: '🔒', style: 'danger' }])]);
}
