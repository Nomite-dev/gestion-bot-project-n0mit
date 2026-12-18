import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
} from 'discord.js';

export interface ConfigState {
  prefix: string;
  botName: string;
  plan: string;
  licence: string;
  panelUrl: string;
  automod: boolean;
  onboarded: boolean;
  welcomeChannelId: string | null;
  logChannelId: string | null;
  autoRoleId: string | null;
}

const RUBRICS: Array<{ id: string; label: string; emoji: string; description: string }> = [
  { id: 'prefixe', label: 'Prefixe', emoji: '⌨️', description: 'Le signe tape avant chaque commande' },
  { id: 'accueil', label: 'Bienvenue et departs', emoji: '👋', description: 'Message d accueil, salon, autorole' },
  { id: 'logs', label: 'Journal', emoji: '📋', description: 'Salon qui recoit les actions du bot' },
  { id: 'automod', label: 'Automod', emoji: '🤖', description: 'Invitations et spam supprimes' },
  { id: 'roles', label: 'Roles', emoji: '👥', description: 'Autorole et roles a reaction' },
  { id: 'tickets', label: 'Tickets', emoji: '🎫', description: 'Assistance et fermeture' },
  { id: 'tirages', label: 'Tirages', emoji: '🎉', description: 'Giveaways et gagnants' },
  { id: 'modules', label: 'Modules', emoji: '🧩', description: 'Activer ou couper des familles' },
  { id: 'licence', label: 'Licence et plan', emoji: '🔑', description: 'Cle du bot et offre' },
];

export function buildConfig(state: ConfigState, rubric?: string) {
  const chosen = RUBRICS.find((r) => r.id === rubric) ?? RUBRICS[0]!;
  const lines: string[] = [];
  if (chosen.id === 'prefixe') {
    lines.push('Prefixe actuel : **' + state.prefix + '**');
    lines.push('Change le avec /prefixe <signe>, ou depuis le panneau.');
  } else if (chosen.id === 'accueil') {
    lines.push('Salon d accueil : ' + (state.welcomeChannelId ? '<#' + state.welcomeChannelId + '>' : 'non defini'));
    lines.push('Autorole : ' + (state.autoRoleId ? '<@&' + state.autoRoleId + '>' : 'aucun'));
    lines.push('Reglage en un clic dans le panneau, onglet Serveurs puis Configurer.');
  } else if (chosen.id === 'logs') {
    lines.push('Salon de journal : ' + (state.logChannelId ? '<#' + state.logChannelId + '>' : 'non defini'));
    lines.push('Le journal recoit arrivees, departs, messages supprimes et modifies.');
  } else if (chosen.id === 'automod') {
    lines.push('Automod : ' + (state.automod ? '**actif**' : '**coupe**'));
    lines.push('Il supprime les invitations Discord et le spam de messages.');
  } else if (chosen.id === 'roles') {
    lines.push('Autorole et roles a reaction se reglent dans le panneau, onglet Serveurs.');
  } else if (chosen.id === 'tickets') {
    lines.push('Tickets : /ticket ouvre un salon prive, /close le ferme.');
    lines.push('Les tickets ouverts sont listes dans l onglet Communaute du panneau.');
  } else if (chosen.id === 'tirages') {
    lines.push('Tirages : /giveaway duree prix gagnants. La cloture est automatique.');
  } else if (chosen.id === 'modules') {
    lines.push('Chaque famille peut etre coupee sans redemarrer le bot.');
    lines.push('Panneau, page du bot, section Modules.');
  } else {
    lines.push('Licence : **' + state.licence + '**');
    lines.push('Plan : **' + state.plan + '**');
  }
  lines.push('');
  lines.push('Panneau complet : ' + state.panelUrl);

  const embed = new EmbedBuilder()
    .setColor(0x2f62f0)
    .setTitle('Configuration de ' + state.botName)
    .setDescription(lines.join('\n'))
    .setFooter({ text: 'Rubrique : ' + chosen.label });

  const menu = new StringSelectMenuBuilder()
    .setCustomId('cfg:rubric')
    .setPlaceholder('Ouvrir une rubrique')
    .addOptions(
      RUBRICS.map((r) =>
        new StringSelectMenuOptionBuilder()
          .setLabel((r.emoji + ' ' + r.label).slice(0, 100))
          .setValue(r.id)
          .setDescription(r.description.slice(0, 100))
          .setDefault(r.id === chosen.id),
      ),
    );

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('cfg:toggle:automod').setLabel(state.automod ? 'Couper l automod' : 'Activer l automod').setStyle(state.automod ? ButtonStyle.Danger : ButtonStyle.Success),
    new ButtonBuilder().setCustomId('cfg:refresh').setLabel('Rafraichir').setStyle(ButtonStyle.Secondary),
  );

  return { embeds: [embed], components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu), row] };
}

export const CONFIG_RUBRICS = RUBRICS;
