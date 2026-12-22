# V2-82 — Qualité réelle des commandes & présentation Discord

Date : 2026-12-22. Version publique : **0.3.18**. Aucune nouvelle commande slash (435 / 223 / 23), aucune nouvelle migration : 25 migrations inchangees.

## Objectif

Remplacer les faux succès et messages vagues de commandes de modération et de gestion de tickets par une vraie exécution Discord attendue, un échec honnête et des embeds exploitables, sans réécrire les gros fichiers.

## Commandes ciblées

- `bannir`, `renvoyer`, `debannir`, `exclusion-temp`, `fin-exclusion` : l'action Discord réelle est attendue via un helper borné ; en cas d'échec (permissions, hiérarchie, cible inconnue, limite), un embed explicite est renvoyé et **aucune sanction n'est inscrite au dossier**.
- `ticket-ajouter`, `ticket-retirer`, `ticket-renommer` : validation du membre et du salon, nom de ticket assaini et borné à 100 caractères, confirmation du résultat réel ou erreur claire.
- `action-feedback.ts` : mapping borné des codes Discord 50013, 50007, 10007, 10003, 10013, 50035, 429 et timeouts ; aucun message brut ni secret dans les embeds.

## Tests

- `apps/bot/src/v282-action-feedback.test.ts` : mapping des erreurs, opération réussie ou rejetée, bornage des textes et champs, faux contextes sur les huit commandes ciblées, compteurs slash et migrations inchangés.
- Mise à jour du test V2-81 pour cibler l'entrée historique 0.3.17 par recherche.

## Vérification

- **Vérifié** : tests Vitest, typecheck et CI, 25 migrations inchangées, 435 / 223 / 23 inchangés.
- **Partiel** : le succès réel des actions modération dépend des permissions et de la hiérarchie effectives du bot sur le serveur.
- **Non testé en live** : exécution Discord réelle sur un serveur de recette ; les handlers sont couverts par faux contexte et tests.
