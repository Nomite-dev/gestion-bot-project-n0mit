import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  type GuildMember,
} from 'discord.js';
import { REGISTRY, type Command } from './commands';
import { embedCharterColor } from './embed-charter';
import { CATEGORIES } from './registry';
import { commandVisibility } from '@nomite/core';

export interface HelpContext {
  prefix: string;
  plan: string;
  licence: string;
  member: GuildMember | null;
  enabledCategories: Set<string>;
}

export interface SubGroup {
  id: string;
  label: string;
  emoji: string;
  names: string[];
}

/** Sous-familles : tout ce qui traite du meme sujet reste regroupe. */
export const SUBGROUPS: Record<string, SubGroup[]> = {
  "Outils": [
    {
      "emoji": "📐",
      "id": "conv",
      "label": "Conversions",
      "names": [
        "celsius-fahrenheit",
        "fahrenheit-celsius",
        "km-miles",
        "miles-km",
        "kg-livres",
        "livres-kg",
        "cm-pouces",
        "pouces-cm",
        "metres-pieds",
        "pieds-metres",
        "litres-gallons",
        "gallons-litres",
        "kmh-mph",
        "mph-kmh",
        "m2-pieds2",
        "pieds2-m2",
        "hectares-acres",
        "acres-hectares",
        "grammes-onces",
        "onces-grammes",
        "minutes-heures",
        "heures-minutes",
        "jours-heures",
        "semaines-jours",
        "mois-jours",
        "ans-jours",
        "noeuds-kmh",
        "octets-ko",
        "ko-mo",
        "mo-go",
        "jours-entre",
        "toises-metres",
        "lieues-km",
        "pieds-pouces",
        "pouces-pieds",
        "yards-metres",
        "metres-yards",
        "milles-marins-km",
        "km-milles-marins",
        "stones-kg",
        "kg-stones",
        "tonnes-kg",
        "quintaux-kg",
        "cl-ml",
        "dl-ml",
        "m3-litres",
        "pintes-litres",
        "tasses-ml",
        "cuilleres-ml",
        "secondes-minutes",
        "secondes-heures",
        "millisecondes-secondes",
        "jours-semaines",
        "jours-mois",
        "jours-ans",
        "bits-octets",
        "ko-o",
        "go-to",
        "to-go",
        "radians-degres",
        "degres-radians",
        "bars-psi",
        "psi-bars",
        "chevaux-kw",
        "kw-chevaux",
        "calories-joules",
        "kwh-mj",
        "noeuds-mph",
        "hectares-m2"
      ]
    },
    {
      "emoji": "✍️",
      "id": "texte",
      "label": "Texte et encodage",
      "names": [
        "majuscules",
        "minuscules",
        "inverse",
        "titre",
        "slug",
        "mots",
        "voyelles",
        "palindrome",
        "tri",
        "unique",
        "ascii",
        "binaire",
        "hexa",
        "morse",
        "camel",
        "snake",
        "kebab",
        "initiale",
        "compte-lettre",
        "mot-inverse",
        "base64",
        "unbase64",
        "majuscule",
        "minuscule",
        "retourne",
        "maj-initiale",
        "url-slug",
        "compte-mots",
        "compte-voyelles",
        "lettres-triees",
        "sans-doublons",
        "codes-ascii",
        "en-binaire",
        "en-hexa",
        "rot13",
        "base64-encode",
        "base64-decode",
        "inverse-mots",
        "initiale-mots",
        "sans-espaces",
        "espaces-simples",
        "cite",
        "barre",
        "souligne",
        "repetition",
        "lorem"
      ]
    },
    {
      "emoji": "🧮",
      "id": "calc",
      "label": "Calculs",
      "names": [
        "addition",
        "soustraction",
        "multiplication",
        "division",
        "modulo",
        "puissance",
        "racine",
        "arrondi",
        "pourcentage",
        "moyenne",
        "minimum",
        "maximum",
        "factorielle",
        "pair",
        "premier",
        "pgcd",
        "signe",
        "table",
        "calc",
        "somme",
        "tva",
        "imc",
        "age",
        "jours-entre",
        "compte-a-rebours",
        "aleatoire",
        "min",
        "max",
        "parite",
        "bases"
      ]
    },
    {
      "emoji": "🔑",
      "id": "ids",
      "label": "Identifiants et empreintes",
      "names": [
        "sha256",
        "timestamp",
        "id-depuis-date",
        "mot-de-passe",
        "uuid"
      ]
    },
    {
      "emoji": "📘",
      "id": "doc",
      "label": "Aides et références",
      "names": [
        "aide",
        "commandes-utiles",
        "changelog",
        "statut",
        "securite-compte"
      ]
    },
    {
      "emoji": "🧩",
      "id": "divers",
      "label": "Infos et divers",
      "names": [
        "ping",
        "infos",
        "uptime",
        "invite",
        "horloge",
        "calcul",
        "tag",
        "tags",
        "botinfo",
        "saloncount",
        "rolecount",
        "emojicount",
        "boosters",
        "stickers",
        "serveurage",
        "vanity",
        "region",
        "verification",
        "proprietaire",
        "renommer",
        "heure",
        "date"
      ]
    },
    {
      "emoji": "🧰",
      "id": "outils-plus",
      "label": "Outils complémentaires",
      "names": [
        "acronyme",
        "anagramme",
        "camel-case",
        "cesar",
        "doublons",
        "echeance",
        "fibonacci",
        "hexadecimal",
        "initiales",
        "mediane",
        "min-max",
        "nombre-premier",
        "partage",
        "pourboire",
        "ppcm",
        "remise",
        "romain",
        "semaine",
        "snake-case",
        "variation"
      ]
    }
  ],
  "Administration": [
    {
      "id": "roles",
      "label": "Rôles",
      "emoji": "🎭",
      "names": [
        "roleadd",
        "roledel",
        "createrole",
        "delrole",
        "renamerole",
        "rolecolor",
        "rolehoist",
        "rolemention",
        "creer-role",
        "supprimer-role",
        "couleur-role",
        "renommer-role",
        "role-temporaire",
        "temprole",
        "rolemenu",
        "roles-reaction",
        "rolemenu-aide",
        "guide-roles",
        "aide-roles-temp"
      ]
    },
    {
      "id": "salons",
      "label": "Salons",
      "emoji": "📁",
      "names": [
        "createchannel",
        "delchannel",
        "renamechannel",
        "settopic",
        "cacher",
        "montrer",
        "creer-salon",
        "supprimer-salon",
        "renommer-salon",
        "sujet",
        "salon-temporaire",
        "guide-salons",
        "epingler",
        "pseudo"
      ]
    },
    {
      "id": "annonces",
      "label": "Annonces et sondages",
      "emoji": "📣",
      "names": [
        "annonce",
        "say",
        "embed",
        "sondage",
        "partenariat",
        "reglement",
        "aide-annonces"
      ]
    },
    {
      "id": "config",
      "label": "Configuration et diagnostic",
      "emoji": "⚙️",
      "names": [
        "config",
        "prefixe",
        "ou-est-le-panneau",
        "comment-configurer",
        "verifier-journal",
        "verifier-accueil",
        "etat-modules",
        "couper-module",
        "voir-journal",
        "diagnostic-serveur",
        "aide-logs",
        "guide-logs"
      ]
    },
    {
      "emoji": "🧭",
      "label": "Référents et responsabilités",
      "id": "responsables",
      "names": [
        "responsable",
        "raid",
        "boutique-ajouter"
      ]
    }
  ],
  "Jeux": [
    {
      "id": "hasard",
      "label": "Dés et hasard",
      "emoji": "🎲",
      "names": [
        "de",
        "de20",
        "de100",
        "des",
        "double-de",
        "triple-de",
        "nombre",
        "chiffre",
        "loto",
        "roulette",
        "roue",
        "carte",
        "carte-noire",
        "carte-rouge",
        "piece",
        "pile-face",
        "pileouface",
        "pfc",
        "chifoumi"
      ]
    },
    {
      "id": "fun",
      "label": "Blagues et défis",
      "emoji": "😄",
      "names": [
        "blague",
        "blague2",
        "citation",
        "citation2",
        "quote",
        "compliment",
        "devinette",
        "devine",
        "8ball",
        "choix",
        "melange",
        "equipe",
        "equipe-nom",
        "couleur",
        "animal",
        "emoji",
        "film",
        "musique",
        "livre",
        "prenom",
        "pays",
        "nom-de-code",
        "horoscope",
        "signe-zodiaque",
        "amour",
        "cafe",
        "note",
        "sort",
        "conseil",
        "lancer",
        "pari",
        "avis",
        "humeur"
      ]
    },
    {
      "id": "commu",
      "label": "Vie du serveur",
      "emoji": "📅",
      "names": [
        "defi",
        "punition",
        "boost-idee",
        "objectif",
        "sondage-idee",
        "annonce-idee",
        "evenement",
        "aide-economie",
        "aide-giveaway",
        "aide-sondages"
      ]
    },
    {
      "emoji": "🪙",
      "id": "jeux-plus",
      "label": "Économie et jeux",
      "names": [
        "boutique",
        "daily",
        "de-alias",
        "melanger",
        "payer",
        "riche",
        "solde",
        "tirage-au-sort",
        "boutique-acheter"
      ]
    }
  ],
  "Moderation": [
    {
      "id": "sanctions",
      "label": "Sanctions et accès",
      "emoji": "🔨",
      "names": [
        "ban",
        "kick",
        "mute",
        "tempmute",
        "unmute",
        "unban",
        "softban",
        "avertir",
        "avertir2",
        "exclusion-temp",
        "fin-exclusion",
        "clearwarns",
        "banlist",
        "debannir",
        "renvoyer",
        "modpanel",
        "role"
      ]
    },
    {
      "id": "salons",
      "label": "Messages et salons",
      "emoji": "🧹",
      "names": [
        "clean",
        "purge",
        "nettoyer",
        "slowmode",
        "mode-lent",
        "lock",
        "unlock",
        "verrouiller",
        "deverrouiller",
        "masquer",
        "afficher"
      ]
    },
    {
      "id": "suivi",
      "label": "Dossiers et procédures",
      "emoji": "📋",
      "names": [
        "avertissements",
        "sanctions-recentes",
        "comment-signaler",
        "garde",
        "info-sanction",
        "recidive",
        "procedure-ban",
        "procedure-unban",
        "procedure-signalement"
      ]
    },
    {
      "emoji": "📜",
      "id": "sanctions-recentes",
      "label": "Dernières sanctions",
      "names": [
        "dernieres-sanctions"
      ]
    }
  ],
  "Tickets": [
    {
      "id": "suivi",
      "label": "Ouvrir et suivre",
      "emoji": "🎫",
      "names": [
        "ticket",
        "ticket-ajouter",
        "ticket-retirer",
        "ticket-renommer",
        "tickets-ouverts",
        "close",
        "ticket-fermer2"
      ]
    },
    {
      "id": "aide",
      "label": "Aide et procédures",
      "emoji": "📘",
      "names": [
        "comment-ticket",
        "guide-tickets",
        "qui-contacter",
        "aide-tickets",
        "aide-modmail",
        "aide-formulaires"
      ]
    }
  ],
  "Membres": [
    {
      "id": "fiches",
      "label": "Fiches et droits",
      "emoji": "🪪",
      "names": [
        "utilisateur",
        "ma-fiche",
        "mesdroits",
        "permissions"
      ]
    },
    {
      "id": "visuels",
      "label": "Avatars et bannières",
      "emoji": "🖼️",
      "names": [
        "avatar",
        "banniere",
        "monavatar"
      ]
    },
    {
      "id": "identite",
      "label": "Identité et ancienneté",
      "emoji": "🆔",
      "names": [
        "id",
        "monid",
        "joinedat",
        "userage"
      ]
    }
  ],
  "Serveur": [
    {
      "id": "infos",
      "label": "Infos générales",
      "emoji": "🏠",
      "names": [
        "serveur",
        "serveuricone",
        "proprietaire",
        "membres",
        "boosts",
        "version",
        "statistiques"
      ]
    },
    {
      "id": "salons",
      "label": "Salons et vocal",
      "emoji": "💬",
      "names": [
        "salons",
        "salonsvocaux",
        "saloninfo",
        "aide-vocal"
      ]
    },
    {
      "id": "roles",
      "label": "Rôles et emojis",
      "emoji": "🎭",
      "names": [
        "roles",
        "roleinfo",
        "liste-roles",
        "emojis"
      ]
    }
  ],
  "Accueil": [
    {
      "id": "config",
      "label": "Bienvenue et autorole",
      "emoji": "👋",
      "names": [
        "autorole",
        "bienvenue",
        "bienvenue-test",
        "guide-bienvenue"
      ]
    },
    {
      "id": "regles",
      "label": "Règles et bonnes pratiques",
      "emoji": "📜",
      "names": [
        "bonnes-pratiques",
        "rappel-regles"
      ]
    }
  ],
  "Automod": [
    {
      "id": "reglages",
      "label": "Réglages du filtre",
      "emoji": "🤖",
      "names": [
        "automod",
        "automod-etat",
        "automod-liens",
        "automod-invitations",
        "automod-mentions",
        "mot-interdit",
        "mots-interdits"
      ]
    },
    {
      "id": "antiraid",
      "label": "Anti-raid",
      "emoji": "🛡️",
      "names": [
        "antiraid-etat",
        "antiraid-activer",
        "antiraid-seuil"
      ]
    },
    {
      "id": "aide",
      "label": "Aide et règles",
      "emoji": "📘",
      "names": [
        "regles-automod",
        "regles-antiraid",
        "aide-automod",
        "aide-antiraid"
      ]
    }
  ],
  "Tirages": [
    {
      "id": "tirage",
      "label": "Tirages au sort",
      "emoji": "🎉",
      "names": [
        "giveaway"
      ]
    }
  ],
  "Activite": [
    {
      "id": "niveaux",
      "label": "Niveaux et classement",
      "emoji": "🏆",
      "names": [
        "niveau",
        "topniveau",
        "stats-messages"
      ]
    },
    {
      "id": "stats",
      "label": "Statistiques",
      "emoji": "📊",
      "names": [
        "stats",
        "modstats"
      ]
    }
  ],
  "Owner": [
    {
      "id": "licence",
      "label": "Licence et offre",
      "emoji": "🔑",
      "names": [
        "licence",
        "licence-info",
        "licence-verifier",
        "plan-changer",
        "premium",
        "permissions-recommandees",
        "invitation-bot"
      ]
    },
    {
      "id": "gestion",
      "label": "Gestion du bot",
      "emoji": "🛠️",
      "names": [
        "maintenance",
        "setup",
        "sauvegarde",
        "restaurer",
        "connecteur",
        "relancer-bot"
      ]
    }
  ]
};

