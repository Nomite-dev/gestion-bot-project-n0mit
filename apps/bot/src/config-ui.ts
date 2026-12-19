import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  EmbedBuilder,
  RoleSelectMenuBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
} from 'discord.js';

export interface AutomodRulesView {
  invites: boolean;
  links: boolean;
  mentions: number;
  words: string[];
  exemptRoles: string[];
}

export interface AntiraidView {
  enabled: boolean;
  joinsPerMinute: number;
}

export interface ConfigState {
  prefix: string;
  botName: string;
  plan: string;
  licence: string;
  licenceSince: string;
  automod: boolean;
  welcomeChannelId: string | null;
  welcomeText: string | null;
  logChannelId: string | null;
  autoRoleId: string | null;
  tickets: number;
  giveaways: number;
  levels: number;
  modules: Record<string, boolean>;
  automodRules: AutomodRulesView;
  antiraid: AntiraidView;
  logFlags: { messages: boolean; members: boolean; salons: boolean; moderation: boolean };
  xp: { min: number; max: number };
}

export const CONFIG_RUBRICS = [
  { id: 'prefixe', label: 'Prefixe', emoji: '⌨️', description: 'Le signe tape avant chaque commande' },
  { id: 'accueil', label: 'Bienvenue et departs', emoji: '👋', description: 'Salon, texte d accueil, autorole' },
  { id: 'logs', label: 'Journal', emoji: '📋', description: 'Salon qui recoit les actions du bot' },
  { id: 'automod', label: 'Automod', emoji: '🤖', description: 'Invitations, liens, mots, mentions' },
  { id: 'antiraid', label: 'Antiraid', emoji: '🚨', description: 'Alerte en cas d arrivees massives' },
  { id: 'modules', label: 'Modules', emoji: '🧩', description: 'Activer ou couper accueil, journal, niveaux, tickets' },
  { id: 'tickets', label: 'Tickets', emoji: '🎫', description: 'Assistance et fermeture' },
  { id: 'tirages', label: 'Tirages', emoji: '🎉', description: 'Giveaways et gagnants' },
  { id: 'niveaux', label: 'Niveaux', emoji: '📊', description: 'XP par message et classement' },
  { id: 'licence', label: 'Licence et plan', emoji: '🔑', description: 'Cle du bot et offre' },
];

function row(...items: unknown[]) {
  return new ActionRowBuilder<any>().addComponents(...items as any[]);
}

