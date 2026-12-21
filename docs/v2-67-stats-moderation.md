# V2-67 — statistiques de modération par modérateur et période

## Objectif

Ajouter un résumé léger des sanctions par modérateur et par période, rattaché à une commande existante, sans nouvelle commande slash et sans minuterie ni boucle de fond.

## Implémentation

- Sous-commande `/dossiers stats` ajoutée au parent existant `dossiers` du module `sanctions` (version `1.2.0`).
- Périodes proposées : 24 heures, 7 jours, 30 jours (défaut), 90 jours et tout l’historique.
- Filtre facultatif `moderateur` pour n’afficher qu’un membre du staff.
- Une seule requête agrégée `groupBy` par modérateur et type, exécutée à la demande lors de la commande ; aucune minuterie, aucun intervalle, aucune boucle de fond.
- Tri par nombre de sanctions décroissant, affichage plafonné aux 10 modérateurs les plus actifs ; le total et le nombre de modérateurs actifs restent complets.
- Accès réservé aux membres ayant la permission « Exclure temporairement des membres », comme le reste du dossier.
- Aucune migration Prisma : les colonnes et index existants de `sanctions` suffisent.

## Slash

La sous-commande ne crée aucun nouveau parent : le plan slash reste à 435 commandes disponibles, 223 uniques et 23 ignorées. `dossiers` reste hors du regroupement de parents et tous les groupes restent sous 25 sous-commandes.

## Tests

- Tests purs des périodes, de l’agrégation par modérateur, du tri, du filtre, du plafond d’affichage et du format de ligne.
- Test du plan slash confirmant les compteurs 435 / 223 / 23 et l’absence de nouvelle commande orpheline.

## Non testé

- Clic réel de la sous-commande dans Discord et rendu visuel de l’embed.
- Le calcul sur un très grand volume de sanctions en production, borné par l’agrégation SQL.
