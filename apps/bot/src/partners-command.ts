import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle, type EmbedBuilder } from 'discord.js';
import { toEmbed } from './commands';
import { routePrefixMessage } from './prefix-router';

export const NEUTRAL_PARTNER_PREVIEW =
  'Bonjour, nous représentons un serveur communautaire et proposons un partenariat simple : échange d’annonces et de salons, respect mutuel, retrait possible à tout moment.';

export interface PartnerProfileLike {
  code?: string | null;
  name?: string;
  members?: number;
  online?: number;
  open?: boolean;
}

export interface PartnerLinkLike {
  id: number;
  status?: string;
  code?: string | null;
  peer?: PartnerProfileLike | null;
}

export interface PartnersRuntimeStatusLike {
  configured: boolean;
  running: boolean;
  connected: boolean;
  keyMasked: string | null;
  pendingRequests: number;
  activeLinks: number;
  requests: PartnerLinkLike[];
  links: PartnerLinkLike[];
}

/** Contrat minimal du runtime partenariats, facile à simuler en test. */
export interface PartnersPanelRuntime {
  readonly configured: boolean;
  lookup(code: string): Promise<{ ok: boolean; server?: PartnerProfileLike | null }>;
  getServer(guildId: string): Promise<{ ok: boolean; code?: string; server?: PartnerProfileLike | null }>;
  propose(input: { guild_id: string; code: string; by?: string }): Promise<{ ok: boolean }>;
  listLinks(guildId: string, status?: string): Promise<{ ok: boolean; links?: PartnerLinkLike[] }>;
  status(): PartnersRuntimeStatusLike;
}

export interface PartnersPanelInput {
  guildId: string;
  guildName?: string;
  args: string[];
  memberCanManage: boolean;
}

export interface PartnersPanelPayload {
  embeds: EmbedBuilder[];
  components: Array<ActionRowBuilder<ButtonBuilder>>;
}

export function normalizePartnerCodeInput(raw: unknown): string | null {
  const value = String(raw ?? '').trim().toUpperCase();
  if (!/^VH-[A-Z0-9]{6}$/.test(value)) return null;
  return value;
}

function safeStatus(runtime: PartnersPanelRuntime | null): PartnersRuntimeStatusLike | null {
  if (!runtime) return null;
  try {
    return runtime.status();
  } catch {
    return null;
  }
}

function safeError(error: unknown): string {
  const message = error instanceof Error ? error.message : 'Service indisponible.';
  return message.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').slice(0, 160);
}

function neutralFields(): Array<{ name: string; value: string; inline?: boolean }> {
  return [{ name: 'Aperçu neutre', value: NEUTRAL_PARTNER_PREVIEW }];
}

function panelEmbed(description: string, fields: Array<{ name: string; value: string; inline?: boolean }>): EmbedBuilder {
  return toEmbed(
    {
      title: 'Partenariats inter-serveurs',
      domain: 'accueil',
      description,
      fields,
      footer: 'n0mit GestionBot -Ext · partenariats',
    },
    undefined,
    'accueil',
  );
}

function actionRow(buttons: ButtonBuilder[]): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(...buttons);
}

export async function buildPartnersPanel(runtime: PartnersPanelRuntime | null, input: PartnersPanelInput): Promise<PartnersPanelPayload> {
  const configured = Boolean(runtime?.configured);
  const status = safeStatus(runtime);
  const requestedRaw = String(input.args[0] ?? '').trim();
  const requestedCode = normalizePartnerCodeInput(requestedRaw);
  const fields: Array<{ name: string; value: string; inline?: boolean }> = [];
  let description = 'Panneau de partenariat du serveur : consulte un code, vérifie le statut et utilise les boutons ci-dessous.';
  let actionCode: string | null = null;

  if (!configured) {
    fields.push({ name: 'Statut', value: 'Service non configuré (clé API absente).', inline: true });
  } else if (requestedRaw && !requestedCode) {
    fields.push({ name: 'Code', value: requestedRaw.slice(0, 32), inline: true });
    fields.push({ name: 'Statut', value: 'Code invalide : format VH-XXXXXX attendu.', inline: true });
  } else if (requestedCode && runtime) {
    actionCode = requestedCode;
    fields.push({ name: 'Code', value: requestedCode, inline: true });
    try {
      const result = await runtime.lookup(requestedCode);
      const server = result.server;
      if (!server) {
        fields.push({ name: 'Statut', value: 'Partenaire introuvable.', inline: true });
      } else {
        fields.push({ name: 'Statut', value: server.open === false ? 'Fermé aux demandes' : 'Ouvert aux demandes', inline: true });
        fields.push({ name: 'Serveur partenaire', value: String(server.name || 'Serveur partenaire').slice(0, 100), inline: true });
        if (typeof server.members === 'number') fields.push({ name: 'Membres', value: String(server.members), inline: true });
        if (typeof server.online === 'number') fields.push({ name: 'En ligne', value: String(server.online), inline: true });
      }
    } catch (error) {
      fields.push({ name: 'Statut', value: safeError(error), inline: true });
    }
  } else if (runtime) {
    try {
      const result = await runtime.getServer(input.guildId);
      const code = result.code ?? result.server?.code ?? null;
      if (code) {
        actionCode = code;
        fields.push({ name: 'Code', value: code, inline: true });
      } else {
        fields.push({ name: 'Code', value: 'Non inscrit', inline: true });
      }
    } catch {
      fields.push({ name: 'Code', value: 'Non inscrit', inline: true });
    }
    const serviceState = status?.connected ? 'Connecté' : status?.running ? 'En attente de connexion' : 'Configuré';
    fields.push({ name: 'Statut', value: serviceState + (status?.keyMasked ? ' · clé ' + status.keyMasked : ''), inline: true });
    if (status) {
      fields.push({ name: 'Partenariats actifs', value: String(status.activeLinks), inline: true });
      fields.push({ name: 'Demandes en attente', value: String(status.pendingRequests), inline: true });
    }
  }
  fields.push(...neutralFields());

  const buttons: ButtonBuilder[] = [];
  if (requestedCode) {
    buttons.push(
      new ButtonBuilder()
        .setCustomId('partenariat:demander:' + requestedCode)
        .setLabel('Demander le partenariat')
        .setEmoji('🤝')
        .setStyle(ButtonStyle.Primary)
        .setDisabled(!configured || !input.memberCanManage),
    );
  } else {
    buttons.push(
      new ButtonBuilder()
        .setCustomId('partenariat:proposer')
        .setLabel('Proposer un code')
        .setEmoji('🤝')
        .setStyle(ButtonStyle.Primary)
        .setDisabled(!configured),
    );
  }
  buttons.push(
    new ButtonBuilder()
      .setCustomId('partenariat:refresh' + (actionCode ? ':' + actionCode : ''))
      .setLabel('Actualiser')
      .setEmoji('🔄')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('partenariat:liste').setLabel('Voir les partenariats').setEmoji('📋').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('partenariat:apercu').setLabel('Aperçu neutre').setEmoji('👁️').setStyle(ButtonStyle.Secondary),
  );
  return { embeds: [panelEmbed(description, fields)], components: [actionRow(buttons)] };
}