const LIMIT = 3800;

function visible(ctx: HelpContext): Command[] {
  return REGISTRY.all().filter((c) => {
    if (!ctx.enabledCategories.has(c.category)) return false;
    if (c.permission && !(ctx.member?.permissions.has(c.permission) ?? false)) return false;
    return true;
  });
}

function primaryOf(list: Command[]): Command[] {
  return list.filter((c) => commandVisibility(c) === 'primary');
}

function secondaryOf(list: Command[]): Command[] {
  return list.filter((c) => commandVisibility(c) === 'secondary');
}

function categoriesOf(list: Command[]): string[] {
  const out: string[] = [];
  for (const c of list) if (!out.includes(c.category)) out.push(c.category);
  return out;
}

function metaOf(name: string) {
  return CATEGORIES.find((c) => c.name === name);
}

function labelOf(name: string) {
  const m = metaOf(name);
  return m ? m.emoji + ' ' + m.label : name;
}

export function helpCategories(ctx: HelpContext): string[] {
  const all = visible(ctx);
  const cats = categoriesOf(primaryOf(all));
  return secondaryOf(all).length ? [...cats, 'secondaire'] : cats;
}

/** Une ligne compacte par commande, sans pagination. */
function line(ctx: HelpContext, c: Command) {
  const desc = c.description.length > 72 ? c.description.slice(0, 72) + '…' : c.description;
  return '\u0060' + ctx.prefix + c.name + '\u0060 · ' + desc;
}

