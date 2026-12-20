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
import { maskLicenceKey } from './licence-admin';

export const MODERATION_PANEL_COMMANDS = ['sanctions-recentes', 'avertissements'] as const;
export const OWNER_PANEL_COMMANDS = ['licence-info', 'licence-verifier', 'sauvegarde'] as const;
export const MOD_OWNER_PANEL_COMMANDS = [...MODERATION_PANEL_COMMANDS, ...OWNER_PANEL_COMMANDS] as const;

export type ModerationPanelCommand = (typeof MODERATION_PANEL_COMMANDS)[number];
export type OwnerPanelCommand = (typeof OWNER_PANEL_COMMANDS)[number];
export type ModOwnerPanelCommand = (typeof MOD_OWNER_PANEL_COMMANDS)[number];

export function isModerationPanelCommand(name: string): name is ModerationPanelCommand {
  return (MODERATION_PANEL_COMMANDS as readonly string[]).includes(name);
}

export function isOwnerPanelCommand(name: string): name is OwnerPanelCommand {
  return (OWNER_PANEL_COMMANDS as readonly string[]).includes(name);
}

export function isModOwnerPanelCommand(name: string): name is ModOwnerPanelCommand {
  return (MOD_OWNER_PANEL_COMMANDS as readonly string[]).includes(name);
}

export interface ModOwnerPanelSpecLike {
  title: string;
  description?: string;
  fields?: PanelField[];
  footer?: string;
}

export interface ModOwnerPanelOptions {
  prefix?: string;
  panelUrl?: string;
}

interface RelatedButton {
  name: ModOwnerPanelCommand;
  label: string;
  emoji: string;
}

interface ModOwnerPanelMeta {
  domain: 'moderation' | 'owner';
  title: string;
  description: string;
  footer: string;
  refresh: boolean;
  related?: RelatedButton[];
}

const MOD_OWNER_META: Record<ModOwnerPanelCommand, ModOwnerPanelMeta> = {
  'sanctions-recentes': {
    domain: 'moderation',
    title: 'Sanctions récentes',
    description: 'Dernières sanctions enregistrées sur le serveur.',
    footer: 'n0mit GestionBot -Ext · modération',
    refresh: true,
  },
  avertissements: {
    domain: 'moderation',
    title: 'Avertissements',
    description: 'Historique des sanctions d’un membre.',
    footer: 'n0mit GestionBot -Ext · modération',
    refresh: false,
    related: [{ name: 'sanctions-recentes', label: 'Sanctions récentes', emoji: '📜' }],
  },
  'licence-info': {
    domain: 'owner',
    title: 'Licence du bot',
    description: 'Licence et plan du bot, clé toujours masquée.',
    footer: 'n0mit GestionBot -Ext · licence',
    refresh: true,
    related: [{ name: 'licence-verifier', label: 'Vérifier licence', emoji: '🔎' }],
  },
  'licence-verifier': {
    domain: 'owner',
    title: 'Vérification de licence',
    description: 'Contrôle de la licence et du plan, sans afficher la clé complète.',
    footer: 'n0mit GestionBot -Ext · licence',
    refresh: true,
    related: [{ name: 'licence-info', label: 'Licence du bot', emoji: '🔑' }],
  },
  sauvegarde: {
    domain: 'owner',
    title: 'Sauvegarde du serveur',
    description: 'Sauvegarde enregistrée pour ce serveur.',
    footer: 'n0mit GestionBot -Ext · sauvegarde',
    refresh: false,
  },
};

const LICENCE_KEY_TOKEN = /NT-[A-Za-z0-9]{4}(?:-[A-Za-z0-9]{4}){3}/gi;

/** Masque toute clé de licence reconnaissable, même si un retour brut a été fourni. */
export function maskLicenceTokens(text: unknown): string {
  return String(text ?? '').replace(LICENCE_KEY_TOKEN, (token) => maskLicenceKey(token));
}

/** Cartes Modération et Owner sur le socle commun, avec masquage strict des licences. */
export function buildModerationOwnerPanel(
  name: ModOwnerPanelCommand,
  spec: ModOwnerPanelSpecLike,
  opts: ModOwnerPanelOptions = {},
): PanelPayload {
  const meta = MOD_OWNER_META[name];
  const fields = normalizePanelFields((spec.fields ?? []).map((field) => ({
    ...field,
    name: maskLicenceTokens(field.name),
    value: maskLicenceTokens(field.value),
  })));
  const card = createPanelCard({
    title: whitelabelText(maskLicenceTokens(spec.title)) || meta.title,
    domain: meta.domain,
    description: whitelabelText(maskLicenceTokens(spec.description)) || meta.description,
    fields,
    footer: whitelabelText(maskLicenceTokens(spec.footer)) || meta.footer,
  });
  const buttons: PanelButtonInput[] = [];
  if (meta.refresh) {
    buttons.push({ id: 'admin:refresh:' + name, label: 'Actualiser', emoji: '🔄', style: 'secondary' });
  }
  for (const related of meta.related ?? []) {
    buttons.push({
      id: 'admin:refresh:' + related.name,
      label: related.label,
      emoji: related.emoji,
      style: 'secondary',
    });
  }
  if (opts.panelUrl) {
    buttons.push({ url: opts.panelUrl, label: 'Panneau complet', emoji: '🌐', style: 'secondary' });
  }
  return panelPayload(card, buttons.length ? [buttonRow(buttons)] : []);
}