export async function dispatchPartnersCommand(runtime: PartnersPanelRuntime | null, input: PartnersPanelInput): Promise<PartnersPanelPayload> {
  return buildPartnersPanel(runtime, input);
}

export async function buildPartnersLinksPanel(runtime: PartnersPanelRuntime | null, guildId: string): Promise<PartnersPanelPayload> {
  const configured = Boolean(runtime?.configured);
  const status = safeStatus(runtime);
  let links: PartnerLinkLike[] = [];
  let requests: PartnerLinkLike[] = status?.requests ?? [];
  if (runtime && configured) {
    try {
      const result = await runtime.listLinks(guildId, 'active');
      links = result.links ?? [];
    } catch {
      links = status?.links ?? [];
    }
    if (status && links.length === 0 && status.links.length > 0) links = status.links;
  }
  const label = (link: PartnerLinkLike) => {
    const peer = link.peer ?? {};
    return '• ' + String(peer.name || peer.code || link.code || 'Lien #' + link.id).slice(0, 90);
  };
  const activeText = links.length ? links.slice(0, 12).map(label).join('\n').slice(0, 1024) : 'Aucun partenariat actif.';
  const requestText = requests.length ? requests.slice(0, 12).map(label).join('\n').slice(0, 1024) : 'Aucune demande en attente.';
  const fields = [
    { name: 'Partenariats actifs', value: activeText },
    { name: 'Demandes en attente', value: requestText },
    ...neutralFields(),
  ];
  const embed = panelEmbed(configured ? 'Liste des liens actifs et des demandes en attente.' : 'Service non configuré (clé API absente).', fields);
  const buttons = [
    new ButtonBuilder().setCustomId('partenariat:refresh').setLabel('Retour').setEmoji('↩️').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('partenariat:liste').setLabel('Actualiser').setEmoji('🔄').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('partenariat:proposer')
      .setLabel('Proposer un code')
      .setEmoji('🤝')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(!configured),
  ];
  return { embeds: [embed], components: [actionRow(buttons)] };
}

export function buildPartnerRequestModal(): ModalBuilder {
  const input = new TextInputBuilder()
    .setCustomId('code')
    .setLabel('Code partenaire')
    .setPlaceholder('VH-XXXXXX')
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(12);
  return new ModalBuilder()
    .setCustomId('partenariat:code')
    .setTitle('Proposer un partenariat')
    .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
}

export async function performPartnerRequest(
  runtime: PartnersPanelRuntime | null,
  guildId: string,
  rawCode: string,
  by?: string,
): Promise<{ ok: boolean; message: string }> {
  if (!runtime?.configured) return { ok: false, message: 'Service partenariats non configuré : ajoute VH_PARTNER_KEY pour activer les demandes.' };
  const code = normalizePartnerCodeInput(rawCode);
  if (!code) return { ok: false, message: 'Code invalide : format VH-XXXXXX attendu.' };
  try {
    await runtime.propose({ guild_id: guildId, code, ...(by ? { by } : {}) });
    return { ok: true, message: 'Demande de partenariat envoyée pour ' + code + '.' };
  } catch (error) {
    return { ok: false, message: safeError(error) };
  }
}

export async function dispatchPartnersPrefixMessage(
  runtime: PartnersPanelRuntime | null,
  content: string,
  prefix: string,
  input: Omit<PartnersPanelInput, 'args'>,
): Promise<PartnersPanelPayload | null> {
  const route = routePrefixMessage(content, prefix);
  if (!route || route.name !== 'partenariat') return null;
  return dispatchPartnersCommand(runtime, { ...input, args: route.args });
}