export function buildConfig(state: ConfigState, rubric = 'prefixe') {
  const chosen = CONFIG_RUBRICS.find((r) => r.id === rubric) ?? CONFIG_RUBRICS[0]!;
  const lines: string[] = [];
  const components: any[] = [];

  if (chosen.id === 'prefixe') {
    lines.push('Prefixe actuel : **' + state.prefix + '**');
    lines.push('S applique au prefixe et aux alias (pic, clear, warn...).');
    components.push(row(new ButtonBuilder().setCustomId('cfg:btn:prefix').setLabel('Changer le prefixe').setStyle(ButtonStyle.Primary)));
  } else if (chosen.id === 'accueil') {
    lines.push('Salon d accueil : ' + (state.welcomeChannelId ? '<#' + state.welcomeChannelId + '>' : '**non defini**'));
    lines.push('Autorole : ' + (state.autoRoleId ? '<@&' + state.autoRoleId + '>' : '**aucun**'));
    lines.push('Texte : ' + (state.welcomeText ? state.welcomeText.slice(0, 120) : '**par defaut**'));
    lines.push('');
    lines.push('Variables du texte : {membre}, {serveur}, {membres}.');
    components.push(row(new ChannelSelectMenuBuilder().setCustomId('cfg:ch:welcome').setPlaceholder('Salon d accueil').setMinValues(0).setMaxValues(1)));
    components.push(row(new ChannelSelectMenuBuilder().setCustomId('cfg:ch:log').setPlaceholder('Salon de journal').setMinValues(0).setMaxValues(1)));
    components.push(row(new RoleSelectMenuBuilder().setCustomId('cfg:role:auto').setPlaceholder('Role automatique a l arrivee').setMinValues(0).setMaxValues(1)));
    components.push(row(new ButtonBuilder().setCustomId('cfg:btn:welcometext').setLabel('Modifier le texte d accueil').setStyle(ButtonStyle.Secondary)));
  } else if (chosen.id === 'logs') {
    const lf = state.logFlags;
    lines.push('Salon de journal : ' + (state.logChannelId ? '<#' + state.logChannelId + '>' : '**non defini**'));
    lines.push('');
    lines.push((lf.members ? '🟢' : '🔴') + '  Arrivees et departs');
    lines.push((lf.messages ? '🟢' : '🔴') + '  Messages supprimes et modifies');
    lines.push((lf.salons ? '🟢' : '🔴') + '  Salons et roles crees ou supprimes');
    lines.push((lf.moderation ? '🟢' : '🔴') + '  Sanctions et actions de moderation');
    components.push(row(new ChannelSelectMenuBuilder().setCustomId('cfg:ch:log').setPlaceholder('Choisir le salon de journal').setMinValues(0).setMaxValues(1)));
    components.push(row(
      new ButtonBuilder().setCustomId('cfg:lg:members').setLabel('Membres').setStyle(lf.members ? ButtonStyle.Primary : ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('cfg:lg:messages').setLabel('Messages').setStyle(lf.messages ? ButtonStyle.Primary : ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('cfg:lg:salons').setLabel('Salons').setStyle(lf.salons ? ButtonStyle.Primary : ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('cfg:lg:moderation').setLabel('Moderation').setStyle(lf.moderation ? ButtonStyle.Primary : ButtonStyle.Secondary),
    ));
  } else if (chosen.id === 'automod') {
    const r = state.automodRules;
    lines.push('Automod : ' + (state.automod ? '**actif**' : '**coupe**'));
    lines.push('');
    lines.push((r.invites ? '🟢' : '🔴') + '  Invitations Discord');
    lines.push((r.links ? '🟢' : '🔴') + '  Liens externes');
    lines.push('🔢  Mentions maximum : **' + r.mentions + '**');
    lines.push('🚫  Mots interdits : **' + r.words.length + '**' + (r.words.length ? ' (' + r.words.slice(0, 6).join(', ') + ')' : ''));
    lines.push('🛡️  Roles exemptes : **' + r.exemptRoles.length + '**');
    lines.push('');
    lines.push('Le spam de 6 messages en 5 secondes reste filtre.');
    components.push(row(
      new ButtonBuilder().setCustomId('cfg:toggle:automod').setLabel(state.automod ? 'Couper l automod' : 'Activer l automod').setStyle(state.automod ? ButtonStyle.Danger : ButtonStyle.Success),
      new ButtonBuilder().setCustomId('cfg:am:invites').setLabel('Invitations').setStyle(r.invites ? ButtonStyle.Primary : ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('cfg:am:links').setLabel('Liens').setStyle(r.links ? ButtonStyle.Primary : ButtonStyle.Secondary),
    ));
    components.push(row(
      new ButtonBuilder().setCustomId('cfg:am:mentions').setLabel('Seuil de mentions').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('cfg:am:words').setLabel('Mots interdits').setStyle(ButtonStyle.Secondary),
    ));
    components.push(row(new RoleSelectMenuBuilder().setCustomId('cfg:am:exempt').setPlaceholder('Roles exemptes').setMinValues(0).setMaxValues(5)));
  } else if (chosen.id === 'antiraid') {
    lines.push('Protection antiraid : ' + (state.antiraid.enabled ? '**active**' : '**coupee**'));
    lines.push('Seuil : **' + state.antiraid.joinsPerMinute + '** arrivees en une minute');
    lines.push('');
    lines.push('Au declenchement : alerte dans le salon de journal et evenement dans le panneau.');
    components.push(row(
      new ButtonBuilder().setCustomId('cfg:ar:toggle').setLabel(state.antiraid.enabled ? 'Couper l antiraid' : 'Activer l antiraid').setStyle(state.antiraid.enabled ? ButtonStyle.Danger : ButtonStyle.Success),
      new ButtonBuilder().setCustomId('cfg:ar:threshold').setLabel('Changer le seuil').setStyle(ButtonStyle.Secondary),
    ));
  } else if (chosen.id === 'modules') {
    const list: Array<[string, string]> = [['accueil', 'Accueil et departs'], ['journal', 'Journal'], ['niveaux', 'Niveaux'], ['tickets', 'Tickets']];
    lines.push('Chaque module se coupe et se rallume immediatement, sans redemarrage.');
    lines.push('');
    for (const [key, label] of list) lines.push((state.modules[key] === false ? '🔴' : '🟢') + '  ' + label);
    components.push(row(...list.map(([key, label]) =>
      new ButtonBuilder().setCustomId('cfg:mod:' + key).setLabel((state.modules[key] === false ? 'Activer ' : 'Couper ') + label).setStyle(state.modules[key] === false ? ButtonStyle.Success : ButtonStyle.Secondary),
    ).slice(0, 1)));
    components.push(row(...list.slice(1).map(([key, label]) =>
      new ButtonBuilder().setCustomId('cfg:mod:' + key).setLabel((state.modules[key] === false ? 'Activer ' : 'Couper ') + label).setStyle(state.modules[key] === false ? ButtonStyle.Success : ButtonStyle.Secondary),
    )));
  } else if (chosen.id === 'tickets') {
    lines.push('Tickets ouverts : **' + state.tickets + '**');
    lines.push('Ouverture : /ticket. Fermeture : /close, avec transcription dans le journal.');
    lines.push('Chaque ticket cree un salon prive visible par l auteur et le staff.');
    components.push(row(new ButtonBuilder().setCustomId('cfg:btn:ticketpanel').setLabel('Publier le panneau de tickets ici').setStyle(ButtonStyle.Primary)));
  } else if (chosen.id === 'tirages') {
    lines.push('Tirages en cours : **' + state.giveaways + '**');
    lines.push('Creation : /giveaway duree prix gagnants. Cloture automatique a l echeance.');
  } else if (chosen.id === 'niveaux') {
    lines.push('Membres suivis : **' + state.levels + '**');
    lines.push('XP par message : **' + state.xp.min + ' a ' + state.xp.max + '**');
    lines.push('Antispam : un gain par 60 secondes et par membre.');
    lines.push('/niveau pour son rang, /topniveau pour le classement.');
    components.push(row(
      new ButtonBuilder().setCustomId('cfg:nv:min').setLabel('Gain minimum').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('cfg:nv:max').setLabel('Gain maximum').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('cfg:mod:niveaux').setLabel(state.modules.niveaux ? 'Couper les niveaux' : 'Activer les niveaux').setStyle(state.modules.niveaux ? ButtonStyle.Danger : ButtonStyle.Success),
    ));
  } else {
    lines.push('Licence : **' + state.licence + '**');
    lines.push('Plan : **' + state.plan + '**');
    lines.push('Session demarree le : **' + state.licenceSince + '**');
    lines.push('Expiration : **aucune** (licence perpetuelle)');
    lines.push('Bot : **' + state.botName + '**');
    lines.push('');
    lines.push('Les modules se coupent dans la rubrique Modules.');
  }

  const embed = new EmbedBuilder()
    .setColor(0x2f62f0)
    .setTitle('Configuration de ' + state.botName + ' - ' + chosen.emoji + ' ' + chosen.label)
    .setDescription(lines.join('\n'))
    .setFooter({ text: 'Tout se regle ici, sans quitter Discord' });

  const menu = new StringSelectMenuBuilder()
    .setCustomId('cfg:rubric')
    .setPlaceholder('Ouvrir une rubrique')
    .addOptions(
      CONFIG_RUBRICS.map((r) =>
        new StringSelectMenuOptionBuilder()
          .setLabel((r.emoji + ' ' + r.label).slice(0, 100))
          .setValue(r.id)
          .setDescription(r.description.slice(0, 100))
          .setDefault(r.id === chosen.id),
      ),
    );

  return { embeds: [embed], components: [row(menu), ...components] };
}