function pack(ctx: HelpContext, list: Command[]) {
  const out: string[] = [];
  let size = 0;
  for (let i = 0; i < list.length; i++) {
    const l = line(ctx, list[i]!);
    if (size + l.length + 1 > LIMIT) {
      out.push('… et **' + (list.length - i) + '** autres, affine avec le menu.');
      break;
    }
    out.push(l);
    size += l.length + 1;
  }
  return out.join('\n');
}

function buttons(extra: ButtonBuilder[] = []) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    ...extra,
    new ButtonBuilder().setCustomId('aide:search').setLabel('Rechercher').setEmoji('🔎').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('aide:close').setLabel('Fermer').setEmoji('✖️').setStyle(ButtonStyle.Danger),
  );
}

/** Menu unique : categories puis sous-familles, 25 entrees maximum. */
function mainMenu(available: Array<{ value: string; label: string; description?: string; emoji?: string }>, chosen: string) {
  return new StringSelectMenuBuilder()
    .setCustomId('aide:cat')
    .setPlaceholder('📂 Choisir une rubrique')
    .addOptions(
      available.slice(0, 25).map((o) => {
        const opt = new StringSelectMenuOptionBuilder().setLabel(o.label.slice(0, 100)).setValue(o.value).setDefault(o.value === chosen);
        if (o.emoji) opt.setEmoji(o.emoji);
        if (o.description) opt.setDescription(o.description.slice(0, 100));
        return opt;
      }),
    );
}

