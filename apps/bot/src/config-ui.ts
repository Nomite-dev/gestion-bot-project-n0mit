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
  ticketCategoryId: string | null;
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
  { id: 'apercu', label: 'Vue dâensemble', emoji: 'ð ', description: 'Ce qui est prÃªt, ce qui manque encore' },
  { id: 'prefixe', label: 'PrÃ©fixe', emoji: 'â¨ï¸', description: 'Le signe tapÃ© avant chaque commande' },
  { id: 'accueil', label: 'Bienvenue et dÃ©parts', emoji: 'ð', description: 'Salon, texte dâaccueil, autorole' },
  { id: 'logs', label: 'Journal', emoji: 'ð', description: 'Salon qui reÃ§oit les actions du bot' },
  { id: 'automod', label: 'Automod', emoji: 'ð¤', description: 'Invitations, liens, mots, mentions' },
  { id: 'antiraid', label: 'Antiraid', emoji: 'ð¨', description: 'Alerte en cas dâarrivÃ©es massives' },
  { id: 'modules', label: 'Modules', emoji: 'ð§©', description: 'Activer ou couper accueil, journal, niveaux, tickets' },
  { id: 'tickets', label: 'Tickets', emoji: 'ð«', description: 'Assistance, panneau et suivi' },
  { id: 'tirages', label: 'Tirages', emoji: 'ð', description: 'Giveaways et gagnants' },
  { id: 'niveaux', label: 'Niveaux', emoji: 'ð', description: 'XP par message et classement' },
  { id: 'licence', label: 'Licence et plan', emoji: 'ð', description: 'ClÃ© du bot et offre' },
];

function row(...items: unknown[]) {
  return new ActionRowBuilder<any>().addComponents(...items as any[]);
}

type Check = { ok: boolean; text: string };

/** Les huit rÃ©glages qui font un serveur prÃªt, dans lâordre oÃ¹ on les rÃ¨gle. */
export function setupChecks(state: ConfigState): Check[] {
  const actifs = Object.values(state.modules).filter((v) => v !== false).length;
  const total = Object.keys(state.modules).length;
  return [
    { ok: !!state.prefix, text: 'PrÃ©fixe : ' + (state.prefix || 'aucun') },
    { ok: !!state.welcomeChannelId, text: 'Salon dâaccueil : ' + (state.welcomeChannelId ? '<#' + state.welcomeChannelId + '>' : 'non dÃ©fini') },
    { ok: !!state.logChannelId, text: 'Journal : ' + (state.logChannelId ? '<#' + state.logChannelId + '>' : 'non dÃ©fini') },
    { ok: !!state.autoRoleId, text: 'Autorole : ' + (state.autoRoleId ? '<@&' + state.autoRoleId + '>' : 'aucun') },
    { ok: state.automod, text: 'Automod : ' + (state.automod ? 'actif' : 'coupÃ©') },
    { ok: state.antiraid.enabled, text: 'Antiraid : ' + (state.antiraid.enabled ? 'actif, seuil ' + state.antiraid.joinsPerMinute + ' par minute' : 'coupÃ©') },
    { ok: actifs === total && total > 0, text: 'Modules : ' + actifs + ' sur ' + total + ' actifs' },
    { ok: !!state.ticketCategoryId, text: 'CatÃ©gorie des tickets : ' + (state.ticketCategoryId ? 'dÃ©finie' : 'racine du serveur') },
  ];
}

