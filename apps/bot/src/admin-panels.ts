import {
  buttonRow,
  createPanelCard,
  isPlaceholderTestData,
  panelPayload,
  selectRow,
  userSelectRow,
  type PanelButtonInput,
  type PanelField,
  type PanelPayload,
} from './panel-kit';
import { ROLE_MENU_MAX_SELECT } from './role-menu';
import { OPS_PANEL_COMMANDS, buildOpsPanel, isOpsPanelCommand } from './tickets-automod-panels';
import { MOD_OWNER_PANEL_COMMANDS, buildModerationOwnerPanel, isModOwnerPanelCommand } from './moderation-owner-panels';

export interface PanelSpecLike {
  title: string;
  description?: string;
  fields?: PanelField[];
  footer?: string;
}

export interface StructuredPanelOptions {
  prefix: string;
  panelUrl?: string;
}

export const ADMIN_CARD_COMMANDS = ['setup', 'maintenance', 'permissions-recommandees', 'diagnostic-serveur', 'etat-modules'] as const;
export type AdminCardCommand = (typeof ADMIN_CARD_COMMANDS)[number];

export const STRUCTURED_PANEL_COMMANDS = [...ADMIN_CARD_COMMANDS, 'licence', 'prefixe', ...OPS_PANEL_COMMANDS, ...MOD_OWNER_PANEL_COMMANDS] as const;
export type StructuredPanelCommand = (typeof STRUCTURED_PANEL_COMMANDS)[number];

export function isAdminCardCommand(name: string): name is AdminCardCommand {
  return (ADMIN_CARD_COMMANDS as readonly string[]).includes(name);
}

export function isStructuredPanelCommand(name: string): name is StructuredPanelCommand {
  return (STRUCTURED_PANEL_COMMANDS as readonly string[]).includes(name);
}

const ADMIN_META: Record<AdminCardCommand, {
  title: string;
  domain: 'administration' | 'owner';
  description: string;
  summaryLabel: string;
  related: AdminCardCommand[];
}> = {
  setup: {
    title: 'Configuration du serveur',
    domain: 'administration',
    description: 'Progression de la configuration et prochaines étapes utiles.',
    summaryLabel: 'Progression',
    related: ['diagnostic-serveur', 'permissions-recommandees'],
  },
  maintenance: {
    title: 'Maintenance du bot',
    domain: 'owner',
    description: 'État du mode maintenance et point de pilotage.',
    summaryLabel: 'État',
    related: ['setup', 'diagnostic-serveur'],
  },
  'permissions-recommandees': {
    title: 'Permissions recommandées',
    domain: 'administration',
    description: 'Contrôle des permissions utiles au fonctionnement du bot.',
    summaryLabel: 'Résultat',
    related: ['diagnostic-serveur', 'setup'],
  },
  'diagnostic-serveur': {
    title: 'Diagnostic du serveur',
    domain: 'administration',
    description: 'Contrôles rapides des permissions et des salons configurés.',
    summaryLabel: 'Diagnostic',
    related: ['etat-modules', 'permissions-recommandees'],
  },
  'etat-modules': {
    title: 'État des modules',
    domain: 'administration',
    description: 'Modules enregistrés pour ce bot et leur disponibilité.',
    summaryLabel: 'Modules',
    related: ['diagnostic-serveur', 'setup'],
  },
};

const RELATED_META: Record<AdminCardCommand, { label: string; emoji: string }> = {
  setup: { label: 'Configuration', emoji: '⚙️' },
  maintenance: { label: 'Maintenance', emoji: '🛠️' },
  'permissions-recommandees': { label: 'Permissions', emoji: '🔐' },
  'diagnostic-serveur': { label: 'Diagnostic', emoji: '🩺' },
  'etat-modules': { label: 'Modules', emoji: '🧩' },
};

