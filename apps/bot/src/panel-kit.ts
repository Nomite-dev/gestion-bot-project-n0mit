import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ChannelSelectMenuBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  UserSelectMenuBuilder,
} from 'discord.js';
import { embedCharterColor, embedCharterTitle, type EmbedDomain } from './embed-charter';

export interface PanelField {
  name: string;
  value: string;
  inline?: boolean;
}

export interface PanelCardInput {
  title: string;
  description?: string;
  fields?: PanelField[];
  footer?: string;
  domain?: EmbedDomain;
  color?: number;
}

export interface PanelCard {
  title: string;
  description: string;
  fields: PanelField[];
  footer?: string;
  domain: EmbedDomain;
  color: number;
}

export interface PanelPayload {
  embeds: EmbedBuilder[];
  components: Array<ActionRowBuilder<any>>;
}

const THIRD_PARTY_SCHOOLS: RegExp[] = [
  /\b(?:G\.?\s*S\.?|Groupe\s+Scolaire)\s+Victor\s+Hugo\b/giu,
  /\bVictor\s+Hugo\b/giu,
  /\b(?:Lycée|Collège|École|Ecole|Institut|Gymnase)\s+[A-ZÉÈÀÂÎÔÛÇ][\p{L}'’.-]+(?:\s+[A-ZÉÈÀÂÎÔÛÇ][\p{L}'’.-]+){0,4}\b/gu,
];

const TEST_PLACEHOLDER = /^test\s*:\s*test$/i;

function clip(value: string, max: number): string {
  if (value.length <= max) return value;
  return value.slice(0, Math.max(0, max - 1)) + '…';
}

/** Retire une mention d’école tierce des textes générés par les panneaux. */
export function whitelabelText(text: unknown, fallback = ''): string {
  let out = String(text ?? '');
  for (const pattern of THIRD_PARTY_SCHOOLS) out = out.replace(pattern, 'Serveur communautaire');
  out = out.replace(/\btest\s*:\s*test\b/giu, '');
  // Conserve les paragraphes (\n\n) : seuls les espaces/tabulations sont normalises.
  out = out.replace(/[ \t]+/g, ' ').replace(/[ \t]+\n/g, '\n').trim();
  return out || fallback;
}

export function containsThirdPartySchool(text: unknown): boolean {
  const value = String(text ?? '');
  return THIRD_PARTY_SCHOOLS.some((pattern) => {
    pattern.lastIndex = 0;
    return pattern.test(value);
  });
}

/** Une option « test : test » ne doit jamais être affichée dans un panneau. */
export function isPlaceholderTestData(...values: unknown[]): boolean {
  return values.some((value) => TEST_PLACEHOLDER.test(String(value ?? '').trim()));
}

/** Retire les champs dont le nom ou la valeur est un jeu de données de test. */
export function normalizePanelFields(fields: PanelField[] | undefined): PanelField[] {
  return (fields ?? []).filter((field) => !isPlaceholderTestData(field.name, field.value));
}

export function createPanelCard(input: PanelCardInput): PanelCard {
  const domain = input.domain ?? 'general';
  const rawTitle = whitelabelText(input.title) || 'Panneau';
  const title = domain === 'general' ? rawTitle : embedCharterTitle(domain, rawTitle);
  const description = clip(whitelabelText(input.description), 4096);
  const fields = normalizePanelFields(input.fields).map((field) => ({
    name: clip(whitelabelText(field.name, 'Information'), 256),
    value: clip(whitelabelText(field.value) || '-', 1024),
    ...(field.inline === undefined ? {} : { inline: field.inline }),
  }));
  const footer = input.footer ? clip(whitelabelText(input.footer), 2048) : undefined;
  return {
    title,
    description,
    fields,
    ...(footer ? { footer } : {}),
    domain,
    color: input.color ?? embedCharterColor(domain),
  };
}

export function renderPanelCard(card: PanelCard): EmbedBuilder {
  const embed = new EmbedBuilder().setColor(card.color).setTitle(card.title).setTimestamp();
  if (card.description) embed.setDescription(card.description);
  if (card.fields.length) embed.addFields(card.fields);
  if (card.footer) embed.setFooter({ text: card.footer });
  return embed;
}

/** Identifiants de composants présents dans des lignes déjà construites. */
export function customIdsOf(components: Array<ActionRowBuilder<any>>): string[] {
  const ids: string[] = [];
  for (const row of components) {
    const json = row.toJSON() as { components?: Array<{ custom_id?: string }> };
    for (const component of json.components ?? []) {
      if (component.custom_id) ids.push(component.custom_id);
    }
  }
  return ids;
}