/** Menu : toutes les familles d abord, puis les sous-familles, dans la limite Discord de 25. */
function entriesFor(allowed: Command[], cats: string[], secondaryCount = 0) {
  const entries: Array<{ value: string; label: string; description?: string; emoji?: string }> = cats.map((c) => {
    const m = metaOf(c);
    return { value: c, label: (m ? m.label : c) + ' · ' + allowed.filter((x) => x.category === c).length, description: m?.description, emoji: m?.emoji };
  });
  // Les gadgets ne disparaissent pas : ils sont repliés derrière une entrée dédiée.
  if (secondaryCount > 0 && entries.length < 25) {
    entries.push({ value: 'secondaire', label: 'Autres commandes · ' + secondaryCount, description: 'Convertisseurs, texte, calculs et jeux (repliés)', emoji: '🧰' });
  }
  return entries.slice(0, 25);
}

function homePayload(ctx: HelpContext) {
  const allowed = visible(ctx);
  const primary = primaryOf(allowed);
  const secondary = secondaryOf(allowed);
  const cats = categoriesOf(primary);
  const entries = entriesFor(primary, cats, secondary.length);
  const blocs = cats.map((c) => {
    const m = metaOf(c);
    const n = primary.filter((x) => x.category === c).length;
    return (m ? m.emoji : '•') + ' **' + (m ? m.label : c) + '** · ' + n + ' commandes' + (m ? ' · _' + m.description + '_' : '');
  });
  const embed = new EmbedBuilder()
    .setColor(embedCharterColor('outils'))
    .setTitle("📚 Centre d'aide · " + primary.length + ' commandes')
    .setDescription(blocs.join('\n') + (secondary.length ? '\n\n🧰 **' + secondary.length + ' autres commandes** (convertisseurs, texte, calculs, jeux) sont repliées hors de l’affichage principal : choisis « Autres commandes » ou tape \u0060' + ctx.prefix + 'aide secondaire\u0060.' : '') + '\n\nChoisis une rubrique dans le menu, ou tape \u0060' + ctx.prefix + 'aide <catégorie>\u0060.\n🔎 La recherche ignore les accents et couvre les alias et les options.')
    .setFooter({ text: 'Préfixe ' + ctx.prefix + ' · plan ' + ctx.plan + ' · chaque commande existe aussi en slash' });
  return { embeds: [embed], components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(mainMenu(entries, '')), buttons()] as any };
}

