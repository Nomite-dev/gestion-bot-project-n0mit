/** Version publique du bot et notes associees. Toute mise a jour ajoute une entree en tete. */
export const VERSION = '0.1.0';

export interface ReleaseNote {
  version: string;
  date: string;
  titre: string;
  points: string[];
}

export const CHANGELOG: ReleaseNote[] = [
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
