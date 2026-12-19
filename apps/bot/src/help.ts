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
import { CATEGORIES } from './registry';

export const PAGE_SIZE = 8;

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

/** Sous-familles des grosses categories, pour ne pas noyer l utilisateur. */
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
        "dé",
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
    }
  ]
};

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

function metaOf(name: string) {
  return CATEGORIES.find((c) => c.name === name);
}

function labelOf(name: string) {
  const m = metaOf(name);
  return m ? m.emoji + ' ' + m.label : name;
}

export function helpCategories(ctx: HelpContext): string[] {
  return categoriesOf(visible(ctx));
}

function actionRow() {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('aide:search').setLabel('Rechercher').setEmoji('🔎').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('aide:close').setLabel('Fermer').setEmoji('✖️').setStyle(ButtonStyle.Danger),
  );
}

function categoryMenu(cats: string[], allowed: Command[], chosen: string) {
  return new StringSelectMenuBuilder()
    .setCustomId('aide:cat')
    .setPlaceholder('📂 Choisir une catégorie')
    .addOptions(
      cats.slice(0, 25).map((c) => {
        const m = metaOf(c);
        const o = new StringSelectMenuOptionBuilder()
          .setLabel(((m ? m.emoji + ' ' + m.label : c) + ' · ' + allowed.filter((x) => x.category === c).length + ' commandes').slice(0, 100))
          .setValue(c)
          .setDefault(c === chosen);
        if (m) o.setDescription(m.description.slice(0, 100));
        return o;
      }),
    );
}

function homePayload(ctx: HelpContext) {
  const allowed = visible(ctx);
  const cats = categoriesOf(allowed);
  const lines = cats.map((c) => {
    const m = metaOf(c);
    const n = allowed.filter((x) => x.category === c).length;
    return (m ? m.emoji : '•') + '  **' + (m ? m.label : c) + '** · ' + n + ' commandes\n' + (m ? '_' + m.description + '_' : '');
  });
  const embed = new EmbedBuilder()
    .setColor(0x2f62f0)
    .setTitle('📚 Centre d\'aide')
    .setDescription(lines.join('\n\n') + '\n\nChoisis une catégorie ci-dessous, ou tape \u0060' + ctx.prefix + 'aide <catégorie>\u0060.')
    .setFooter({ text: allowed.length + ' commandes accessibles · préfixe ' + ctx.prefix + ' · plan ' + ctx.plan });
  const menu = categoryMenu(cats, allowed, '');
  return {
    embeds: [embed],
    components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu), actionRow()] as any,
  };
}

/** Construit une page d aide coherente pour le prefixe et pour le slash. */
export function buildHelp(ctx: HelpContext, category?: string, page = 0) {
  const allowed = visible(ctx);
  const cats = categoriesOf(allowed);
  const raw = (category ?? '').trim();
  if (!raw) return homePayload(ctx);

  const [rawCat, rawSub] = raw.split('~');
  const chosen = rawCat && cats.includes(rawCat) ? rawCat : (cats[0] ?? 'Outils');
  const groups = SUBGROUPS[chosen] ?? [];
  const group = rawSub && rawSub !== 'all' ? groups.find((g) => g.id === rawSub) : undefined;
  let list = allowed.filter((c) => c.category === chosen);
  if (group) list = list.filter((c) => group.names.includes(c.name));

  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const index = Math.min(Math.max(page, 0), pages - 1);
  const slice = list.slice(index * PAGE_SIZE, index * PAGE_SIZE + PAGE_SIZE);

  const lines = slice.map((c) => {
    const alias = c.alias?.length ? '  _(aussi ' + c.alias.slice(0, 2).map((a) => ctx.prefix + a).join(', ') + ')_' : '';
    return '\u0060' + ctx.prefix + c.name + '\u0060 · /' + c.name + alias + '\n' + c.description;
  });
  const title = labelOf(chosen) + (group ? ' · ' + group.emoji + ' ' + group.label : '') + '  (' + (index + 1) + '/' + pages + ')';
  const embed = new EmbedBuilder()
    .setColor(0x2f62f0)
    .setTitle(title.slice(0, 250))
    .setDescription(lines.join('\n\n') || 'Aucune commande accessible ici.')
    .setFooter({ text: list.length + ' commandes · ' + allowed.length + ' accessibles · plan ' + ctx.plan });

  const rows: Array<ActionRowBuilder<StringSelectMenuBuilder> | ActionRowBuilder<ButtonBuilder>> = [
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(categoryMenu(cats, allowed, chosen)),
  ];
  if (groups.length) {
    const subMenu = new StringSelectMenuBuilder()
      .setCustomId('aide:cat')
      .setPlaceholder('🗂️ Affiner : ' + (group ? group.label : 'toute la catégorie'))
      .addOptions(
        new StringSelectMenuOptionBuilder().setLabel('Toute la catégorie').setValue(chosen + '~all').setEmoji('📂').setDefault(!group),
        ...groups.map((g) =>
          new StringSelectMenuOptionBuilder()
            .setLabel(g.emoji + ' ' + g.label + ' · ' + g.names.length)
            .setValue(chosen + '~' + g.id)
            .setDefault(group?.id === g.id),
        ),
      );
    rows.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(subMenu));
  }
  const suffix = group ? '~' + group.id : '';
  rows.push(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId('aide:home').setLabel('Accueil').setEmoji('🏠').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('aide:nav:' + chosen + suffix + ':' + (index - 1)).setLabel('Précédent').setStyle(ButtonStyle.Secondary).setDisabled(index <= 0),
      new ButtonBuilder().setCustomId('aide:nav:' + chosen + suffix + ':' + (index + 1)).setLabel('Suivant').setStyle(ButtonStyle.Primary).setDisabled(index >= pages - 1),
      new ButtonBuilder().setCustomId('aide:search').setLabel('Rechercher').setEmoji('🔎').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('aide:close').setLabel('Fermer').setEmoji('✖️').setStyle(ButtonStyle.Danger),
    ),
  );

  return { embeds: [embed], components: rows as any };
}

/** Recherche texte dans l aide. */
export function searchHelp(ctx: HelpContext, query: string) {
  const q = query.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const allowed = visible(ctx);
  const hits = allowed.filter((c) => (c.name + ' ' + c.description).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(q));
  const embed = new EmbedBuilder()
    .setColor(0x2f62f0)
    .setTitle('🔎 Recherche : ' + query.slice(0, 60))
    .setDescription(hits.slice(0, 20).map((c) => '\u0060' + ctx.prefix + c.name + '\u0060 · ' + c.description).join('\n') || 'Aucun résultat.');
  return { embeds: [embed] };
}
