# V2-95 - Nettoyage du centre d'aide

Date : 2026-12-22. Version publique : **0.3.30**. Aucune nouvelle commande slash (435 / 223 / 23), aucune nouvelle migration Prisma (25 inchangees).

## Objectif

Sortir `?aide` de l'historique de versions et du pave Blacklist, et n'y garder que les rubriques et commandes actives. L'historique et les details restent sur `?version` et `/blacklist-doc`.

## Changements

- Suppression des blocs `V2-76`, `V2-77` et `V2-82` a `V2-85` de la vue d'accueil de `?aide`.
- Suppression du pave Blacklist et du bouton « Doc Blacklist » de la vue d'accueil et de la vue Extensions.
- Ajout de lignes courtes : menus contextuels, autocompletion, rubrique Extensions et Assistant IA optionnel.
- La rubrique Extensions reste dans le menu, avec ses badges Bientot disponible / Invalide.
- `?version` et `/blacklist-doc` ne sont pas modifies.

## Garde-fous

- Tests dedies : absence de `V2-*`, de `/blacklist-doc` et de « Doc Blacklist » dans `?aide` ; presence des rubriques recentes ; `?version` intact.
- Compteurs slash 435 / 223 / 23 et 25 migrations verifies par test.
- Aucun secret expose dans les vues d'aide.
