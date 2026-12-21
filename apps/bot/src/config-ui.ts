import {
  ActionRowBuilder,
  ChannelSelectMenuBuilder,
  RoleSelectMenuBuilder,
} from 'discord.js';
import { buttonRow, createPanelCard, panelPayload, selectRow, type PanelButtonInput } from './panel-kit';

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
  { id: 'apercu', label: 'Vue d’ensemble', emoji: '🏠', description: 'Ce qui est prêt, ce qui manque encore' },
  { id: 'prefixe', label: 'Préfixe', emoji: '⌨️', description: 'Le signe tapé avant chaque commande' },
  { id: 'accueil', label: 'Bienvenue', emoji: '👋', description: 'Salon, texte d’accueil, autorole' },
  { id: 'logs', label: 'Journal', emoji: '📋', description: 'Salon qui reçoit les actions du bot' },
  { id: 'automod', label: 'Automod', emoji: '🤖', description: 'Invitations, liens, mots, mentions' },
  { id: 'antiraid', label: 'Antiraid', emoji: '🚨', description: 'Alerte en cas d’arrivées massives' },
  { id: 'modules', label: 'Modules', emoji: '🧩', description: 'Activer ou couper accueil, journal, niveaux, tickets' },
  { id: 'tickets', label: 'Tickets', emoji: '🎫', description: 'Assistance, panneau et suivi' },
  { id: 'tirages', label: 'Tirages', emoji: '🎉', description: 'Giveaways et gagnants' },
  { id: 'niveaux', label: 'Niveaux', emoji: '📊', description: 'XP par message et classement' },
  { id: 'licence', label: 'Licence et plan', emoji: '🔑', description: 'Clé du bot et offre' },
];

function row(...items: unknown[]) {
  return new ActionRowBuilder<any>().addComponents(...items as any[]);
}

type Check = { ok: boolean; text: string };

/** Les huit réglages qui font un serveur prêt, dans l’ordre où on les règle. */
export function setupChecks(state: ConfigState): Check[] {
  const actifs = Object.values(state.modules).filter((v) => v !== false).length;
  const total = Object.keys(state.modules).length;
  return [
    { ok: !!state.prefix, text: 'Préfixe : ' + (state.prefix || 'aucun') },
    { ok: !!state.welcomeChannelId, text: 'Salon d’accueil : ' + (state.welcomeChannelId ? '<#' + state.welcomeChannelId + '>' : 'non défini') },
    { ok: !!state.logChannelId, text: 'Journal : ' + (state.logChannelId ? '<#' + state.logChannelId + '>' : 'non défini') },
    { ok: !!state.autoRoleId, text: 'Autorole : ' + (state.autoRoleId ? '<@&' + state.autoRoleId + '>' : 'aucun') },
    { ok: state.automod, text: 'Automod : ' + (state.automod ? 'actif' : 'coupé') },
    { ok: state.antiraid.enabled, text: 'Antiraid : ' + (state.antiraid.enabled ? 'actif, seuil ' + state.antiraid.joinsPerMinute + ' par minute' : 'coupé') },
    { ok: actifs === total && total > 0, text: 'Modules : ' + actifs + ' sur ' + total + ' actifs' },
    { ok: !!state.ticketCategoryId, text: 'Catégorie des tickets : ' + (state.ticketCategoryId ? 'définie' : 'racine du serveur') },
  ];
}

