import { PermissionFlagsBits } from 'discord.js';
import { buttonRow, createPanelCard, panelPayload, type PanelButtonInput, type PanelField, type PanelPayload } from './panel-kit';
import { describeExtensionStatus, extensionStatusLabel, type ExtensionRuntime, type ExtensionRuntimeEntry, type ExtensionScope } from './extension-registry';
import { appEmoji, appEmojiPrefix } from './app-emoji-views';

export const EXTENSIONS_REFRESH_ID = 'ext:refresh';
export const EXTENSIONS_TOGGLE_PREFIX = 'ext:toggle:';
export const EXTENSIONS_API_ID = 'ext:api';
export const EXTENSIONS_API_TEST_PREFIX = 'ext:api:test:';

export interface ExtensionsPanelOptions {
  plan?: string | null;
  prefix?: string;
  scope?: ExtensionScope;
}

/** Owner du bot, owner du serveur ou manager (Gérer le serveur) uniquement. */
export function canManageExtensions(
  permissions: { has: (permission: bigint) => boolean } | null | undefined,
  userId: string,
  guildOwnerId: string,
  botOwnerId: string | null,
): boolean {
  if (userId === guildOwnerId) return true;
  if (botOwnerId && userId === botOwnerId) return true;
  return Boolean(permissions?.has(PermissionFlagsBits.ManageGuild));
}

export function extensionToggleId(id: string): string {
  return EXTENSIONS_TOGGLE_PREFIX + id;
}

export function parseExtensionToggleId(customId: string): string | null {
  if (!customId.startsWith(EXTENSIONS_TOGGLE_PREFIX)) return null;
  const id = customId.slice(EXTENSIONS_TOGGLE_PREFIX.length).trim();
  return id || null;
}

function shortName(entry: { id: string; name: string }): string {
  if (entry.id === 'partenariats') return 'Partenariats';
  if (entry.id === 'reglement') return 'reglement';
  const first = entry.name.split(/\s+/)[0] ?? entry.id;
  return first.slice(0, 12);
}

/** Libellé court, sans ellipse, toujours sous 23 caractères. */
export function toggleButtonLabel(entry: Pick<ExtensionRuntimeEntry, 'id' | 'name' | 'active'>): string {
  const verb = entry.active ? 'Couper' : 'Activer';
  let label = verb + ' ' + shortName(entry);
  if (label.length > 22) label = label.slice(0, 22).trim();
  return label;
}

function healthLine(entry: ExtensionRuntimeEntry): string {
  const parts = [describeExtensionStatus(entry)];
  if (entry.status === 'installed_default') parts.push(entry.active ? 'active' : 'désactivée');
  parts.push(entry.health.label);
  if (entry.commands.length) parts.push(entry.commands.length + ' commande(s)');
  return parts.join(' · ');
}

export function buildExtensionsPanel(runtime: ExtensionRuntime, options: ExtensionsPanelOptions = {}): PanelPayload {
  const entries = runtime.snapshot(options.scope);
  const quota = runtime.quota(options.plan ?? 'free', options.scope);
  const installed = entries.filter((entry) => entry.status === 'installed_default');
  const toggleable = entries.filter((entry) => entry.installed);
  const available = entries.filter((entry) => entry.status === 'available');
  const coming = entries.filter((entry) => entry.status === 'coming_soon');
  const invalid = entries.filter((entry) => entry.status === 'invalid');
  const active = installed.filter((entry) => entry.active);

  const fields: PanelField[] = [];
  fields.push({
    name: 'Installées',
    value: installed.length
      ? installed.map((entry) => (entry.active ? '🟢' : '🔴') + ' **' + entry.name + '** — ' + healthLine(entry)).join('\n')
      : 'Aucune extension installée.',
    inline: false,
  });
  fields.push({
    name: 'Disponibles',
    value: available.length
      ? available.map((entry) => '🧩 **' + entry.name + '** — Disponible · installation au premier usage (' + (quota.premium ? 'Premium' : 'quota Free') + ')').join('\n')
      : 'Aucune extension disponible.',
    inline: false,
  });
  fields.push({
    name: 'Bientôt disponible',
    value: coming.length
      ? coming.map((entry) => '⏳ **' + entry.name + '** — Bientôt disponible · non installable sans handler réel').join('\n')
      : 'Aucune extension annoncée.',
    inline: false,
  });
  fields.push({
    name: 'Invalide',
    value: invalid.length
      ? invalid.map((entry) => '⚠️ **' + entry.name + '** — Invalide' + (entry.error ? ' : ' + entry.error : '')).join('\n')
      : 'Aucune extension invalide.',
    inline: false,
  });
  fields.push({
    name: 'Quota',
    value: quota.premium
      ? 'Premium : extensions illimitées · ' + quota.used + ' installée(s) comptabilisée(s)'
      : 'Gratuit : ' + quota.used + ' / ' + String(quota.limit) + ' extension comptabilisée · Partenariats gratuite et hors quota Free · Veille des statuts soumise au quota',
    inline: false,
  });

  const card = createPanelCard({
    title: appEmoji('administration', '🧩') + ' Extensions · ' + active.length + ' active(s) / ' + installed.length + ' installée(s)',
    domain: 'owner',
    description: 'Panneau manager : active, désactive ou isole une extension sans interrompre le bot. Seules les extensions installées et actives sont visibles dans l’aide.',
    fields,
    footer: 'n0mit GestionBot -Ext · extensions · owner / manager',
  });

  const rows: PanelButtonInput[][] = [];
  let row: PanelButtonInput[] = [];
  for (const entry of toggleable) {
    row.push({
      id: extensionToggleId(entry.id),
      label: toggleButtonLabel(entry),
      emoji: entry.active ? '⏸️' : '▶️',
      style: entry.active ? 'secondary' : 'success',
    });
    if (row.length === 5) { rows.push(row); row = []; }
  }
  row.push({ id: EXTENSIONS_REFRESH_ID, label: 'Actualiser', emoji: '🔄', style: 'secondary' });
  rows.push(row);
  rows.push([
    { id: EXTENSIONS_API_ID, label: 'Etat API', emoji: '🔌', style: 'primary' },
    { id: EXTENSIONS_API_TEST_PREFIX + 'ai', label: 'Tester IA', emoji: '🧪', style: 'secondary' },
    { id: EXTENSIONS_API_TEST_PREFIX + 'blacklist', label: 'Tester Blacklist', emoji: '🧪', style: 'secondary' },
  ]);
  return panelPayload(card, rows.map((items) => buttonRow(items)));
}

export function extensionStatusBadges(runtime: ExtensionRuntime): string {
  const entries = runtime.snapshot();
  const badges = new Set<string>();
  for (const entry of entries) badges.add(extensionStatusLabel(entry.status));
  return [...badges].join(' · ');
}

export function extensionActionNotice(kind: 'enabled' | 'disabled' | 'invalid' | 'unavailable' | 'unchanged', name: string): string {
  if (kind === 'enabled') return appEmoji('administration', '✅') + ' ' + name + ' activée.';
  if (kind === 'disabled') return appEmoji('administration', '⏸️') + ' ' + name + ' désactivée : ses commandes sont masquées de l’aide et isolées.';
  if (kind === 'invalid') return appEmoji('moderation', '⚠️') + ' ' + name + ' est invalide : aucune action possible.';
  if (kind === 'unavailable') return appEmoji('administration', '⏳') + ' Bientôt disponible : aucune installation possible sans handler réel.';
  return appEmojiPrefix('administration') + 'Aucun changement.';
}