/** Construit l aide : une seule page par rubrique, sans pagination. Les gadgets sont accessibles via « secondaire ». */
export function buildHelp(ctx: HelpContext, category?: string, _page = 0) {
  const allowed = visible(ctx);
  const primary = primaryOf(allowed);
  const secondary = secondaryOf(allowed);
  const cats = categoriesOf(primary);
  const allCats = categoriesOf(allowed);
  const raw = (category ?? '').trim();
  if (!raw) return homePayload(ctx);

  const [rawCat, rawSub] = raw.split('~');
  const isSecondaryView = rawCat === 'secondaire';
  const chosen = isSecondaryView ? 'secondaire' : rawCat && allCats.includes(rawCat) ? rawCat : (cats[0] ?? 'Outils');
  const groups = isSecondaryView ? [] : (SUBGROUPS[chosen] ?? []);
  const group = rawSub && rawSub !== 'all' ? groups.find((g) => g.id === rawSub) : undefined;
  let list = isSecondaryView ? secondary : allowed.filter((c) => c.category === chosen);
  if (group) list = list.filter((c) => group.names.includes(c.name));

  const entries = entriesFor(primary, cats, secondary.length);
  const title = isSecondaryView
    ? '🧰 Autres commandes · ' + list.length + ' commandes'
    : labelOf(chosen) + (group ? ' · ' + group.emoji + ' ' + group.label : '') + ' · ' + list.length + ' commandes';
  const hint = isSecondaryView && !list.length ? 'Aucune commande secondaire accessible.' : pack(ctx, list) || 'Aucune commande accessible ici.';

  const embed = new EmbedBuilder()
    .setColor(embedCharterColor('outils'))
    .setTitle(title)
    .setDescription(hint + (isSecondaryView ? '\n\nPrécise la famille : \u0060' + ctx.prefix + 'aide Outils\u0060 ou \u0060' + ctx.prefix + 'aide Jeux\u0060.' : ''))
    .setFooter({ text: 'Préfixe ' + ctx.prefix + ' · ' + primary.length + ' commandes principales · plan ' + ctx.plan });

  const rows: any[] = [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(mainMenu(entries, isSecondaryView ? 'secondaire' : chosen))];
  if (groups.length) {
    const subMenu = new StringSelectMenuBuilder()
      .setCustomId('aide:sub')
      .setPlaceholder('🗂️ ' + (metaOf(chosen)?.label ?? chosen) + ' : affiner')
      .addOptions(
        new StringSelectMenuOptionBuilder().setLabel('Tout afficher · ' + allowed.filter((x) => x.category === chosen).length).setValue(chosen + '~all').setEmoji('📂').setDefault(!group),
        ...groups.map((g) => {
          const gn = allowed.filter((x) => g.names.includes(x.name)).length;
          return new StringSelectMenuOptionBuilder().setLabel(g.label + ' · ' + gn).setEmoji(g.emoji).setValue(chosen + '~' + g.id).setDefault(group?.id === g.id);
        }),
      );
    rows.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(subMenu));
  }
  rows.push(buttons([new ButtonBuilder().setCustomId('aide:home').setLabel('Accueil').setEmoji('🏠').setStyle(ButtonStyle.Secondary)]));
  return { embeds: [embed], components: rows as any };
}

/** Recherche texte dans l aide. */
export function searchHelp(ctx: HelpContext, query: string) {
  const q = query.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const allowed = visible(ctx);
  const haystack = (c: Command) => [c.name, c.description, ...(c.alias ?? []), ...(c.options ?? []).flatMap((o) => [o.name, o.description ?? ''])].join(' ').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const hits = allowed.filter((c) => haystack(c).includes(q)).sort((a, b) => (commandVisibility(a) === commandVisibility(b) ? 0 : commandVisibility(a) === 'primary' ? -1 : 1));
  const embed = new EmbedBuilder()
    .setColor(embedCharterColor('outils'))
    .setTitle('🔎 Recherche : ' + query.slice(0, 60))
    .setDescription(hits.slice(0, 30).map((c) => '\u0060' + ctx.prefix + c.name + '\u0060 · ' + c.description).join('\n') || 'Aucun résultat.')
    .setFooter({ text: hits.length + ' résultat(s)' });
  return { embeds: [embed] };
}
