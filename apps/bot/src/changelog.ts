/** Version publique du bot et notes associees. Toute mise a jour ajoute une entree en tete. */
export const VERSION = '0.1.1';

export interface ReleaseNote {
  version: string;
  date: string;
  titre: string;
  points: string[];
}

export const CHANGELOG: ReleaseNote[] = [
  {
    version: '0.1.1',
    date: '2026-12-19',
    titre: 'Aide lisible et onboarding',
    points: [
      'Aide sans pagination : une rubrique = une page, lignes compactes, sous-familles dans le menu.',
      'Regroupements : Moderation (sanctions, messages, dossiers), Administration (roles, salons, annonces, configuration), Jeux (hasard, defis, vie du serveur), Outils (conversions, texte, calculs, identifiants, aides).',
      'Onboarding bloquant : MP au proprietaire, relance toutes les 5 minutes, bot en veille jusqu au prefixe.',
      'Commande setup : etat des quatre etapes de configuration.',
      'Accents corriges sur les libelles et les descriptions.',
    ],
  },
  {
    version: '0.1.0',
    date: '2026-12-19',
    titre: 'Base stable',
    points: [
      'Catalogue de 402 commandes, 12 familles, prefixe et slash identiques.',
      'Aide avec accueil par categories, sous-familles et recherche sans accents.',
      'Onboarding : le bot reste en veille tant que le proprietaire n a pas choisi son prefixe.',
      'Moderation avec dossier de sanctions, automod et antiraid persistes en base.',
      'Panneau : vue d ensemble, serveurs, modules, licences, journal, diagnostic et deploiement.',
      'Diagnostic des salons et roles, test du journal en conditions reelles.',
    ],
  },
  {
    version: '0.0.9',
    date: '2026-12-18',
    titre: 'Socle',
    points: ['Connexion Discord stable', 'Licence automatique', 'Prefixe et slash', 'Journal persistant'],
  },
];

export function notesFor(version = VERSION) {
  return CHANGELOG.find((r) => r.version === version) ?? CHANGELOG[0]!;
}
