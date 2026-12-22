import type { GuildMember } from 'discord.js';
import { EXTENSION_RUNTIME, REGISTRY, type Command } from './commands';
import type { ExtensionScope } from './extension-registry';
import { buttonRow, createPanelCard, paginate, paginationRow, panelPayload, selectRow, whitelabelText, type PanelButtonInput } from './panel-kit';
import { CATEGORIES } from './registry';
import { BLACKLIST_DOC_PATH, commandVisibility } from '@nomite/core';

export interface HelpContext {
  prefix: string;
  plan: string;
  licence: string;
  member: GuildMember | null;
  enabledCategories: Set<string>;
  extensionScope?: ExtensionScope;
  /** URL publique du bot pour les boutons de documentation. */
  publicUrl?: string;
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
        "faq-auto",
        "veille-statuts",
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
        "salon-temporaire",
        "guide-salons",
        "epingler",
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
        "purge",
        "slowmode",
        "lock",
        "unlock",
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
      ]
    },
    {
      "id": "identite",
      "label": "Identité et ancienneté",
      "emoji": "🆔",
      "names": [
        "id",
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
        "extensions",
        "setup",
        "sauvegarde",
        "restaurer",
        "connecteur",
        "relancer-bot"
      ]
    }
  ]
};

/** Regroupe les commandes d'aide, guides, procédures et commentaires dans une seule sous-famille par catégorie. */
const GUIDE_COMMAND_RE = /^(?:aide-|guide-|procedure-|comment-)/;
for (const [category, groups] of Object.entries(SUBGROUPS)) {
  const guideNames: string[] = [];
  const kept: SubGroup[] = [];
  for (const group of groups) {
    const names = group.names.filter((name) => {
      if (!GUIDE_COMMAND_RE.test(name)) return true;
      guideNames.push(name);
      return false;
    });
    if (names.length) kept.push({ ...group, names });
  }
  if (guideNames.length) {
    kept.push({ id: 'guides', label: 'Guides & aides', emoji: '📘', names: [...new Set(guideNames)] });
  }
  SUBGROUPS[category] = kept;
}

