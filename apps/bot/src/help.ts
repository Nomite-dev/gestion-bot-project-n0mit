import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  type GuildMember,
} from 'discord.js';
import { COMMANDS, type Command } from './commands';

export const PAGE_SIZE = 6;

export interface HelpContext {
  prefix: string;
  plan: string;
  licence: string;
  member: GuildMember | null;
  enabledCategories: Set<string>;
}

function visible(ctx: HelpContext): Command[] {
  return COMMANDS.filter((c) => {
    if (!ctx.enabledCategories.has(c.category)) return false;
    if (c.permission && !(ctx.member?.permissions.has(c.permission) ?? false)) return false;
    return true;
  });
}

function categoriesOf(list: Command[]): string[] {
  const out: string[] = [];
  for (const c of list) if (!out.includes(c.category)) out.push(c.category);
  return out;
}

export function helpCategories(ctx: HelpContext): string[] {
  return categoriesOf(visible(ctx));
}

/** Construit une page d aide coherente pour le prefixe et pour le slash. */
export function buildHelp(ctx: HelpContext, category?: string, page = 0) {
  const allowed = visible(ctx);
  const cats = categoriesOf(allowed);
  const chosen = category && cats.includes(category) ? category : (cats[0] ?? 'Utilite');
  const list = allowed.filter((c) => c.category === chosen);
  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const index = Math.min(Math.max(page, 0), pages - 1);
  const slice = list.slice(index * PAGE_SIZE, index * PAGE_SIZE + PAGE_SIZE);

  const lines = slice.map((c) => '\u0060' + ctx.prefix + c.name + '\u0060  /' + c.name + '  -  ' + c.description);
  const embed = new EmbedBuilder()
    .setColor(0x2f62f0)
    .setTitle('Aide - ' + chosen + '  (' + (index + 1) + '/' + pages + ')')
    .setDescription(lines.join('\n') || 'Aucune commande accessible ici.')
    .setFooter({ text: list.length + ' commandes dans ' + chosen + ' - ' + allowed.length + ' accessibles - plan ' + ctx.plan });

  const menu = new StringSelectMenuBuilder()
    .setCustomId('aide:cat')
    .setPlaceholder('Choisir une categorie')
    .addOptions(
      cats.slice(0, 25).map((c) =>
        new StringSelectMenuOptionBuilder()
          .setLabel(c + ' (' + allowed.filter((x) => x.category === c).length + ')')
          .setValue(c)
          .setDefault(c === chosen),
      ),
    );

  const nav = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('aide:nav:' + chosen + ':' + (index - 1)).setLabel('Precedent').setStyle(ButtonStyle.Secondary).setDisabled(index <= 0),
    new ButtonBuilder().setCustomId('aide:info').setLabel(chosen + ' ' + (index + 1) + '/' + pages).setStyle(ButtonStyle.Secondary).setDisabled(true),
    new ButtonBuilder().setCustomId('aide:nav:' + chosen + ':' + (index + 1)).setLabel('Suivant').setStyle(ButtonStyle.Primary).setDisabled(index >= pages - 1),
  );

  return {
    embeds: [embed],
    components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu), nav],
  };
}

/** Une ligne par commande, utile pour une recherche texte dans l aide. */
export function searchHelp(ctx: HelpContext, query: string) {
  const q = query.toLowerCase();
  const allowed = visible(ctx);
  const hits = allowed.filter((c) => c.name.includes(q) || c.description.toLowerCase().includes(q));
  const embed = new EmbedBuilder()
    .setColor(0x2f62f0)
    .setTitle('Recherche : ' + query.slice(0, 60))
    .setDescription(hits.slice(0, 20).map((c) => '\u0060' + ctx.prefix + c.name + '\u0060  -  ' + c.description).join('\n') || 'Aucun resultat.');
  return { embeds: [embed] };
}