export function buildConfig(state: ConfigState, rubric = 'apercu') {
  const chosen = CONFIG_RUBRICS.find((r) => r.id === rubric) ?? CONFIG_RUBRICS[0]!;
  const checks = setupChecks(state);
  const faits = checks.filter((c) => c.ok).length;
  const lines: string[] = [];
  const components: any[] = [];

  if (chosen.id === 'apercu') {
    lines.push('**' + faits + ' réglages sur ' + checks.length + ' sont en place.**');
    lines.push('');
    for (const c of checks) lines.push((c.ok ? '✅' : '⚠️') + '  ' + c.text);
    lines.push('');
    if (faits < checks.length) {
      const manquants = checks.filter((c) => !c.ok).map((c) => c.text.split(' :')[0]).join(', ');
      lines.push('À compléter : **' + manquants + '**.');
      lines.push('Choisis la rubrique correspondante dans le menu ci-dessous, chaque changement s’applique aussitôt.');
    } else {
      lines.push('Tout est réglé. Le bot fonctionne sans autre intervention.');
    }
    lines.push('');
    lines.push('Version 0.1.1 · licence ' + state.licence + ' · plan ' + state.plan);
  } else if (chosen.id === 'prefixe') {
    lines.push('Préfixe actuel : **' + state.prefix + '**');
    lines.push('Il s’applique aux commandes et à leurs alias : ' + state.prefix + 'pic, ' + state.prefix + 'clear, ' + state.prefix + 'warn.');
    lines.push('Les commandes slash restent disponibles en parallèle.');
    components.push(buttonRow([{ id: 'cfg:btn:prefix', label: 'Changer préfixe', style: 'primary' }]));
  } else if (chosen.id === 'accueil') {
    lines.push('Salon d’accueil : ' + (state.welcomeChannelId ? '<#' + state.welcomeChannelId + '>' : '**non défini**'));
    lines.push('Autorole : ' + (state.autoRoleId ? '<@&' + state.autoRoleId + '>' : '**aucun**'));
    lines.push('Texte : ' + (state.welcomeText ? state.welcomeText.slice(0, 120) : '**par défaut**'));
    lines.push('');
    lines.push('Variables disponibles : {membre}, {serveur}, {membres}.');
    components.push(row(new ChannelSelectMenuBuilder().setCustomId('cfg:ch:welcome').setPlaceholder('Salon d’accueil').setMinValues(0).setMaxValues(1)));
    components.push(row(new ChannelSelectMenuBuilder().setCustomId('cfg:ch:log').setPlaceholder('Salon de journal').setMinValues(0).setMaxValues(1)));
    components.push(row(new RoleSelectMenuBuilder().setCustomId('cfg:role:auto').setPlaceholder('Rôle à l’arrivée').setMinValues(0).setMaxValues(1)));
    components.push(buttonRow([
      { id: 'cfg:btn:welcometext', label: 'Texte d’accueil', style: 'secondary' },
      { id: 'cfg:btn:welcome-test', label: 'Tester l’accueil', style: 'primary' },
    ]));
  } else if (chosen.id === 'logs') {
    const lf = state.logFlags;
    lines.push('Salon de journal : ' + (state.logChannelId ? '<#' + state.logChannelId + '>' : '**non défini**'));
    lines.push('');
    lines.push((lf.members ? '🟢' : '🔴') + '  Arrivées et départs');
    lines.push((lf.messages ? '🟢' : '🔴') + '  Messages supprimés et modifiés');
    lines.push((lf.salons ? '🟢' : '🔴') + '  Salons et rôles créés ou supprimés');
    lines.push((lf.moderation ? '🟢' : '🔴') + '  Sanctions et actions de modération');
    components.push(row(new ChannelSelectMenuBuilder().setCustomId('cfg:ch:log').setPlaceholder('Salon de journal').setMinValues(0).setMaxValues(1)));
    components.push(buttonRow([
      { id: 'cfg:lg:members', label: 'Membres', style: lf.members ? 'primary' : 'secondary' },
      { id: 'cfg:lg:messages', label: 'Messages', style: lf.messages ? 'primary' : 'secondary' },
      { id: 'cfg:lg:salons', label: 'Salons', style: lf.salons ? 'primary' : 'secondary' },
      { id: 'cfg:lg:moderation', label: 'Modération', style: lf.moderation ? 'primary' : 'secondary' },
      { id: 'cfg:btn:log-test', label: 'Tester le journal', style: 'secondary' },
    ]));
  } else if (chosen.id === 'automod') {
    const r = state.automodRules;
    lines.push('Automod : ' + (state.automod ? '**actif**' : '**coupé**'));
    lines.push('');
    lines.push((r.invites ? '🟢' : '🔴') + '  Invitations Discord');
    lines.push((r.links ? '🟢' : '🔴') + '  Liens externes');
    lines.push('🔢  Mentions maximum : **' + r.mentions + '**');
    lines.push('🚫  Mots interdits : **' + r.words.length + '**' + (r.words.length ? ' (' + r.words.slice(0, 6).join(', ') + ')' : ''));
    lines.push('🛡️  Rôles exemptés : **' + r.exemptRoles.length + '**');
    lines.push('');
    lines.push('Le spam de six messages en cinq secondes reste filtré.');
    components.push(buttonRow([
      { id: 'cfg:toggle:automod', label: state.automod ? 'Couper l’automod' : 'Activer l’automod', style: state.automod ? 'danger' : 'success' },
      { id: 'cfg:am:invites', label: 'Invitations', style: r.invites ? 'primary' : 'secondary' },
      { id: 'cfg:am:links', label: 'Liens', style: r.links ? 'primary' : 'secondary' },
    ]));
    components.push(buttonRow([
      { id: 'cfg:am:mentions', label: 'Seuil de mentions', style: 'secondary' },
      { id: 'cfg:am:words', label: 'Mots interdits', style: 'secondary' },
    ]));
    components.push(row(new RoleSelectMenuBuilder().setCustomId('cfg:am:exempt').setPlaceholder('Rôles exemptés').setMinValues(0).setMaxValues(5)));
  } else if (chosen.id === 'antiraid') {
    lines.push('Protection antiraid : ' + (state.antiraid.enabled ? '**active**' : '**coupée**'));
    lines.push('Seuil : **' + state.antiraid.joinsPerMinute + '** arrivées en une minute');
    lines.push('');
    lines.push('Au déclenchement : alerte dans le salon de journal et événement dans le panneau.');
    components.push(buttonRow([
      { id: 'cfg:ar:toggle', label: state.antiraid.enabled ? 'Couper l’antiraid' : 'Activer l’antiraid', style: state.antiraid.enabled ? 'danger' : 'success' },
      { id: 'cfg:ar:threshold', label: 'Changer le seuil', style: 'secondary' },
    ]));
  } else if (chosen.id === 'modules') {
    const list: Array<[string, string]> = [['accueil', 'Accueil'], ['journal', 'Journal'], ['niveaux', 'Niveaux'], ['tickets', 'Tickets']];
    lines.push('Chaque module se coupe et se rallume immédiatement, sans redémarrage.');
    lines.push('');
    for (const [key, label] of list) lines.push((state.modules[key] === false ? '🔴' : '🟢') + '  ' + label);
    components.push(buttonRow(list.map(([key, label]: [string, string]): PanelButtonInput => ({
      id: 'cfg:mod:' + key,
      label: (state.modules[key] === false ? 'Activer ' : 'Couper ') + label,
      style: state.modules[key] === false ? 'success' : 'secondary',
    }))));
  } else if (chosen.id === 'tickets') {
    lines.push('Tickets ouverts : **' + state.tickets + '**');
    lines.push('Catégorie des tickets : ' + (state.ticketCategoryId ? '<#' + state.ticketCategoryId + '>' : '**racine du serveur**'));
    lines.push('Ouverture : /ticket ou le bouton du panneau. Fermeture : /close, avec transcription dans le journal.');
    lines.push('Chaque ticket crée un salon privé, visible par son auteur et le staff.');
    if (!state.logChannelId) lines.push('');
    if (!state.logChannelId) lines.push('⚠️  Sans salon de journal, les transcriptions n’ont nulle part où aller.');
    components.push(row(new ChannelSelectMenuBuilder().setCustomId('cfg:ch:ticketcat').setPlaceholder('Catégorie tickets').setMinValues(0).setMaxValues(1)));
    components.push(buttonRow([{ id: 'cfg:btn:ticketpanel', label: 'Publier le panneau', style: 'primary' }]));
  } else if (chosen.id === 'tirages') {
    lines.push('Tirages en cours : **' + state.giveaways + '**');
    lines.push('Création : /giveaway durée prix gagnants. Clôture automatique à l’échéance.');
    lines.push('Les gagnants sont tirés parmi les participants réels, sans doublon.');
  } else if (chosen.id === 'niveaux') {
    lines.push('Membres suivis : **' + state.levels + '**');
    lines.push('XP par message : **' + state.xp.min + ' à ' + state.xp.max + '**');
    lines.push('Un seul gain par minute et par membre, pour éviter le farm.');
    lines.push('/niveau pour son rang, /topniveau pour le classement.');
    components.push(buttonRow([
      { id: 'cfg:nv:min', label: 'Gain minimum', style: 'secondary' },
      { id: 'cfg:nv:max', label: 'Gain maximum', style: 'secondary' },
      { id: 'cfg:mod:niveaux', label: state.modules.niveaux ? 'Couper les niveaux' : 'Activer les niveaux', style: state.modules.niveaux ? 'danger' : 'success' },
    ]));
  } else {
    lines.push('Licence : **' + state.licence + '**');
    lines.push('Plan : **' + state.plan + '**');
    lines.push('Session démarrée le : **' + state.licenceSince + '**');
    lines.push('Expiration : **aucune** (licence perpétuelle)');
    lines.push('Bot : **' + state.botName + '**');
    lines.push('');
    lines.push('Les modules se coupent dans la rubrique Modules.');
  }

  const card = createPanelCard({
    title: chosen.emoji + ' ' + chosen.label + ' · ' + state.botName,
    domain: 'administration',
    description: lines.join('\n'),
    footer: faits + '/' + checks.length + ' réglages en place · tout se règle ici, sans quitter Discord',
  });

  const menu = selectRow({
    id: 'cfg:rubric',
    placeholder: 'Choisir une rubrique',
    options: CONFIG_RUBRICS.map((r) => {
      const marque = r.id === 'apercu' ? (faits === checks.length ? '✅' : '⚠️') : '';
      return {
        label: (marque ? marque + ' ' : '') + r.emoji + ' ' + r.label,
        value: r.id,
        description: r.description,
        default: r.id === chosen.id,
      };
    }),
  });

  return panelPayload(card, [menu, ...components]);
}