/** Détecte toute collision de custom_id dans un même message (Discord 50035). */
export function duplicateCustomIds(components: Array<ActionRowBuilder<any>>): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const id of customIdsOf(components)) {
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  return [...duplicates];
}

/** Filet de sécurité central : retire les doublons de custom_id avant envoi Discord. */
export function dedupeComponentRows<T extends ActionRowBuilder<any>>(rows: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const row of rows) {
    const live = row as unknown as { components?: Array<{ toJSON?: () => { custom_id?: string }; custom_id?: string }> };
    const list = Array.isArray(live.components) ? live.components : [];
    const kept = list.filter((component) => {
      const id = component?.toJSON?.().custom_id ?? component?.custom_id;
      if (!id) return true;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    if (!kept.length) continue;
    if (kept.length !== list.length) live.components = kept;
    out.push(row);
  }
  return out;
}

export function panelPayload(card: PanelCard, components: Array<ActionRowBuilder<any>> = []): PanelPayload {
  return { embeds: [renderPanelCard(card)], components: dedupeComponentRows(components) };
}

export interface PanelSelectOptionInput {
  value: string;
  label: string;
  description?: string;
  emoji?: string;
  default?: boolean;
  disabled?: boolean;
}

export interface PanelSelectInput {
  id: string;
  placeholder: string;
  options: PanelSelectOptionInput[];
  minValues?: number;
  maxValues?: number;
  disabled?: boolean;
  includeTestPlaceholder?: boolean;
}

/** Sélecteur Discord avec descriptions, plafonné à 25 entrées et filtré des données de test. */
export function createSelectMenu(input: PanelSelectInput): StringSelectMenuBuilder {
  const options = input.options
    .filter((option) => input.includeTestPlaceholder || !isPlaceholderTestData(option.label, option.value, option.description))
    .slice(0, 25);
  const menu = new StringSelectMenuBuilder()
    .setCustomId(input.id)
    .setPlaceholder(clip(whitelabelText(input.placeholder) || 'Choisir', 150));
  if (input.minValues !== undefined) menu.setMinValues(input.minValues);
  if (input.maxValues !== undefined) menu.setMaxValues(input.maxValues);
  if (input.disabled) menu.setDisabled(true);
  if (options.length) {
    menu.addOptions(
      options.map((option) => {
        const built = new StringSelectMenuOptionBuilder()
          .setLabel(clip(whitelabelText(option.label, 'Option'), 100))
          .setValue(option.value)
          .setDefault(Boolean(option.default));
        if (option.description) built.setDescription(clip(whitelabelText(option.description), 100));
        if (option.emoji) built.setEmoji(option.emoji);
        return built;
      }),
    );
  }
  return menu;
}

export function selectRow(input: PanelSelectInput): ActionRowBuilder<StringSelectMenuBuilder> {
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(createSelectMenu(input));
}

export interface PanelChannelSelectInput {
  id: string;
  placeholder: string;
  minValues?: number;
  maxValues?: number;
  disabled?: boolean;
}

/** Sélecteur de salon Discord, pour choisir un salon sans saisie manuelle. */
export function createChannelSelectMenu(input: PanelChannelSelectInput): ChannelSelectMenuBuilder {
  const menu = new ChannelSelectMenuBuilder()
    .setCustomId(input.id)
    .setPlaceholder(clip(whitelabelText(input.placeholder) || 'Choisir un salon', 150));
  if (input.minValues !== undefined) menu.setMinValues(input.minValues);
  if (input.maxValues !== undefined) menu.setMaxValues(input.maxValues);
  if (input.disabled) menu.setDisabled(true);
  return menu;
}

export function channelSelectRow(input: PanelChannelSelectInput): ActionRowBuilder<ChannelSelectMenuBuilder> {
  return new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(createChannelSelectMenu(input));
}

export interface PanelUserSelectInput {
  id: string;
  placeholder: string;
  minValues?: number;
  maxValues?: number;
  disabled?: boolean;
}

/** Sélecteur d'utilisateur Discord, pour les panneaux d'action ciblés. */
export function createUserSelectMenu(input: PanelUserSelectInput): UserSelectMenuBuilder {
  const menu = new UserSelectMenuBuilder()
    .setCustomId(input.id)
    .setPlaceholder(clip(whitelabelText(input.placeholder) || 'Choisir un membre', 150));
  if (input.minValues !== undefined) menu.setMinValues(input.minValues);
  if (input.maxValues !== undefined) menu.setMaxValues(input.maxValues);
  if (input.disabled) menu.setDisabled(true);
  return menu;
}

export function userSelectRow(input: PanelUserSelectInput): ActionRowBuilder<UserSelectMenuBuilder> {
  return new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(createUserSelectMenu(input));
}

export type PanelButtonStyle = 'primary' | 'secondary' | 'success' | 'danger';

export interface PanelButtonInput {
  id?: string;
  url?: string;
  label: string;
  emoji?: string;
  style?: PanelButtonStyle;
  disabled?: boolean;
}

function buttonStyle(style: PanelButtonStyle | undefined): ButtonStyle {
  if (style === 'primary') return ButtonStyle.Primary;
  if (style === 'success') return ButtonStyle.Success;
  if (style === 'danger') return ButtonStyle.Danger;
  return ButtonStyle.Secondary;
}

export function createButton(input: PanelButtonInput): ButtonBuilder {
  const button = new ButtonBuilder();
  if (input.url) {
    button.setURL(input.url);
    button.setStyle(ButtonStyle.Link);
  } else {
    button.setCustomId(String(input.id ?? '').slice(0, 100));
    button.setStyle(buttonStyle(input.style));
  }
  button.setLabel(clip(whitelabelText(input.label, 'Action'), 80));
  if (input.emoji) button.setEmoji(input.emoji);
  if (input.disabled) button.setDisabled(true);
  return button;
}

export function buttonRow(inputs: PanelButtonInput[]): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(...inputs.slice(0, 5).map(createButton));
}