function visible(ctx: HelpContext): Command[] {
  return REGISTRY.all().filter((c) => {
    if (!ctx.enabledCategories.has(c.category)) return false;
    if (c.permission && !(ctx.member?.permissions.has(c.permission) ?? false)) return false;
    // ?aide ne montre que les extensions installées et actives.
    if (!EXTENSION_RUNTIME.isCommandActive(c.name, ctx.extensionScope)) return false;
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

const SHORT_HELP_LABELS: Record<string, string> = {
  'Accueil et départs': 'Accueil',
  'Automod et anti-spam': 'Automod',
  'Tickets et assistance': 'Tickets',
  'Tirages et événements': 'Tirages',
  'Activité et classements': 'Activité',
  'Sanctions et accès': 'Sanctions',
  'Messages et salons': 'Messages',
  'Dossiers et procédures': 'Dossiers',
  'Dernières sanctions': 'Récentes',
  'Ouvrir et suivre': 'Ouvrir',
  'Aide et procédures': 'Aide',
  'Fiches et droits': 'Fiches',
  'Avatars et bannières': 'Avatars',
  'Identité et ancienneté': 'Identité',
  'Bienvenue et autorole': 'Bienvenue',
  'Règles et bonnes pratiques': 'Règles',
  'Réglages du filtre': 'Réglages',
  'Niveaux et classement': 'Niveaux',
  'Licence et offre': 'Licence',
  'Gestion du bot': 'Gestion',
  'Économie et jeux': 'Économie',
  'Blagues et défis': 'Blagues',
  'Annonces et sondages': 'Annonces',
  'Référents et responsabilités': 'Référents',
  'Configuration et diagnostic': 'Configuration',
  'Texte et encodage': 'Texte',
  'Identifiants et empreintes': 'Identifiants',
  'Aides et références': 'Aides',
  'Outils complémentaires': 'Outils',
  'Infos et divers': 'Infos',
  'Infos générales': 'Infos',
  'Salons et vocal': 'Salons',
  'Rôles et emojis': 'Rôles',
  'Dés et hasard': 'Dés',
  'Aide et règles': 'Aide',
  'Tirages au sort': 'Tirages',
};

/** Libellé court et stable pour les sélecteurs d'aide, sans troncature par ellipse. */
export function shortHelpLabel(label: string): string {
  const mapped = SHORT_HELP_LABELS[label];
  if (mapped) return mapped;
  const clean = whitelabelText(label).replace(/\s+/g, ' ').trim();
  if (clean.length <= 22) return clean;
  const words = clean.split(' ');
  let out = '';
  for (const word of words) {
    const next = out ? out + ' ' + word : word;
    if (next.length > 22) break;
    out = next;
  }
  return out || clean.slice(0, 22).trim();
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

function line(ctx: HelpContext, c: Command) {
  const desc = c.description.length > 72 ? c.description.slice(0, 72) + '…' : c.description;
  return '\u0060' + ctx.prefix + c.name + '\u0060 · ' + desc;
}

function buttons(extra: PanelButtonInput[] = []) {
  return buttonRow([
    ...extra,
    { id: 'aide:search', label: 'Rechercher', emoji: '🔎', style: 'secondary' },
    { id: 'aide:close', label: 'Fermer', emoji: '✖️', style: 'danger' },
  ]);
}

/** Menu unique : categories puis sous-familles, 25 entrees maximum. */
function mainMenu(available: Array<{ value: string; label: string; description?: string; emoji?: string }>, chosen: string) {
  return selectRow({
    id: 'aide:cat',
    placeholder: '📂 Rubrique',
    options: available.slice(0, 25).map((o) => ({
      label: o.label,
      value: o.value,
      description: o.description,
      emoji: o.emoji,
      default: o.value === chosen,
    })),
  });
}

/** Menu : toutes les familles d abord, puis les sous-familles, dans la limite Discord de 25. */
function entriesFor(allowed: Command[], cats: string[], secondaryCount = 0, scope?: ExtensionScope) {
  const entries: Array<{ value: string; label: string; description?: string; emoji?: string }> = cats.map((c) => {
    const m = metaOf(c);
    return { value: c, label: shortHelpLabel(m ? m.label : c) + ' · ' + allowed.filter((x) => x.category === c).length, description: m?.description, emoji: m?.emoji };
  });
  // Les gadgets ne disparaissent pas : ils sont repliés derrière une entrée dédiée.
  if (secondaryCount > 0 && entries.length < 25) {
    entries.push({ value: 'secondaire', label: 'Autres · ' + secondaryCount, description: 'Guides, conversions, texte, calculs et jeux (repliés)', emoji: '🧰' });
  }
  // Onglet discret Extensions : badges Bientôt disponible / Invalide dans la vue dédiée.
  if (entries.length < 25) {
    const ext = EXTENSION_RUNTIME.helpItems(scope);
    entries.push({ value: 'extensions', label: 'Extensions · ' + ext.length, description: 'Ext. installées, bientôt disponible, invalide', emoji: '🧩' });
  }
  return entries.slice(0, 25);
}

/** Vue discrète des extensions : statuts et badges lisibles, sans exposer de secret. */
function blacklistDocUrl(publicUrl?: string) {
  const base = (publicUrl?.trim() || 'https://nomite-bot-aeus.onrender.com').replace(/\/+$/, '');
  return base + BLACKLIST_DOC_PATH;
}

function extensionsHelpPayload(scope?: ExtensionScope, publicUrl?: string) {
  const items = EXTENSION_RUNTIME.helpItems(scope);
  const lines = items.map((item) => {
    const icon = item.status === 'coming_soon' ? '⏳' : item.status === 'invalid' ? '⚠️' : item.status === 'installed_default' ? (item.active ? '✅' : '⏸️') : '🔹';
    let line = icon + ' **' + item.name + '** · ' + item.badge;
    if (item.status === 'installed_default') line += ' · ' + item.healthLabel;
    if (item.error) line += ' — ' + item.error.slice(0, 160);
    return line;
  });
  const comingSoon = items.filter((item) => item.status === 'coming_soon').length;
  const invalid = items.filter((item) => item.status === 'invalid').length;
  const badges = '⏳ Bientôt disponible : ' + comingSoon + ' · ⚠️ Invalide : ' + invalid;
  const card = createPanelCard({
    title: '🧩 Extensions',
    domain: 'owner',
    description: 'Seules les extensions installées et actives sont visibles dans les commandes d’aide. Une extension disponible s’installe à son premier usage selon le quota.\n' + badges + '\n\n' + (lines.join('\n') || 'Aucune extension enregistrée.') + '\n\n🛡️ **Blacklist n0mit API** : file PENDING validée uniquement dans le panneau admin, preuves images bornees et whitelist. Documentation : ' + BLACKLIST_DOC_PATH,
    footer: 'Extensions installées par défaut, à venir ou invalides',
  });
  return panelPayload(card, [buttonRow([{ url: blacklistDocUrl(publicUrl), label: 'Doc Blacklist', emoji: '🛡️', style: 'secondary' }])]);
}

function homePayload(ctx: HelpContext) {
  const allowed = visible(ctx);
  const primary = primaryOf(allowed);
  const secondary = secondaryOf(allowed);
  const cats = categoriesOf(primary);
  const entries = entriesFor(primary, cats, secondary.length, ctx.extensionScope);
  const blocs = cats.map((c) => {
    const m = metaOf(c);
    const n = primary.filter((x) => x.category === c).length;
    return (m ? m.emoji : '•') + ' **' + (m ? m.label : c) + '** · ' + n + ' commandes' + (m ? ' · _' + m.description + '_' : '');
  });
  const ergonomie = [
    '🖱️ Menus contextuels (V2-76) : clic droit sur un membre ou un message pour dossier, avertissement, signalement, suppression et citation.',
    '⚡ Autocompletion (V2-77) : tape / puis les premieres lettres ; suggestions bornees a 25 choix sur roles, tags, sanctions, tickets, modules, suggestions et sondages.',
    '🛠️ Commandes renforcees (V2-82 a V2-85) : bannir, renvoyer, debannir, exclusion-temp, fin-exclusion, ticket-ajouter, ticket-retirer, ticket-renommer, purge/clean, annonce, prefixe, avertissements, automod-etat, antiraid-etat, sanctions-recentes, modpanel, mots-interdits, tickets-ouverts, close, boutique-ajouter, config, couleur-role, delchannel, partenariat, responsable, licence, licence-info, setup, bienvenue-test, giveaway — actions reelles, erreurs explicites, embeds bornes.',
    '🛡️ Blacklist n0mit API : extension gratuite activee par defaut, desactivable, file PENDING et decisions dry-run/TTL/whitelist dans le panneau admin. Documentation : ' + BLACKLIST_DOC_PATH,
  ].join('\n');
  const description = blocs.join('\n') + (secondary.length ? '\n\n🧰 **' + secondary.length + ' autres commandes** (guides, conversions, texte, calculs, jeux) sont repliées hors de l’affichage principal : choisis « Autres commandes » ou tape \u0060' + ctx.prefix + 'aide secondaire\u0060.' : '') + '\n\n' + ergonomie + '\n\nChoisis une rubrique dans le menu, ou tape \u0060' + ctx.prefix + 'aide <catégorie>\u0060.\n🔎 La recherche ignore les accents et couvre les alias et les options.';
  const card = createPanelCard({
    title: "📚 Centre d'aide · " + primary.length + ' commandes',
    domain: 'outils',
    description,
    footer: 'Préfixe ' + ctx.prefix + ' · plan ' + ctx.plan + ' · chaque commande existe aussi en slash',
  });
  return panelPayload(card, [mainMenu(entries, ''), buttons([{ url: blacklistDocUrl(ctx.publicUrl), label: 'Doc Blacklist', emoji: '🛡️', style: 'secondary' }])]);
}

/** Construit l aide : une page de 10 commandes, navigation Précédent/Suivant et rubriques. */
export function buildHelp(ctx: HelpContext, category?: string, page = 0) {
  const allowed = visible(ctx);
  const primary = primaryOf(allowed);
  const secondary = secondaryOf(allowed);
  const cats = categoriesOf(primary);
  const allCats = categoriesOf(allowed);
  const raw = (category ?? '').trim();
  if (!raw) return homePayload(ctx);
  if (raw === 'extensions') return extensionsHelpPayload(ctx.extensionScope, ctx.publicUrl);

  const [rawCat, rawSub] = raw.split('~');
  const isSecondaryView = rawCat === 'secondaire';
  const chosen = isSecondaryView ? 'secondaire' : rawCat && allCats.includes(rawCat) ? rawCat : (cats[0] ?? 'Outils');
  const groups = isSecondaryView ? [] : (SUBGROUPS[chosen] ?? []);
  const group = rawSub && rawSub !== 'all' ? groups.find((g) => g.id === rawSub) : undefined;
  let list = isSecondaryView ? secondary : allowed.filter((c) => c.category === chosen);
  if (group) list = list.filter((c) => group.names.includes(c.name));

  const pageInfo = paginate(list, page, 10);
  const entries = entriesFor(primary, cats, secondary.length, ctx.extensionScope);
  const pageSuffix = pageInfo.pages > 1 ? ' · page ' + (pageInfo.page + 1) + '/' + pageInfo.pages : '';
  const title = isSecondaryView
    ? '🧰 Autres commandes · ' + list.length + ' commandes' + pageSuffix
    : labelOf(chosen) + (group ? ' · ' + group.emoji + ' ' + group.label : '') + ' · ' + list.length + ' commandes' + pageSuffix;
  const hint = isSecondaryView && !list.length
    ? 'Aucune commande secondaire accessible.'
    : pageInfo.items.map((c) => line(ctx, c)).join('\n') || 'Aucune commande accessible ici.';
  const description = hint + (isSecondaryView ? '\n\nPrécise la famille : \u0060' + ctx.prefix + 'aide Outils\u0060 ou \u0060' + ctx.prefix + 'aide Jeux\u0060.' : '');
  const card = createPanelCard({
    title,
    domain: 'outils',
    description,
    footer: 'Préfixe ' + ctx.prefix + ' · ' + primary.length + ' commandes principales · plan ' + ctx.plan + (pageInfo.pages > 1 ? ' · page ' + (pageInfo.page + 1) + '/' + pageInfo.pages : ''),
  });

  const rows: any[] = [mainMenu(entries, isSecondaryView ? 'secondaire' : chosen)];
  if (groups.length) {
    rows.push(selectRow({
      id: 'aide:sub',
      placeholder: '🗂️ Affiner',
      options: [
        { label: 'Tout · ' + allowed.filter((x) => x.category === chosen).length, value: chosen + '~all', emoji: '📂', default: !group },
        ...groups.map((g) => {
          const gn = allowed.filter((x) => g.names.includes(x.name)).length;
          return { label: shortHelpLabel(g.label) + ' · ' + gn, emoji: g.emoji, value: chosen + '~' + g.id, default: group?.id === g.id, description: g.label + ' — ' + gn + ' commande(s)' };
        }),
      ],
    }));
  }
  if (pageInfo.pages > 1) {
    const viewKey = isSecondaryView ? 'secondaire' : chosen + (group ? '~' + group.id : '');
    rows.push(paginationRow(pageInfo, (p) => 'aide:nav:' + viewKey + ':' + p, { first: 'Début', prev: 'Précédent', next: 'Suivant', last: 'Fin' }));
  }
  rows.push(buttons([{ id: 'aide:home', label: 'Accueil', emoji: '🏠', style: 'secondary' }]));
  return panelPayload(card, rows);
}

/** Recherche texte dans l aide. */
export function searchHelp(ctx: HelpContext, query: string) {
  const q = query.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const allowed = visible(ctx);
  const haystack = (c: Command) => [c.name, c.description, ...(c.alias ?? []), ...(c.options ?? []).flatMap((o) => [o.name, o.description ?? ''])].join(' ').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const hits = allowed.filter((c) => haystack(c).includes(q)).sort((a, b) => (commandVisibility(a) === commandVisibility(b) ? 0 : commandVisibility(a) === 'primary' ? -1 : 1));
  const card = createPanelCard({
    title: '🔎 Recherche : ' + query.slice(0, 60),
    domain: 'outils',
    description: hits.slice(0, 30).map((c) => '\u0060' + ctx.prefix + c.name + '\u0060 · ' + c.description).join('\n') || 'Aucun résultat.',
    footer: hits.length + ' résultat(s)',
  });
  return panelPayload(card);
}