function parseStatusLines(description: string | undefined): { fields: PanelField[]; remaining: string[] } {
  const fields: PanelField[] = [];
  const remaining: string[] = [];
  for (const raw of String(description ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const match = line.match(/^(✅|❌|🟢|🔴)\s*(.+)$/u);
    if (!match) {
      remaining.push(line);
      continue;
    }
    const icon = match[1]!;
    const label = match[2]!;
    const status = icon === '🟢' ? 'Actif' : icon === '🔴' ? 'Coupé' : icon === '✅' ? 'Conforme' : 'À vérifier';
    fields.push({ name: label, value: icon + ' ' + status, inline: true });
  }
  return { fields, remaining };
}

function actionRowFor(name: AdminCardCommand, opts: StructuredPanelOptions): ReturnType<typeof buttonRow> {
  const meta = ADMIN_META[name];
  const buttons: PanelButtonInput[] = [
    { id: 'admin:refresh:' + name, label: 'Actualiser', emoji: '🔄', style: 'secondary' },
  ];
  if (name === 'setup') buttons.push({ id: 'cfg:btn:prefix', label: 'Préfixe', emoji: '✏️', style: 'primary' });
  for (const related of meta.related) {
    buttons.push({
      id: 'admin:refresh:' + related,
      label: RELATED_META[related].label,
      emoji: RELATED_META[related].emoji,
      style: 'secondary',
    });
  }
  if (opts.panelUrl) buttons.push({ url: opts.panelUrl, label: 'Panneau complet', emoji: '🌐', style: 'secondary' });
  return buttonRow(buttons);
}

/** Carte structurée et actions pour les commandes critiques d'administration et d'owner. */
export function buildAdminPanel(name: AdminCardCommand, spec: PanelSpecLike, opts: StructuredPanelOptions): PanelPayload {
  const meta = ADMIN_META[name];
  const parsed = parseStatusLines(spec.description);
  const fields: PanelField[] = [];
  let description = meta.description;

  if (parsed.fields.length >= 2) {
    fields.push(...parsed.fields);
    if (parsed.remaining.length) description = parsed.remaining.join('\n');
  } else if (spec.description) {
    fields.push({ name: meta.summaryLabel, value: spec.description, inline: false });
  }
  if (spec.fields?.length) fields.push(...spec.fields);

  if (name === 'maintenance') {
    fields.push({ name: 'Pilotage', value: 'Depuis le tableau de bord, onglet Bots : la maintenance ne se bascule pas depuis Discord.', inline: false });
  } else if (name === 'permissions-recommandees') {
    fields.push({ name: 'Référence', value: 'Gérer les rôles, les salons, les messages, expulser et bannir.', inline: false });
  } else if (name === 'etat-modules') {
    fields.push({ name: 'Astuce', value: 'Utilise ' + opts.prefix + 'couper-module <nom> pour basculer un module.', inline: false });
  }

  const card = createPanelCard({
    title: meta.title,
    domain: meta.domain,
    description,
    fields,
    footer: spec.footer ?? 'n0mit GestionBot -Ext · ' + meta.title.toLowerCase(),
  });
  return panelPayload(card, [actionRowFor(name, opts)]);
}

function buildLicenceSpecPanel(spec: PanelSpecLike, opts: StructuredPanelOptions): PanelPayload {
  const card = createPanelCard({
    title: 'Licence du bot',
    domain: 'owner',
    description: 'Licence masquée et plan du bot. La clé complète n’est jamais affichée publiquement.',
    fields: spec.fields ?? [],
    footer: spec.footer ?? 'n0mit GestionBot -Ext · licence',
  });
  const buttons: PanelButtonInput[] = [
    { id: 'admin:refresh:licence', label: 'Actualiser', emoji: '🔄', style: 'secondary' },
  ];
  if (opts.panelUrl) buttons.push({ url: opts.panelUrl, label: 'Panneau complet', emoji: '🌐', style: 'secondary' });
  return panelPayload(card, [buttonRow(buttons)]);
}

function buildPrefixeSpecPanel(spec: PanelSpecLike, opts: StructuredPanelOptions): PanelPayload {
  const fields: PanelField[] = [];
  if (spec.description) fields.push({ name: 'Préfixe', value: spec.description, inline: false });
  if (spec.fields?.length) fields.push(...spec.fields);
  const card = createPanelCard({
    title: 'Préfixe des commandes',
    domain: 'administration',
    description: 'Choisis un préfixe de 1 à 3 caractères ou modifie-le depuis le bouton ci-dessous.',
    fields,
    footer: spec.footer ?? 'n0mit GestionBot -Ext · préfixe',
  });
  const buttons: PanelButtonInput[] = [
    { id: 'cfg:btn:prefix', label: 'Changer préfixe', emoji: '✏️', style: 'primary' },
  ];
  if (opts.panelUrl) buttons.push({ url: opts.panelUrl, label: 'Panneau complet', emoji: '🌐', style: 'secondary' });
  return panelPayload(card, [buttonRow(buttons)]);
}

/** Panneau structuré pour une commande critique, licence ou préfixe. */
export function buildStructuredPanel(name: StructuredPanelCommand, spec: PanelSpecLike, opts: StructuredPanelOptions): PanelPayload {
  if (isOpsPanelCommand(name)) return buildOpsPanel(name, spec, opts);
  if (isModOwnerPanelCommand(name)) return buildModerationOwnerPanel(name, spec, opts);
  if (name === 'licence') return buildLicenceSpecPanel(spec, opts);
  if (name === 'prefixe') return buildPrefixeSpecPanel(spec, opts);
  return buildAdminPanel(name, spec, opts);
}

export interface LicenceSnapshotLike {
  state: string;
  message: string;
  reason?: string;
}

export function buildLicenceBlockPanel(snapshot: LicenceSnapshotLike): PanelPayload {
  const card = createPanelCard({
    title: 'Licence ' + snapshot.state,
    domain: 'owner',
    description: snapshot.message,
    fields: [{ name: 'Motif', value: snapshot.reason || 'Non précisé', inline: false }],
    footer: 'n0mit GestionBot -Ext · licence',
  });
  return panelPayload(card);
}

export function buildLicenceNoticePanel(title: string, description: string): PanelPayload {
  return panelPayload(createPanelCard({ title, domain: 'owner', description, footer: 'n0mit GestionBot -Ext · licence' }));
}

export function buildLicenceRevealPanel(botName: string, licence: string, plan: string, state: string): PanelPayload {
  const card = createPanelCard({
    title: 'Licence de ' + botName,
    domain: 'owner',
    description: 'Clé complète : \u0060' + licence + '\u0060',
    fields: [
      { name: 'Plan', value: plan, inline: true },
      { name: 'État', value: state, inline: true },
    ],
    footer: 'Message privé · ne partage pas cette clé',
  });
  return panelPayload(card);
}

/** Panneau historique de modération rapide, migré sur le socle commun. */
export function buildModPanel(): PanelPayload {
  const card = createPanelCard({
    title: 'Modération rapide',
    domain: 'moderation',
    description: 'Choisis un membre dans le menu ci-dessous, puis une sanction.',
    fields: [
      { name: 'Actions disponibles', value: 'Bannir · Expulser · Timeout 10 min · Avertir', inline: false },
      { name: 'Suivi', value: 'Chaque action est enregistrée dans le dossier du membre.', inline: false },
    ],
    footer: 'n0mit GestionBot -Ext · modération · réservé aux modérateurs',
  });
  return panelPayload(card, [userSelectRow({
    id: 'mod:target',
    placeholder: 'Choisir un membre',
    minValues: 1,
    maxValues: 1,
  })]);
}

export function modActionRow(userId: string): ReturnType<typeof buttonRow> {
  return buttonRow([
    { id: 'mod:act:ban:' + userId, label: 'Bannir', style: 'danger' },
    { id: 'mod:act:kick:' + userId, label: 'Expulser', style: 'danger' },
    { id: 'mod:act:timeout:' + userId, label: 'Timeout 10 min', style: 'secondary' },
    { id: 'mod:act:warn:' + userId, label: 'Avertir', style: 'primary' },
  ]);
}

export interface RoleChoiceLike {
  id: string;
  name: string;
}

/** Panneau historique de menu de rôles, migré sur le socle commun. */
export function buildRoleMenuPanel(roles: RoleChoiceLike[]): PanelPayload | null {
  const usable = roles
    .filter((role) => !isPlaceholderTestData(role.name, role.id))
    .slice(0, 25);
  if (!usable.length) return null;
  const card = createPanelCard({
    title: 'Rôles',
    domain: 'administration',
    description: 'Choisis un ou plusieurs rôles pour les recevoir, ou pour les retirer.',
    fields: [{ name: 'Rôles disponibles', value: String(usable.length), inline: true }],
    footer: 'n0mit GestionBot -Ext · rôles',
  });
  return panelPayload(card, [selectRow({
    id: 'rr:pick',
    placeholder: 'Choisir un rôle',
    minValues: 1,
    maxValues: Math.min(usable.length, ROLE_MENU_MAX_SELECT),
    options: usable.map((role) => ({
      value: role.id,
      label: role.name,
      description: 'Rôle du serveur · ' + role.name,
    })),
  })]);
}