/** Groupe les boutons par lignes de cinq au maximum. */
export function buttonRows(inputs: PanelButtonInput[], perRow = 5): Array<ActionRowBuilder<ButtonBuilder>> {
  const size = Math.max(1, Math.min(5, Math.floor(perRow)));
  const rows: Array<ActionRowBuilder<ButtonBuilder>> = [];
  for (let index = 0; index < inputs.length; index += size) {
    rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(...inputs.slice(index, index + size).map(createButton)));
  }
  return rows;
}

export interface Page<T> {
  items: T[];
  page: number;
  pages: number;
  pageSize: number;
  total: number;
  start: number;
  end: number;
  hasPrev: boolean;
  hasNext: boolean;
}

export function paginate<T>(items: T[], page = 0, pageSize = 10): Page<T> {
  const size = Math.max(1, Math.floor(pageSize));
  const pages = Math.max(1, Math.ceil(items.length / size));
  const requested = Number.isFinite(page) ? Math.floor(page) : 0;
  const current = Math.min(Math.max(0, requested), pages - 1);
  const start = current * size;
  const slice = items.slice(start, start + size);
  return {
    items: slice,
    page: current,
    pages,
    pageSize: size,
    total: items.length,
    start,
    end: start + slice.length,
    hasPrev: current > 0,
    hasNext: current < pages - 1,
  };
}

export interface PaginationButtonOptions {
  first?: string;
  prev?: string;
  next?: string;
  last?: string;
  pageLabel?: (page: number, pages: number) => string;
}

export function paginationButtons(
  state: Pick<Page<unknown>, 'page' | 'pages' | 'hasPrev' | 'hasNext'>,
  idForPage: (page: number) => string,
  options: PaginationButtonOptions = {},
): PanelButtonInput[] {
  const page = Math.min(Math.max(0, state.page), Math.max(0, state.pages - 1));
  const lastPage = Math.max(0, state.pages - 1);
  const target = (value: number) => Math.min(Math.max(0, value), lastPage);
  // Discord interdit deux composants avec le meme custom_id dans un message
  // (COMPONENT_CUSTOM_ID_DUPLICATED, code 50035). Chaque bouton recoit donc son
  // creneau en suffixe, et le numero de page reste en 4e segment pour les routeurs.
  return [
    { id: idForPage(0) + ':first', label: options.first ?? 'Première page', emoji: '⏮️', style: 'secondary', disabled: page === 0 },
    { id: idForPage(target(page - 1)) + ':prev', label: options.prev ?? 'Précédent', emoji: '◀️', style: 'secondary', disabled: !state.hasPrev },
    { id: idForPage(page) + ':page', label: options.pageLabel ? options.pageLabel(page + 1, state.pages) : 'Page ' + (page + 1) + '/' + state.pages, style: 'secondary', disabled: true },
    { id: idForPage(target(page + 1)) + ':next', label: options.next ?? 'Suivant', emoji: '▶️', style: 'secondary', disabled: !state.hasNext },
    { id: idForPage(lastPage) + ':last', label: options.last ?? 'Dernière page', emoji: '⏭️', style: 'secondary', disabled: page >= lastPage },
  ];
}

export function paginationRow(
  state: Pick<Page<unknown>, 'page' | 'pages' | 'hasPrev' | 'hasNext'>,
  idForPage: (page: number) => string,
  options: PaginationButtonOptions = {},
): ActionRowBuilder<ButtonBuilder> {
  return buttonRow(paginationButtons(state, idForPage, options));
}