export function buildConfig(state: ConfigState, rubric = 'apercu') {
  const chosen = CONFIG_RUBRICS.find((r) => r.id === rubric) ?? CONFIG_RUBRICS[0]!;
  const checks = setupChecks(state);
  const faits = checks.filter((c) => c.ok).length;
  const lines: string[] = [];
  const components: any[] = [];

  if (chosen.id === 'apercu') {
    lines.push('**' + faits + ' rÃ©glages sur ' + checks.length + ' sont en place.**');
    lines.push('');
    for (const c of checks) lines.push((c.ok ? 'â' : 'â ï¸') + '  ' + c.text);
    lines.push('');
    if (faits < checks.length) {
      const manquants = checks.filter((c) => !c.ok).map((c) => c.text.split(' :')[0]).join(', ');
      lines.push('Ã complÃ©ter : **' + manquants + '**.');
      lines.push('Choisis la rubrique correspondante dans le menu ci-dessous, chaque changement sâapplique aussitÃ´t.');
    } else {
      lines.push('Tout est rÃ©glÃ©. Le bot fonctionne sans autre intervention.');
    }
    lines.push('');
    lines.push('Version 0.1.1 Â· licence ' + state.licence + ' Â· plan ' + state.plan);
  } else if (chosen.id === 'prefixe') {
    lines.push('PrÃ©fixe actuel : **' + state.prefix + '**');
    lines.push('Il sâapplique aux commandes et Ã  leurs alias : ' + state.prefix + 'pic, ' + state.prefix + 'clear, ' + state.prefix + 'warn.');
    lines.push('Les commandes slash restent disponibles en parallÃ¨le.');
    components.push(row(new ButtonBuilder().setCustomId('cfg:btn:prefix').setLabel('Changer le prÃ©fixe').setStyle(ButtonStyle.Primary)));
  } else if (chosen.id === 'accueil') {
    lines.push('Salon dâaccueil : ' + (state.welcomeChannelId ? '<#' + state.welcomeChannelId + '>' : '**non dÃ©fini**'));
    lines.push('Autorole : ' + (state.autoRoleId ? '<@&' + state.autoRoleId + '>' : '**aucun**'));
    lines.push('Texte : ' + (state.welcomeText ? state.welcomeText.slice(0, 120) : '**par dÃ©faut**'));
    lines.push('');
    lines.push('Variables disponibles : {membre}, {serveur}, {membres}.');
    components.push(row(new ChannelSelectMenuBuilder().setCustomId('cfg:ch:welcome').setPlaceholder('Salon dâaccueil').setMinValues(0).setMaxValues(1)));
    components.push(row(new ChannelSelectMenuBuilder().setCustomId('cfg:ch:log').setPlaceholder('Salon de journal').setMinValues(0).setMaxValues(1)));
    components.push(row(new RoleSelectMenuBuilder().setCustomId('cfg:role:auto').setPlaceholder('RÃ´le automatique Ã  lâarrivÃ©e').setMinValues(0).setMaxValues(1)));
    components.push(row(new ButtonBuilder().setCustomId('cfg:btn:welcometext').setLabel('Modifier le texte dâaccueil').setStyle(ButtonStyle.Secondary)));
  } else if (chosen.id === 'logs') {
    const lf = state.logFlags;
    lines.push('Salon de journal : ' + (state.logChannelId ? '<#' + state.logChannelId + '>' : '**non dÃ©fini**'));
    lines.push('');
    lines.push((lf.members ? 'ð¢' : 'ð´') + '  ArrivÃ©es et dÃ©parts');
    lines.push((lf.messages ? 'ð¢' : 'ð´') + '  Messages supprimÃ©s et modifiÃ©s');
    lines.push((lf.salons ? 'ð¢' : 'ð´') + '  Salons et rÃ´les crÃ©Ã©s ou supprimÃ©s');
    lines.push((lf.moderation ? 'ð¢' : 'ð´') + '  Sanctions et actions de modÃ©ration');
    components.push(row(new ChannelSelectMenuBuilder().setCustomId('cfg:ch:log').setPlaceholder('Choisir le salon de journal').setMinValues(0).setMaxValues(1)));
    components.push(row(
      new ButtonBuilder().setCustomId('cfg:lg:members').setLabel('Membres').setStyle(lf.members ? ButtonStyle.Primary : ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('cfg:lg:messages').setLabel('Messages').setStyle(lf.messages ? ButtonStyle.Primary : ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('cfg:lg:salons').setLabel('Salons').setStyle(lf.salons ? ButtonStyle.Primary : ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('cfg:lg:moderation').setLabel('ModÃ©ration').setStyle(lf.moderation ? ButtonStyle.Primary : ButtonStyle.Secondary),
    ));
  } else if (chosen.id === 'automod') {
    const r = state.automodRules;
    lines.push('Automod : ' + (state.automod ? '**actif**' : '**coupÃ©**'));
    lines.push('');
    lines.push((r.invites ? 'ð¢' : 'ð´') + '  Invitations Discord');
    lines.push((r.links ? 'ð¢' : 'ð´') + '  Liens externes');
    lines.push('ð¢  Mentions maximum : **' + r.mentions + '**');
    lines.push('ð«  Mots interdits : **' + r.words.length + '**' + (r.words.length ? ' (' + r.words.slice(0, 6).join(', ') + ')' : ''));
    lines.push('ð¡ï¸  RÃ´les exemptÃ©s : **' + r.exemptRoles.length + '**');
    lines.push('');
    lines.push('Le spam de six messages en cinq secondes reste filtrÃ©.');
    components.push(row(
      new ButtonBuilder().setCustomId('cfg:toggle:automod').setLabel(state.automod ? 'Couper lâautomod' : 'Activer lâautomod').setStyle(state.automod ? ButtonStyle.Danger : ButtonStyle.Success),
      new ButtonBuilder().setCustomId('cfg:am:invites').setLabel('Invitations').setStyle(r.invites ? ButtonStyle.Primary : ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('cfg:am:links').setLabel('Liens').setStyle(r.links ? ButtonStyle.Primary : ButtonStyle.Secondary),
    ));
    components.push(row(
      new ButtonBuilder().setCustomId('cfg:am:mentions').setLabel('Seuil de mentions').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('cfg:am:words').setLabel('Mots interdits').setStyle(ButtonStyle.Secondary),
    ));
    components.push(row(new RoleSelectMenuBuilder().setCustomId('cfg:am:exempt').setPlaceholder('RÃ´les exemptÃ©s').setMinValues(0).setMaxValues(5)));
  } else if (chosen.id === 'antiraid') {
    lines.push('Protection antiraid : ' + (state.antiraid.enabled ? '**active**' : '**coupÃ©e**'));
    lines.push('Seuil : **' + state.antiraid.joinsPerMinute + '** arrivÃ©es en une minute');
    lines.push('');
    lines.push('Au dÃ©clenchement : alerte dans le salon de journal et Ã©vÃ©nement dans le panneau.');
    components.push(row(
      new ButtonBuilder().setCustomId('cfg:ar:toggle').setLabel(state.antiraid.enabled ? 'Couper lâantiraid' : 'Activer lâantiraid').setStyle(state.antiraid.enabled ? ButtonStyle.Danger : ButtonStyle.Success),
      new ButtonBuilder().setCustomId('cfg:ar:threshold').setLabel('Changer le seuil').setStyle(ButtonStyle.Secondary),
    ));
  } else if (chosen.id === 'modules') {
    const list: Array<[string, string]> = [['accueil', 'Accueil'], ['journal', 'Journal'], ['niveaux', 'Niveaux'], ['tickets', 'Tickets']];
    lines.push('Chaque module se coupe et se rallume immÃ©diatement, sans redÃ©marrage.');
    lines.push('');
    for (const [key, label] of list) lines.push((state.modules[key] === false ? 'ð´' : 'ð¢') + '  ' + label);
    components.push(row(...list.map(([key, label]) =>
      new ButtonBuilder()
        .setCustomId('cfg:mod:' + key)
        .setLabel((state.modules[key] === false ? 'Activer ' : 'Couper ') + label)
        .setStyle(state.modules[key] === false ? ButtonStyle.Success : ButtonStyle.Secondary),
    )));
  } else if (chosen.id === 'tickets') {
    lines.push('Tickets ouverts : **' + state.tickets + '**');
    lines.push('CatÃ©gorie des tickets : ' + (state.ticketCategoryId ? '<#' + state.ticketCategoryId + '>' : '**racine du serveur**'));
    lines.push('Ouverture : /ticket ou le bouton du panneau. Fermeture : /close, avec transcription dans le journal.');
    lines.push('Chaque ticket crÃ©e un salon privÃ©, visible par son auteur et le staff.');
    if (!state.logChannelId) lines.push('');
    if (!state.logChannelId) lines.push('â ï¸  Sans salon de journal, les transcriptions nâont nulle part oÃ¹ aller.');
    components.push(row(new ChannelSelectMenuBuilder().setCustomId('cfg:ch:ticketcat').setPlaceholder('CatÃ©gorie oÃ¹ ranger les tickets').setMinValues(0).setMaxValues(1)));
    components.push(row(new ButtonBuilder().setCustomId('cfg:btn:ticketpanel').setLabel('Publier le panneau de tickets ici').setStyle(ButtonStyle.Primary)));
  } else if (chosen.id === 'tirages') {
    lines.push('Tirages en cours : **' + state.giveaways + '**');
    lines.push('CrÃ©ation : /giveaway durÃ©e prix gagnants. ClÃ´ture automatique Ã  lâÃ©chÃ©ance.');
    lines.push('Les gagnants sont tirÃ©s parmi les participants rÃ©els, sans doublon.');
  } else if (chosen.id === 'niveaux') {
    lines.push('Membres suivis : **' + state.levels + '**');
    lines.push('XP par message : **' + state.xp.min + ' Ã  ' + state.xp.max + '**');
    lines.push('Un seul gain par minute et par membre, pour Ã©viter le farm.');
    lines.push('/niveau pour son rang, /topniveau pour le classement.');
    components.push(row(
      new ButtonBuilder().setCustomId('cfg:nv:min').setLabel('Gain minimum').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('cfg:nv:max').setLabel('Gain maximum').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('cfg:mod:niveaux').setLabel(state.modules.niveaux ? 'Couper les niveaux' : 'Activer les niveaux').setStyle(state.modules.niveaux ? ButtonStyle.Danger : ButtonStyle.Success),
    ));
  } else {
    lines.push('Licence : **' + state.licence + '**');
    lines.push('Plan : **' + state.plan + '**');
    lines.push('Session dÃ©marrÃ©e le : **' + state.licenceSince + '**');
    lines.push('Expiration : **aucune** (licence perpÃ©tuelle)');
    lines.push('Bot : **' + state.botName + '**');
    lines.push('');
    lines.push('Les modules se coupent dans la rubrique Modules.');
  }

  const embed = new EmbedBuilder()
    .setColor(0x2f62f0)
    .setTitle(chosen.emoji + ' ' + chosen.label + ' Â· ' + state.botName)
    .setDescription(lines.join('\n'))
    .setFooter({ text: faits + '/' + checks.length + ' rÃ©glages en place Â· tout se rÃ¨gle ici, sans quitter Discord' });

  const menu = new StringSelectMenuBuilder()
    .setCustomId('cfg:rubric')
    .setPlaceholder('Ouvrir une rubrique')
    .addOptions(
      CONFIG_RUBRICS.map((r) => {
        const marque = r.id === 'apercu' ? (faits === checks.length ? 'â' : 'â ï¸') : '';
        return new StringSelectMenuOptionBuilder()
          .setLabel(((marque ? marque + ' ' : '') + r.emoji + ' ' + r.label).slice(0, 100))
          .setValue(r.id)
          .setDescription(r.description.slice(0, 100))
          .setDefault(r.id === chosen.id);
      }),
    );

  return { embeds: [embed], components: [row(menu), ...components] };
}
