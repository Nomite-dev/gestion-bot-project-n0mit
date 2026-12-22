# V2-84 - qualite reelle du deuxieme lot de commandes historiques

## Perimetre
Six noms du stock "action a verifier" sont couverts par ce deuxieme lot : `dernieres-sanctions`, `sanctions-recentes`, `modpanel`, `mots-interdits`, `tickets-ouverts` et `close`.

## Changements
- `sanctions-recentes` (et son alias `dernieres-sanctions`) : lecture reelle des 15 dernieres sanctions et du total exact via `attemptDiscordAction`, champs bornes a 900 caracteres, erreur de stockage explicite et repli serveur uniquement.
- `modpanel` : panneau interactif conserve ; les actions du panneau verifient la cible, appliquent Discord via une tentative controlee et n annoncent un avertissement qu apres enregistrement reussi. Un historique indisponible est signale sans faux succes.
- `mots-interdits` : lecture reelle des reglages automod, nettoyage et deduplication des mots, liste bornee avec total et reliquat explicite, erreur de stockage explicite.
- `tickets-ouverts` : lecture reelle des 10 derniers tickets ouverts et du total exact, champs bornes, erreur de stockage explicite, bouton d ouverture conserve quand la liste est vide.
- `close` : recherche, verification et mise a jour du ticket via des tentatives controlees ; resolution d identifiant testee, erreur de stockage explicite et aucun message de fermeture si la base echoue ; bouton Fermer aligne sur le meme comportement.
- Version publique 0.3.20 et tests Vitest dedies `v283-commandes-lot1.test.ts` / `v284-commandes-lot2.test.ts`.

## Invariants
- Compteurs slash inchanges : **435 / 223 / 23**.
- **25 migrations** inchangees, aucune nouvelle migration.
- 1 PR, 1 sujet ; aucune reecriture globale de `bots.ts`, `http.ts`, `packs.ts` ou `packs3.ts`.
