# V2-83 — Qualité réelle : premier lot de commandes historiques

Date : 2026-12-22. Version publique : **0.3.19**. Aucune nouvelle commande slash (435 / 223 / 23), aucune nouvelle migration : 25 migrations inchangees.

## Objectif

Renforcer l'execution reelle et la presentation des six premieres commandes du stock historique, avec des embeds bornes, des erreurs explicites et aucun message fantome.

## Commandes ciblees

- `clean` (alias de `purge`) : suppression reelle bornee a 100 messages, erreurs explicites pour permissions manquantes ou messages de plus de 14 jours, plus de faux succes.
- `annonce` : publication reelle dans le salon courant, texte borne a 1900 caracteres, erreur claire si le salon ou les permissions manquent.
- `prefixe` : validation 1 a 3 caracteres sans espace, enregistrement serveur reel via `saveGuildPrefix`, erreur explicite si la base ne repond pas.
- `avertissements` : lecture reelle de la base, dossier borne a 15 sanctions avec total exact, troncature des raisons et erreur d'indisponibilite sans fuite de message brut.
- `automod-etat` et `antiraid-etat` : etats reels issus de la base, seuils bornes, erreur explicite si la configuration ne peut pas etre lue au lieu d'un etat par defaut trompeur.

## Tests

- `apps/bot/src/v283-commandes-lot1.test.ts` : helpers purs, faux contextes, appels Discord simules, base mockee, erreurs de stockage, compteurs slash et migrations inchanges.

## Verification

- **Verifie** : tests Vitest, typecheck et CI, 25 migrations inchangees, 435 / 223 / 23 inchanges.
- **Partiel** : le succes reel depend des permissions et de la configuration du serveur Discord.
- **Non teste en live** : execution Discord reelle sur un serveur de recette ; les handlers sont couverts par faux contexte et tests.
